import type { SmsModelNative } from '../../../../modules/sms-model';
import { ID2LABEL } from '../decode';
import { createNativeBackend, loadNativeModelBackend } from '../nativeBackend';
import { extractWithModel, MODEL_VERSION, setModelBackendLoader } from '../smsModel';

const LABELS = ID2LABEL.length;
const TEXT = 'Rs 500 debited from A/c XX1234'; // 8 words

/** A mocked native module whose ner output tags word i with `tags[i]` (flat, row-major). */
const mockNative = (over: Partial<SmsModelNative> = {}, tags: Record<number, string> = {}) => {
    const run = jest.fn(async (wordIds: number[], _charIds: number[], n: number) => {
        const ner: number[] = [];
        for (let i = 0; i < n; i++) {
            const target = ID2LABEL.indexOf(tags[i] ?? 'O');
            for (let j = 0; j < LABELS; j++) ner.push(j === target ? 10 : 0);
        }
        return { cls: [0, 6], ner };
    });
    const native: SmsModelNative = {
        isAvailable: jest.fn(() => true),
        getModelVersion: jest.fn(() => MODEL_VERSION),
        run,
        ...over,
    };
    return native;
};

afterEach(() => setModelBackendLoader(null));

describe('createNativeBackend', () => {
    it('is null without the native module (Expo Go, Jest)', async () => {
        expect(createNativeBackend(null)).toBeNull();
        // In Jest the real module resolves to null, so the default loader gives no backend.
        expect(await loadNativeModelBackend()).toBeNull();
        setModelBackendLoader(loadNativeModelBackend);
        expect(await extractWithModel(TEXT)).toBeNull();
    });

    it('is null when the build has no model asset', () => {
        expect(createNativeBackend(mockNative({ isAvailable: () => false }))).toBeNull();
    });

    it('is null when the bundled model version differs from the JS vocab version', () => {
        expect(createNativeBackend(mockNative({ getModelVersion: () => 'student-old' }))).toBeNull();
        expect(createNativeBackend(mockNative({ getModelVersion: () => null }))).toBeNull();
    });

    it('flattens char ids for the native call and reshapes ner to [N][labels]', async () => {
        const native = mockNative();
        const backend = createNativeBackend(native)!;
        const charIds = [Array(16).fill(2), Array(16).fill(3)];
        const out = await backend.run({ wordIds: [10, 2], charIds, mask: [1, 1] });

        expect(native.run).toHaveBeenCalledWith([10, 2], [...Array(16).fill(2), ...Array(16).fill(3)], 2);
        expect(out.clsLogits).toEqual([0, 6]);
        expect(out.nerLogits).toHaveLength(2);
        out.nerLogits.forEach((row) => expect(row).toHaveLength(LABELS));
        expect(out.nerLogits[0][0]).toBe(10);
    });

    it('rejects a native output of the wrong length', async () => {
        const backend = createNativeBackend(mockNative({ run: async () => ({ cls: [0, 1], ner: [1, 2, 3] }) }))!;
        await expect(backend.run({ wordIds: [1], charIds: [Array(16).fill(0)], mask: [1] })).rejects.toThrow();
    });

    it('end to end through extractWithModel', async () => {
        const native = mockNative({}, { 0: 'B-CURRENCY', 1: 'B-AMOUNT', 2: 'B-TRANSACTION_TYPE', 7: 'B-ACCOUNT_REF' });
        setModelBackendLoader(async () => createNativeBackend(native));
        const out = await extractWithModel(TEXT);
        expect(out).toMatchObject({ isFinancial: true, amount: 500, transactionType: 'debited', accountRef: 'XX1234' });
        expect(native.run).toHaveBeenCalledWith(expect.any(Array), expect.any(Array), 8);
        expect((native.run as jest.Mock).mock.calls[0][1]).toHaveLength(8 * 16);
    });

    it('a native rejection makes extractWithModel return null, not throw', async () => {
        const native = mockNative({ run: jest.fn(() => Promise.reject(new Error('ERR_SMS_MODEL_LOAD'))) });
        setModelBackendLoader(async () => createNativeBackend(native));
        await expect(extractWithModel(TEXT)).resolves.toBeNull();
    });

    it('a native isAvailable that throws makes extractWithModel return null', async () => {
        const native = mockNative({
            isAvailable: () => {
                throw new Error('boom');
            },
        });
        setModelBackendLoader(async () => createNativeBackend(native));
        await expect(extractWithModel(TEXT)).resolves.toBeNull();
    });
});
