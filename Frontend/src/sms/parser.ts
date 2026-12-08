import { CONFIDENCE_THRESHOLD } from './model/decode';
import type { ModelOutput } from './model/smsModel';
import { FAMILY_BANK, SENDER_CODES, SenderFamily, SmsPattern, smsPatterns } from './patterns';
import type { Bank, Direction, Instrument, ParsedTransaction, PaymentMethod, ReviewReason, SmsMessage } from './types';

export { smsPatterns } from './patterns';

/** Messages that mention money but are not a completed transaction. */
const NOT_A_TRANSACTION =
    /\bOTP\b|one[- ]time password|\b(?:will|to) be debited\b|\bamt due\b|\bamount due\b|\bpayable by\b|statement is generated|\bcashback\b|\bT&C\b/i;

const CURRENCY_AMOUNT = /(?:Rs\.?|INR|₹)\s*([\d,]+(?:\.\d+)?)/i;
const VERB_AMOUNT = /\b(?:debited|credited|spent|received payment of)\s+(?:by|for|with|of)?\s*(?:Rs\.?|INR|₹)?\s*([\d,]+(?:\.\d+)?)/i;
// The mask can have digits before it ("91XX8089", seen on Paytm Payments Bank SMS) or not ("X1234", "XX909").
const LAST_DIGITS = /(?:A\/C|Acct|a\/c no\.?|Card|ending)\s*(?:No\.?\s*)?(?:\d{1,6}[X*]+|[X*]*)(\d{3,4})\b/i;

const MONTHS: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** Known bank family for a sender header, or null. */
export const senderFamily = (sender: string): SenderFamily | null => {
    // "VM-SBIUPI", "AD-SBICRD-S" → "SBIUPI", "SBICRD"
    const code = sender.toUpperCase().replace(/^[A-Z]{2}-/, '').replace(/-[A-Z]$/, '');
    for (const family of Object.keys(SENDER_CODES) as SenderFamily[]) {
        if (SENDER_CODES[family].some((c) => c.toUpperCase() === code)) return family;
    }
    return null;
};

/**
 * DLT header shape: 2-letter operator/circle prefix, 6-character entity code, optional
 * 1-letter type suffix ("JD-FOOBNK-S"). The code is case-insensitive because real headers
 * like "iPaytm" exist. Phone numbers and alphanumeric chat IDs don't match.
 */
const DLT_SENDER = /^[A-Z]{2}-[A-Za-z0-9]{6}(?:-[A-Z])?$/;

export const isDltSender = (sender: string): boolean => DLT_SENDER.test(sender.trim());

const normalizeBody = (body: string) => body.replace(/\s+/g, ' ').trim();

/** OTPs, offers, reminders, "will be debited" notices: never a completed transaction. */
export const isRejectedBody = (body: string): boolean => NOT_A_TRANSACTION.test(normalizeBody(body));

/** Review reasons read from the text itself, whatever produced the fields. */
const bodyReviewReasons = (body: string, counterparty: string | null): ReviewReason[] => {
    const reasons: ReviewReason[] = [];
    if (counterparty?.toUpperCase() === 'SELF' || /\bto self\b/i.test(body)) reasons.push('self_transfer');
    if (/\breversal\b|\breversed\b|\brefund/i.test(body)) reasons.push('reversal');
    return reasons;
};

const parseAmount = (body: string): number | null => {
    const match = body.match(VERB_AMOUNT) ?? body.match(CURRENCY_AMOUNT);
    if (!match) return null;
    const value = Number(match[1].replace(/,/g, '').replace(/\.$/, ''));
    return Number.isFinite(value) && value > 0 ? value : null;
};

const pad = (n: number) => String(n).padStart(2, '0');

