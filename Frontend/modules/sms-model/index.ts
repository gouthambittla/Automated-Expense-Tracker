import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/** Raw logits from the native session: cls [2], ner [n * labels] row-major. */
export type SmsModelLogits = { cls: number[]; ner: number[] };

export type SmsModelNative = {
    /** True when the model asset is in this build. Doesn't load the session. */
    isAvailable(): boolean;
    /** The bundled version.txt, or null. */
    getModelVersion(): string | null;
    /** wordIds [n], charIds [n * 16] row-major, n in 1..96. Runs off the JS thread. */
    run(wordIds: number[], charIds: number[], n: number): Promise<SmsModelLogits>;
};

/**
 * The native module, or null in Expo Go, on iOS/web, and in Jest. Callers must handle null
 * (the SMS pipeline then runs on rules only).
 */
export const smsModelNative: SmsModelNative | null =
    Platform.OS === 'android' ? requireOptionalNativeModule<SmsModelNative>('SmsModel') : null;
