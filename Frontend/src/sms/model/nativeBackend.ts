/**
 * ModelBackend on top of the local Expo module modules/sms-model (ONNX Runtime Android).
 * Registered from index.js with setModelBackendLoader(loadNativeModelBackend).
 */
import { smsModelNative, type SmsModelNative } from '../../../modules/sms-model';
import { ID2LABEL } from './decode';
import { MODEL_VERSION, type ModelBackend } from './smsModel';

/**
 * Null when the native module is missing (Expo Go, Jest, iOS), the model asset isn't in
 * the build, or the bundled model is a different version from the JS vocab/labels
 * (mismatched ids would silently produce garbage, so rules-only is safer).
 */
export const createNativeBackend = (native: SmsModelNative | null): ModelBackend | null => {
    if (!native) return null;
    if (!native.isAvailable()) return null;
    if (native.getModelVersion() !== MODEL_VERSION) return null;

    const labels = ID2LABEL.length;
    return {
        run: async ({ wordIds, charIds }) => {
            const n = wordIds.length;
            const { cls, ner } = await native.run(wordIds, charIds.flat(), n);
            if (!Array.isArray(cls) || !Array.isArray(ner) || ner.length !== n * labels) {
                throw new Error('unexpected native model output');
            }
            const rows: number[][] = [];
            for (let i = 0; i < n; i++) rows.push(ner.slice(i * labels, (i + 1) * labels));
            return { clsLogits: cls, nerLogits: rows };
        },
    };
};

export const loadNativeModelBackend = async (): Promise<ModelBackend | null> => createNativeBackend(smsModelNative);