const toIsoDate = (day: number, month: number, year: number): string | null => {
    const fullYear = year < 100 ? 2000 + year : year;
    const d = new Date(fullYear, month - 1, day);
    if (d.getFullYear() !== fullYear || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return `${fullYear}-${pad(month)}-${pad(day)}`;
};

const localDate = (timestamp: number): string => {
    const d = new Date(timestamp);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * Dates as Indian banks write them: 03Dec25, 02-Dec-25, 02/12/25, 01-12-2025 (day first),
 * plus year-first 2025-12-02 (HDFC card alerts).
 */
export const parseBodyDate = (body: string): string | null => {
    const yearFirst = body.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (yearFirst) {
        const iso = toIsoDate(Number(yearFirst[3]), Number(yearFirst[2]), Number(yearFirst[1]));
        if (iso) return iso;
    }
    const named = body.match(/\b(\d{1,2})-?([A-Za-z]{3})-?(\d{2,4})\b/);
    if (named && MONTHS[named[2].toLowerCase()]) {
        const iso = toIsoDate(Number(named[1]), MONTHS[named[2].toLowerCase()], Number(named[3]));
        if (iso) return iso;
    }
    const numeric = body.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})\b/);
    if (numeric) {
        return toIsoDate(Number(numeric[1]), Number(numeric[2]), Number(numeric[3]));
    }
    return null;
};

const paymentMethodFrom = (body: string, instrument: Instrument): PaymentMethod => {
    if (instrument === 'credit_card') return 'CARD';
    if (/\bUPI\b/i.test(body)) return 'UPI';
    if (/\bNEFT\b/i.test(body)) return 'NEFT';
    if (/\bIMPS\b/i.test(body)) return 'IMPS';
    if (/net ?banking/i.test(body)) return 'NETBANKING';
    return null;
};

const directionFromVerb = (body: string): Direction | null => {
    const verb = body.match(/\b(debited|credited|spent)\b/i)?.[1].toLowerCase();
    if (verb === 'credited') return 'credit';
    if (verb === 'debited' || verb === 'spent') return 'debit';
    return null;
};

const bankFor = (pattern: SmsPattern, family: SenderFamily): Bank =>
    pattern.bank !== 'any' ? pattern.bank : FAMILY_BANK[family];

const instrumentFromSender = (family: SenderFamily | null, body: string): Instrument => {
    if (family === 'SBI_CARD' || /credit card/i.test(body)) return 'credit_card';
    if (family === 'PAYTM' || family === 'AMAZONPAY') {
        return /\bwallet\b|\bbalance\b/i.test(body) ? 'wallet' : 'account';
    }
    return 'account';
};

const instrumentFor = (pattern: SmsPattern, family: SenderFamily, body: string): Instrument =>
    pattern.instrument !== 'from_sender' ? pattern.instrument : instrumentFromSender(family, body);

/**
 * Parse a bank/card SMS. Returns null for anything that is not a completed
 * transaction from a supported sender (OTPs, offers, reminders, chats, other banks).
 * Never guesses: a field it can't read confidently is null and the result goes to review.
 */
export const parseTransactionSms = (msg: SmsMessage): ParsedTransaction | null => {
    const family = senderFamily(msg.sender);
    if (!family) return null;

    const body = normalizeBody(msg.body);
    if (NOT_A_TRANSACTION.test(body)) return null;

    const pattern = smsPatterns.find((p) => p.senders.includes(family) && p.match.test(body));
    if (!pattern) return null;

    const instrument = instrumentFor(pattern, family, body);
    const amount = parseAmount(body);
    const direction = pattern.direction === 'from_verb' ? directionFromVerb(body) : pattern.direction;
    const bodyDate = parseBodyDate(body);
    const counterparty = pattern.counterparty?.exec(body)?.[1]?.trim() || null;

    const reviewReasons: ReviewReason[] = [];
    if (!pattern.verified) reviewReasons.push('unverified_format');
    if (amount === null) reviewReasons.push('missing_amount');
    if (direction === null) reviewReasons.push('missing_direction');
    if (pattern.isCardBillPayment) reviewReasons.push('card_bill_payment');
    reviewReasons.push(...bodyReviewReasons(body, counterparty));

    return {
        bank: bankFor(pattern, family),
        instrument,
        amount,
        direction,
        date: bodyDate ?? localDate(msg.timestamp),
        dateFromBody: bodyDate !== null,
        counterparty,
        accountLast4: body.match(LAST_DIGITS)?.[1] ?? null,
        paymentMethod: paymentMethodFrom(body, instrument),
        patternId: pattern.id,
        reviewReasons,
    };
};

export const isTransactional = (msg: SmsMessage): boolean => parseTransactionSms(msg) !== null;

// ── Hybrid: rules + on-device model ──────────────────────────────────────────

