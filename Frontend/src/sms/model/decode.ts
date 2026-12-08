/**
 * Model probabilities -> extraction result. Ports of AiModel/serve/sms_tokens.py
 * (group_entities, normalize_amount) and serve/extract_result.py (softmax, build_result),
 * so the phone returns the same fields and the same confidence as the Python engines.
 */
import labelMapJson from '../../../assets/models/label_map.json';
import type { WordSpan } from './wordSpans';

export const CONFIDENCE_THRESHOLD = 0.85;

// Below the threshold whatever the model's certainty: an expense without an amount or
// without a debit/credit word can't be saved blindly.
const CAP_NO_AMOUNT = 0.5;
const CAP_NO_TRANSACTION_TYPE = 0.8;

const CURRENCY = new Map<string, string>([
    ['rs', 'INR'],
    ['inr', 'INR'],
    ['₹', 'INR'],
]);

/** Label per class id, from label_map.json ("O", "B-AMOUNT", ...). */
export const ID2LABEL: string[] = (() => {
    const map = (labelMapJson as { id2label: Record<string, string> }).id2label;
    const labels: string[] = [];
    for (const [id, label] of Object.entries(map)) labels[Number(id)] = label;
    return labels;
})();

/** Same shape as the Python engines' extract() dict (minus nothing). */
export type ExtractResult = {
    isFinancial: boolean;
    confidence: number;
    amount: number | null;
    currency: string;
    merchant: string | null;
    date: string | null;
    paymentMethod: string | null;
    transactionType: string | null;
    accountRef: string | null;
    rawEntities: Record<string, string>;
    inferenceMs: number;
};

/** Numerically stable softmax in float64, like extract_result.softmax. */
export const softmax = (logits: ArrayLike<number>): number[] => {
    const values = Array.from(logits, Number);
    const max = Math.max(...values);
    const exps = values.map((v) => Math.exp(v - max));
    const sum = exps.reduce((a, b) => a + b, 0);
    return exps.map((e) => e / sum);
};

/** Index of the largest value; the first one on ties (numpy argmax). */
export const argmax = (values: ArrayLike<number>): number => {
    let best = 0;
    for (let i = 1; i < values.length; i++) if (values[i] > values[best]) best = i;
    return best;
};

/**
 * Word-level BIO tags -> {label: original text}. Keeps the first occurrence of each
 * label (e.g. the spent amount, not the available limit later on).
 */
export const groupEntities = (text: string, spans: WordSpan[], tags: string[]): Record<string, string> => {
    const found: Record<string, string> = {};
    let label: string | null = null;
    let start = 0;
    let end = 0;

    const close = () => {
        if (label && !Object.prototype.hasOwnProperty.call(found, label)) found[label] = text.slice(start, end);
    };

    const n = Math.min(spans.length, tags.length); // Python zip()
    for (let i = 0; i < n; i++) {
        const [, s, e] = spans[i];
        const tag = tags[i];
        if (tag.startsWith('I-') && label === tag.slice(2)) {
            end = e;
            continue;
        }
        close();
        if (tag.startsWith('B-') || tag.startsWith('I-')) {
            label = tag.slice(2);
            start = s;
            end = e;
        } else {
            label = null;
        }
    }
    close();
    return found;
};

// ASCII digits only; see the digit note in wordSpans.ts.
const NUMBER_RE = /[0-9]+(?:,[0-9]+)*(?:\.[0-9]+)?/;

/** 'Rs.1,23,456.78' -> 123456.78. Null when there is no number. */
export const normalizeAmount = (raw: string | null | undefined): number | null => {
    if (!raw) return null;
    const m = NUMBER_RE.exec(raw);
    if (!m) return null;
    const value = Number(m[0].replace(/,/g, ''));
    return Number.isFinite(value) ? value : null;
};

/**
 * Python round(x, 4). Python rounds the exact binary value half-to-even, this rounds
 * half up after scaling; they can differ by 1e-4 on exact ties, inside the 1e-3 parity
 * tolerance and far from the 0.85 threshold's resolution.
 */
const round4 = (x: number) => Math.round(x * 10_000) / 10_000;

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Extraction result from model probabilities (extract_result.build_result).
 *
 * clsProbs: [p_not_financial, p_financial]. wordProbs: one row of label probabilities
 * per span. confidence = 0.4 * cls_conf + 0.6 * field_conf, where field_conf is the mean
 * probability of the non-O words, lowered to the weakest AMOUNT / TRANSACTION_TYPE word;
 * then capped at 0.5 with no parseable amount and 0.8 with no TRANSACTION_TYPE.
 * Non-financial results carry the classifier confidence only, and no fields.
 */
export const buildResult = (
    text: string,
    spans: WordSpan[],
    clsProbs: number[],
    wordProbs: number[][],
    inferenceMs = 0,
): ExtractResult => {
    const isFinancial = argmax(clsProbs) === 1;
    const clsConfidence = isFinancial ? clsProbs[1] : clsProbs[0];

    let entities: Record<string, string> = {};
    let confidence = round4(clsConfidence);
    if (isFinancial && spans.length) {
        const tagIds = wordProbs.map(argmax);
        const tags = tagIds.map((t) => ID2LABEL[t]);
        entities = groupEntities(text, spans, tags);

        // Certainty on the words tagged as fields, not on the many easy "O" words.
        const tagged = tagIds.map((t, i) => ({ p: wordProbs[i][t], tag: tags[i] })).filter((w) => w.tag !== 'O');
        let fieldConfidence = tagged.length ? mean(tagged.map((w) => w.p)) : 0;
        // The amount and debit/credit word decide whether a record is usable: the weakest
        // of them bounds the result, so one shaky amount isn't averaged away.
        const keyProbs = tagged.filter((w) => ['AMOUNT', 'TRANSACTION_TYPE'].includes(w.tag.slice(2))).map((w) => w.p);
        if (keyProbs.length) fieldConfidence = Math.min(fieldConfidence, ...keyProbs);
        confidence = 0.4 * clsConfidence + 0.6 * fieldConfidence;
        if (normalizeAmount(entities.AMOUNT) === null) confidence = Math.min(confidence, CAP_NO_AMOUNT);
        if (!('TRANSACTION_TYPE' in entities)) confidence = Math.min(confidence, CAP_NO_TRANSACTION_TYPE);
        confidence = round4(confidence);
    }

    const currencyRaw = entities.CURRENCY ?? null;
    return {
        isFinancial,
        confidence,
        amount: normalizeAmount(entities.AMOUNT),
        currency: CURRENCY.get((currencyRaw ?? '').toLowerCase()) ?? (currencyRaw || 'INR'),
        merchant: entities.MERCHANT ?? null,
        date: entities.DATE ?? null,
        paymentMethod: entities.PAYMENT_METHOD ?? null,
        transactionType: entities.TRANSACTION_TYPE ?? null,
        accountRef: entities.ACCOUNT_REF ?? null,
        rawEntities: entities,
        inferenceMs,
    };
};
