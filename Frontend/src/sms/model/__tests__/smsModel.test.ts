import { ID2LABEL } from '../decode';
import { extractWithModel, MODEL_VERSION, setModelBackendLoader, type ModelBackend, type ModelFeeds } from '../smsModel';

const TEXT = 'Rs 500 debited from A/c XX1234';

/** Logits that tag word i with `tags[i]` (default "O") and classify as financial. */
const fakeBackend = (tags: Record<number, string> = {}): ModelBackend & { calls: ModelFeeds[] } => {
    const calls: ModelFeeds[] = [];
    return {
        calls,
        run: async (feeds) => {
            calls.push(feeds);
            const ner = feeds.wordIds.map((_, i) => {
                const target = ID2LABEL.indexOf(tags[i] ?? 'O');
                return ID2LABEL.map((_l, j) => (j === target ? 10 : 0));
            });
            return { clsLogits: [0, 6], nerLogits: ner };
        },
    };
};

afterEach(() => setModelBackendLoader(null));

describe('extractWithModel', () => {
    it('returns null when no backend is registered (Expo Go, Jest, no binding)', async () => {
        expect(await extractWithModel(TEXT)).toBeNull();
    });

    it.each([
        ['the loader throws', () => { throw new Error('native load failed'); }],
        ['the loader rejects', () => Promise.reject(new Error('no asset'))],
        ['the backend run rejects', async () => ({ run: () => Promise.reject(new Error('ort')) })],
        ['the backend run throws synchronously', async () => ({ run: () => { throw new Error('ort'); } })],
        ['the cls output has the wrong shape', async () => ({ run: async () => ({ clsLogits: [1, 2, 3], nerLogits: [] }) })],
        ['the ner rows are short', async () => ({ run: async () => ({ clsLogits: [0, 1], nerLogits: Array(8).fill([0, 1]) }) })],
        ['the output is missing', async () => ({ run: async () => undefined as never })],
    ])('never throws: null when %s', async (_name, loader) => {
        setModelBackendLoader(loader as () => Promise<ModelBackend>);
        await expect(extractWithModel(TEXT)).resolves.toBeNull();
    });

    it('decodes the backend output into a ModelOutput', async () => {
        // Words: Rs 500 debited from A / c XX1234
        const backend = fakeBackend({ 0: 'B-CURRENCY', 1: 'B-AMOUNT', 2: 'B-TRANSACTION_TYPE', 7: 'B-ACCOUNT_REF' });
        setModelBackendLoader(async () => backend);
        const out = await extractWithModel({ sender: 'VM-HDFCBK', body: TEXT, timestamp: 0 });
        expect(out).toMatchObject({
            isFinancial: true,
            amount: 500,
            currency: 'INR',
            transactionType: 'debited',
            accountRef: 'XX1234',
            modelVersion: MODEL_VERSION,
        });
        expect(out!.financialProb).toBeCloseTo(1 / (1 + Math.exp(-6)), 6);
        expect(out!.confidence).toBeGreaterThan(0.85);
        expect(backend.calls[0].wordIds).toHaveLength(8);
        expect(backend.calls[0].charIds[0]).toHaveLength(16);
    });

    it('does not run the model on a text with no words', async () => {
        const backend = fakeBackend();
        setModelBackendLoader(async () => backend);
        const out = await extractWithModel('   ');
        expect(out).toMatchObject({ isFinancial: false, confidence: 1, financialProb: 0, amount: null });
        expect(backend.calls).toHaveLength(0);
    });

    it('loads the backend once and reuses it', async () => {
        const loader = jest.fn(async () => fakeBackend());
        setModelBackendLoader(loader);
        await extractWithModel(TEXT);
        await extractWithModel(TEXT);
        expect(loader).toHaveBeenCalledTimes(1);
    });

    it('remembers a failed load instead of retrying on every SMS', async () => {
        const loader = jest.fn(async () => {
            throw new Error('no binding');
        });
        setModelBackendLoader(loader);
        await extractWithModel(TEXT);
        await extractWithModel(TEXT);
        expect(loader).toHaveBeenCalledTimes(1);
    });
});
