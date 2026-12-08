/**
 * Parity with the Python reference (AiModel/serve/student_features.py, sms_tokens.py,
 * extract_result.py) on model/student/parity_fixtures.json.
 *
 * Covered here: word spans, word keys, every id, and decoding (entities, amount, fields)
 * from the fixture's tags. Not covered: the model run itself (tags, probabilities,
 * confidence). That needs an ONNX runtime; onnxruntime-node (~220 MB, not a project
 * dependency) can't run inside Jest's sandbox (its native outputs fail onnxruntime-common's
 * Float32Array instanceof check across realms), so that check runs as a plain Node script
 * on tsc output of runModel with an onnxruntime-node backend. On the phone the same
 * decoding runs on modules/sms-model's output (ORT Android, pinned 1.24.3).
 */
import * as fs from 'fs';
import * as path from 'path';
import parity from '../../__fixtures__/parity_fixtures.json';
import { buildResult, ID2LABEL } from '../decode';
import { encodeText, MAX_CHARS, MAX_WORDS, wordKey } from '../features';
import { MODEL_VERSION } from '../smsModel';
import { wordSpans } from '../wordSpans';

type Case = {
    name: string;
    text: string;
    spans: [string, number, number][];
    word_keys: string[];
    word_ids: number[];
    char_ids: number[][];
    mask: number[];
    cls_probs: number[];
    tags: string[];
    extract: Record<string, unknown> & { confidence: number };
};

const cases = parity.cases as unknown as Case[];

/** Every field except confidence (which needs the real per-word probabilities). */
const withoutConfidence = ({ confidence: _c, inferenceMs: _ms, ...rest }: Record<string, unknown>) => rest;

describe('parity fixtures', () => {
    it('match the bundled model version and limits', () => {
        expect(parity.model_version).toBe(MODEL_VERSION);
        expect(parity.max_words).toBe(MAX_WORDS);
        expect(parity.max_chars).toBe(MAX_CHARS);
        const versionTxt = fs.readFileSync(path.join(__dirname, '../../../../assets/models/version.txt'), 'utf-8').trim();
        expect(versionTxt).toBe(MODEL_VERSION);
        expect(cases.length).toBeGreaterThanOrEqual(50);
    });
});

describe.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    it('splits words at the same offsets', () => {
        expect(wordSpans(c.text)).toEqual(c.spans);
    });

    it('produces identical word keys and ids', () => {
        const enc = encodeText(c.text);
        expect(enc.spans.slice(0, MAX_WORDS).map(([w]) => wordKey(w))).toEqual(c.word_keys);
        expect(enc.wordIds).toEqual(c.word_ids);
        expect(enc.charIds).toEqual(c.char_ids);
        expect(enc.mask).toEqual(c.mask);
    });

    it('decodes the fixture tags into the same fields', () => {
        // One-hot word probabilities from the expected tags: everything but confidence is
        // a function of the tags and the classifier decision alone.
        const label2id = new Map(ID2LABEL.map((l, i) => [l, i]));
        const wordProbs = c.tags.map((t) => ID2LABEL.map((_l, j) => (j === label2id.get(t) ? 1 : 0)));
        const result = buildResult(c.text, c.spans, c.cls_probs, wordProbs);
        expect(withoutConfidence(result)).toEqual(withoutConfidence(c.extract));
    });
});
