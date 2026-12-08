/**
 * Port of AiModel/serve/sms_tokens.py `word_spans`: splits an SMS into the words the
 * student model was trained on, each with its [start, end) offsets.
 *
 * Digit choice: Python's `\d` also matches non-ASCII digits (e.g. Devanagari), JS's
 * `\d` does not. The training data and the rest of the feature spec are ASCII-only
 * ([0-9] everywhere in student_features.py), so this port uses [0-9] on purpose.
 * A body with non-ASCII digits therefore splits differently from Python (each such
 * digit becomes a one-character word here). Indian bank SMS use ASCII digits.
 *
 * `\s` also differs on a few rare control characters (Python treats U+001C–U+001F and
 * U+0085 as whitespace, JS treats U+FEFF as whitespace); bank SMS don't contain them.
 *
 * The `u` flag makes the last alternative match one code point (as Python does), so
 * an emoji is one word, not two surrogate halves. Offsets are UTF-16 indices; they
 * equal Python's code-point offsets for any text in the Basic Multilingual Plane,
 * and slicing the same string with them gives the same words either way.
 */
export type WordSpan = [word: string, start: number, end: number];

// Order matters: the first alternative that matches at a position wins (same as Python).
const WORD_RE = new RegExp(
    [
        '[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z][A-Za-z0-9]*', // UPI VPA: swiggy@icici, 98765@ybl
        '[0-9]+(?:,[0-9]+)*(?:\\.[0-9]+)?', // number: 500, 1,23,456.78 (no trailing '.')
        '[A-Za-z_][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*)*', // word: XX1234, icicibank.com ('Rs.250' -> 'Rs')
        '[^\\sA-Za-z0-9_]', // any other single character: . - / ₹ * : ;
    ].join('|'),
    'gu',
);

export const wordSpans = (text: string): WordSpan[] => {
    const spans: WordSpan[] = [];
    for (const m of text.matchAll(WORD_RE)) {
        spans.push([m[0], m.index, m.index + m[0].length]);
    }
    return spans;
};
