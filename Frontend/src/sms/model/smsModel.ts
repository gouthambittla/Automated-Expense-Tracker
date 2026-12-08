/**
 * On-device student model (assets/models/sms_student.onnx): text -> ExtractResult.
 *
 * The ONNX runtime is reached through a ModelBackend, loaded lazily once per JS runtime
 * (the app and the headless SMS task each get their own). No backend -> every call
 * returns null and the pipeline keeps its rules-only behaviour; that is the case in
 * Expo Go, in Jest, and in any build without a working native ONNX binding.
 *
 * Never logs SMS text.
 */
import type { SmsMessage } from '../types';
import { buildResult, ID2LABEL, softmax, type ExtractResult } from './decode';
import { encodeText } from './features';

/** Must equal assets/models/version.txt (a test checks it). Bump together with the model files. */
export const MODEL_VERSION = 'student-2026-12-07-1';

/** What the pipeline stores: the Python extract() fields plus the classifier's financial probability. */
export type ModelOutput = ExtractResult & {
    /** P(financial) from the classifier head; the unknown-sender gate needs ≥ 0.9. */
    financialProb: number;
    modelVersion: string;
};

export type ModelFeeds = { wordIds: number[]; charIds: number[][]; mask: number[] };

/** Raw logits: cls [2] and ner [N][labels] (one row per fed word). */
export type ModelLogits = { clsLogits: ArrayLike<number>; nerLogits: ArrayLike<number>[] };

export type ModelBackend = { run(feeds: ModelFeeds): Promise<ModelLogits> };

export type ModelBackendLoader = () => Promise<ModelBackend | null>;

/**
 * Default: no backend. index.js registers the native one (modules/sms-model, see
 * nativeBackend.ts) at startup, before the headless SMS task, so both runtimes get it.
 */
const noBackend: ModelBackendLoader = async () => null;

let loader: ModelBackendLoader = noBackend;
let backend: Promise<ModelBackend | null> | null = null;

/** Sets how the backend is created (null = none). Drops any loaded session. */
export const setModelBackendLoader = (next: ModelBackendLoader | null): void => {
    loader = next ?? noBackend;
    backend = null;
};

// A failed load is remembered as "unavailable" for the rest of this JS runtime: retrying a
// broken native load on every SMS would only slow the pipeline down.
const getBackend = (): Promise<ModelBackend | null> => {
    // Promise.resolve().then: a loader that throws synchronously is caught here too.
    backend ??= Promise.resolve()
        .then(() => loader())
        .catch(() => null);
    return backend;
};

const now = () => globalThis.performance?.now?.() ?? Date.now();

/** Runs one text through a backend. Throws on a malformed model output. */
export const runModel = async (text: string, model: ModelBackend): Promise<ModelOutput> => {
    const start = now();
    const enc = encodeText(text);
    if (enc.spans.length === 0) {
        // No words: nothing to classify, so the model is not run (spec rule 6).
        const empty = buildResult(text, enc.spans, [1, 0], [], 0);
        return { ...empty, financialProb: 0, modelVersion: MODEL_VERSION };
    }

    const { clsLogits, nerLogits } = await model.run({ wordIds: enc.wordIds, charIds: enc.charIds, mask: enc.mask });
    const fed = enc.wordIds.length;
    const labels = ID2LABEL.length;
    if (clsLogits?.length !== 2 || nerLogits?.length !== fed || nerLogits.some((row) => row?.length !== labels)) {
        throw new Error('unexpected model output shape');
    }

    const clsProbs = softmax(clsLogits);
    // Words past MAX_WORDS were not fed in: they get "O" with probability 1.
    const wordProbs = enc.spans.map((_, i) => {
        if (i >= fed) return ID2LABEL.map((_l, j) => (j === 0 ? 1 : 0));
        return softmax(nerLogits[i]);
    });
    const result = buildResult(text, enc.spans, clsProbs, wordProbs, Math.round(now() - start));
    return { ...result, financialProb: clsProbs[1], modelVersion: MODEL_VERSION };
};

/**
 * The model's reading of one SMS body. Null when the model is unavailable or anything
 * goes wrong; never throws, so a model problem can only cost the hybrid step, never the
 * capture itself.
 */
export const extractWithModel = async (msg: SmsMessage | string): Promise<ModelOutput | null> => {
    try {
        const model = await getBackend();
        if (!model) return null;
        return await runModel(typeof msg === 'string' ? msg : msg.body, model);
    } catch {
        return null;
    }
};
