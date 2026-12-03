import AsyncStorage from '@react-native-async-storage/async-storage';
import { captureStore, type CapturedItem } from '../captureStore';
import { dismissItem, listNeedsReview, reviewReasonText, saveReviewedItem, validateReviewEdits } from '../review';
import { syncPending } from '../sync';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../sync', () => ({ syncPending: jest.fn(async () => ({ synced: 1, failed: 0, authFailed: false })) }));

const item = (ref: string, status: CapturedItem['status'], capturedAt: number, amount: number | null = 250): CapturedItem => ({
    ref,
    status,
    draft: {
        entryType: 'expense',
        sourceType: 'sms',
        amount,
        paymentDate: '2025-12-03',
        title: 'Debit from SBI XX1234',
        category: 'Other',
        isUserVerified: false,
        sourceRef: ref,
    },
    parsed: { reviewReasons: ['unverified_format'] } as unknown as CapturedItem['parsed'],
    capturedAt,
});

beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
});

describe('listNeedsReview', () => {
    it('returns only items waiting for review, newest first', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        await captureStore.addIfNew(item('b', 'synced', 2));
        await captureStore.addIfNew(item('c', 'needs_review', 3));
        await captureStore.addIfNew(item('d', 'dismissed', 4));
        expect((await listNeedsReview()).map((i) => i.ref)).toEqual(['c', 'a']);
    });
});

describe('validateReviewEdits', () => {
    const ok = { amount: '499.50', title: 'Paid to ZOMATO', entryType: 'expense' as const, category: 'Food', paymentDate: '2025-12-02' };

    it('accepts a complete edit', () => {
        expect(validateReviewEdits(ok)).toEqual({ ok: true, value: { amount: 499.5, title: 'Paid to ZOMATO', entryType: 'expense', category: 'Food', paymentDate: '2025-12-02' } });
    });

    it.each([
        [{ amount: '' }, 'amount'],
        [{ amount: '0' }, 'amount'],
        [{ amount: '-5' }, 'amount'],
        [{ amount: 'abc' }, 'amount'],
        [{ title: '   ' }, 'title'],
        [{ paymentDate: '02-12-2025' }, 'paymentDate'],
        [{ paymentDate: '2025-13-40' }, 'paymentDate'],
    ])('rejects %p', (patch, field) => {
        const res = validateReviewEdits({ ...ok, ...patch });
        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.errors).toHaveProperty(field);
    });

    it('drops the category for income and person transfers', () => {
        const res = validateReviewEdits({ ...ok, entryType: 'income' });
        expect(res.ok && res.value.category).toBeNull();
    });
});

describe('saveReviewedItem', () => {
    it('applies the edits, marks the item verified and queues it for sync', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1, null));
        await saveReviewedItem('a', { amount: 120, title: 'Paid to RAPIDO', entryType: 'expense', category: 'Transport', paymentDate: '2025-12-03' });

        const [saved] = await captureStore.getAll();
        expect(saved.status).toBe('pending_sync');
        expect(saved.draft).toMatchObject({ amount: 120, title: 'Paid to RAPIDO', category: 'Transport', isUserVerified: true, sourceRef: 'a' });
        expect(syncPending).toHaveBeenCalledTimes(1);
    });

    it('sets paidTo from the title for a person transfer', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        await saveReviewedItem('a', { amount: 500, title: 'Tanvi', entryType: 'paid_to_person', category: null, paymentDate: '2025-12-03' });
        const [saved] = await captureStore.getAll();
        expect(saved.draft).toMatchObject({ entryType: 'paid_to_person', paidTo: 'Tanvi', category: null });
    });
});

describe('dismissItem', () => {
    it('marks the item dismissed without syncing', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        await dismissItem('a');
        expect((await captureStore.getAll())[0].status).toBe('dismissed');
        expect(syncPending).not.toHaveBeenCalled();
    });
});

describe('reviewReasonText', () => {
    it('explains every reason in plain words', () => {
        for (const r of ['unverified_format', 'missing_amount', 'missing_direction', 'card_bill_payment', 'self_transfer', 'reversal'] as const) {
            expect(reviewReasonText(r).length).toBeGreaterThan(5);
        }
    });
});