/** The model's TRANSACTION_TYPE word -> direction. Anything else ("done", "txn") is unknown. */
const DEBIT_WORDS = new Set(['debited', 'debit', 'spent', 'paid', 'sent', 'withdrawn']);
const CREDIT_WORDS = new Set(['credited', 'credit', 'received', 'refund', 'refunded']);

export const directionFromTransactionType = (word: string | null): Direction | null => {
    const w = word?.trim().toLowerCase() ?? '';
    if (DEBIT_WORDS.has(w)) return 'debit';
    if (CREDIT_WORDS.has(w)) return 'credit';
    return null;
};

const paymentMethodFromModel = (raw: string | null): PaymentMethod => {
    if (!raw) return null;
    if (/\bUPI\b/i.test(raw)) return 'UPI';
    if (/\bNEFT\b/i.test(raw)) return 'NEFT';
    if (/\bIMPS\b/i.test(raw)) return 'IMPS';
    if (/net ?banking/i.test(raw)) return 'NETBANKING';
    if (/\bcard\b/i.test(raw)) return 'CARD';
    return null;
};

/**
 * A credit that mentions a credit card payment: most likely a card bill paid from another
 * account, which would double count. Pattern-matched SMS flag this via isCardBillPayment;
 * this catches formats only the model read (and the generic fallback).
 */
const looksLikeCardBillPayment = (body: string, direction: Direction | null) =>
    direction === 'credit' && /\bcredit ?card\b/i.test(body) && /\bpayment\b/i.test(body);

/** Amounts closer than half a paisa are the same amount. */
const AMOUNT_TOLERANCE = 0.005;

/**
 * Rules + model -> one record. Rule fields win whenever they are non-null; the model only
 * fills gaps. `rules` is null when no pattern matched (or the sender isn't a known bank).
 * Review reasons are recomputed for the merged fields; decide() turns them into auto/review.
 */
export const mergeModelOutput = (
    rules: ParsedTransaction | null,
    model: ModelOutput,
    msg: SmsMessage,
    family: SenderFamily | null,
): ParsedTransaction => {
    const body = normalizeBody(msg.body);
    const modelAmount = model.amount !== null && Number.isFinite(model.amount) && model.amount > 0 ? model.amount : null;
    const modelDate = model.date ? parseBodyDate(model.date) : null;

    const instrument = rules?.instrument ?? instrumentFromSender(family, body);
    const amount = rules?.amount ?? modelAmount;
    const direction = rules?.direction ?? directionFromTransactionType(model.transactionType);
    const counterparty = rules?.counterparty ?? (model.merchant?.trim() || null);
    const dateFromRules = rules?.dateFromBody ? rules.date : null;
    const date = dateFromRules ?? modelDate ?? rules?.date ?? localDate(msg.timestamp);

    const reasons = new Set<ReviewReason>(
        (rules?.reviewReasons ?? ['unverified_format']).filter((r) => r !== 'missing_amount' && r !== 'missing_direction'),
    );
    for (const r of bodyReviewReasons(body, counterparty)) reasons.add(r);
    if (looksLikeCardBillPayment(body, direction)) reasons.add('card_bill_payment');
    if (amount === null) reasons.add('missing_amount');
    if (direction === null) reasons.add('missing_direction');
    if (rules?.amount != null && modelAmount !== null && Math.abs(rules.amount - modelAmount) > AMOUNT_TOLERANCE) {
        reasons.add('amount_mismatch');
    }
    if (!family) reasons.add('unknown_sender');
    if (!model.isFinancial || model.confidence < CONFIDENCE_THRESHOLD) reasons.add('low_confidence');

    return {
        bank: rules?.bank ?? (family ? FAMILY_BANK[family] : null),
        instrument,
        amount,
        direction,
        date,
        dateFromBody: dateFromRules !== null || modelDate !== null,
        counterparty,
        accountLast4: rules?.accountLast4 ?? model.accountRef?.match(/(\d{3,4})$/)?.[1] ?? null,
        paymentMethod: rules?.paymentMethod ?? paymentMethodFrom(body, instrument) ?? paymentMethodFromModel(model.paymentMethod),
        patternId: rules?.patternId ?? 'model',
        reviewReasons: [...reasons],
    };
};
