/**
 * Text -> input ids for the student model. Port of AiModel/serve/student_features.py;
 * the spec (rules 1-5) is in that file's docstring and must be followed exactly. The
 * parity test (__tests__/modelParity.test.ts) checks every id against Python's output.
 */
import charVocabJson from '../../../assets/models/char_vocab.json';
import vocabJson from '../../../assets/models/vocab.json';
import { wordSpans, type WordSpan } from './wordSpans';

export const MAX_WORDS = 96;
export const MAX_CHARS = 16;

const PAD = 0;
const UNK = 1;
const CHAR_PAD = 0;
const CHAR_UNK = 1;

// Maps, not plain objects: a word like "constructor" must not hit Object.prototype.
const toMap = (json: Record<string, number>) => new Map<string, number>(Object.entries(json));
const VOCAB = toMap(vocabJson as Record<string, number>);
const CHAR_VOCAB = toMap(charVocabJson as Record<string, number>);

const NUM = /^[0-9]+$/;
const NUM_DECIMAL = /^[0-9]+\.[0-9]+$/;
const NUM_GROUPED = /^[0-9]+(?:,[0-9]+)+(?:\.[0-9]+)?$/;
const ACCOUNT = /^[xX]+[0-9]+$/;

/** ASCII A-Z lowercased only, like Python's str.translate table (toLowerCase would also change é, İ, ...). */
const asciiLower = (word: string) => word.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

/** The vocabulary lookup string for one word (spec rule 2). */
export const wordKey = (word: string): string => {
    if (word.includes('@')) return '<UPI>';
    if (NUM.test(word)) return '<NUM>';
    if (NUM_DECIMAL.test(word)) return '<NUM.D>';
    if (NUM_GROUPED.test(word)) return '<NUM,>';
    if (ACCOUNT.test(word)) return '<ACCT>';
    return asciiLower(word);
};

/** Exactly MAX_CHARS char ids for one word, by code point (spec rule 4). */
export const charIdsFor = (word: string): number[] => {
    const ids = Array.from(word)
        .slice(0, MAX_CHARS)
        .map((ch) => CHAR_VOCAB.get(ch) ?? CHAR_UNK);
    while (ids.length < MAX_CHARS) ids.push(CHAR_PAD);
    return ids;
};

export type EncodedText = {
    /** All words of the text (untruncated); words past MAX_WORDS are not fed to the model. */
    spans: WordSpan[];
    /** [N] word ids, N = min(words, MAX_WORDS); [PAD] when there are no words. */
    wordIds: number[];
    /** [N][MAX_CHARS] char ids. */
    charIds: number[][];
    /** [N], all 1; [0] when there are no words. */
    mask: number[];
};

/** wordSpans(text) plus the model ids for the first MAX_WORDS words (spec rules 1-5). */
export const encodeText = (text: string): EncodedText => {
    const spans = wordSpans(text);
    const words = spans.slice(0, MAX_WORDS).map(([w]) => w);
    if (words.length === 0) {
        return { spans, wordIds: [PAD], charIds: [new Array(MAX_CHARS).fill(CHAR_PAD)], mask: [0] };
    }
    return {
        spans,
        wordIds: words.map((w) => VOCAB.get(wordKey(w)) ?? UNK),
        charIds: words.map(charIdsFor),
        mask: words.map(() => 1),
    };
};
