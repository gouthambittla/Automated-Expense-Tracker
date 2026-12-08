import AsyncStorage from '@react-native-async-storage/async-storage';
import { smsFixtures } from '../__fixtures__/sms-fixtures';
import { captureStore } from '../captureStore';
import { smsPatterns } from '../patterns';
import { processSms } from '../pipeline';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const fixture = (name: string) => {
    const f = smsFixtures.find((x) => x.name === name);
    if (!f) throw new Error(`no fixture ${name}`);
    return f.msg;
};

const upiDebit = fixture('SBI UPI debit');

beforeEach(async () => {
    await AsyncStorage.clear();
});

describe('processSms', () => {
    it('ignores an OTP and stores nothing', async () => {
        expect(await processSms(fixture('SBI card OTP'))).toBe('ignored');
        expect(await captureStore.getAll()).toEqual([]);
    });

    it('stores an unverified-format SMS for review, then reports the repeat as a duplicate', async () => {
        expect(await processSms(upiDebit)).toBe('review');
        expect(await processSms(upiDebit)).toBe('duplicate');
        const all = await captureStore.getAll();
        expect(all).toHaveLength(1);
        expect(all[0]).toMatchObject({ status: 'needs_review', draft: { amount: 250, sourceType: 'sms' } });
        expect(all[0].draft.sourceRef).toBe(all[0].ref);
    });

    it('keeps a copy of the draft at capture time and no model output yet', async () => {
        await processSms(upiDebit);
        const [stored] = await captureStore.getAll();
        expect(stored.modelOutput).toBeNull();
        expect(stored.originalDraft).toEqual(stored.draft);
        expect(stored.originalDraft).not.toBe(stored.draft);
    });

    it('stores exactly one item when the same SMS is processed concurrently', async () => {
        const outcomes = await Promise.all([processSms(upiDebit), processSms(upiDebit)]);
        expect(outcomes.sort()).toEqual(['duplicate', 'review']);
        expect(await captureStore.getAll()).toHaveLength(1);
    });

    it('queues a clean parse from a verified format for sync', async () => {
        const pattern = smsPatterns.find((p) => p.id === 'sbi_upi_debit')!;
        pattern.verified = true;
        try {
            expect(await processSms(upiDebit)).toBe('auto');
            expect(await captureStore.counts()).toEqual({ needsReview: 0, pendingSync: 1 });
        } finally {
            pattern.verified = false;
        }
    });
});
