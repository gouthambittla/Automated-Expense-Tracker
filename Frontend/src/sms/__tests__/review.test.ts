import AsyncStorage from '@react-native-async-storage/async-storage';
import { captureStore, type CapturedItem } from '../captureStore';
import { feedbackQueue } from '../feedback';
import { PARSER_VERSION } from '../patterns';
import { dismissItem, listNeedsReview, reviewReasonText, saveReviewedItem, validateReviewEdits } from '../review';
import { syncPending } from '../sync';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../sync', () => ({ syncPending: jest.fn(async () => ({ synced: 1, failed: 0, authFailed: false })) }));

const SMS_TEXT = 'Dear UPI user A/C X1234 debited by 250.0 trf to SWIGGY Refno 1 -SBI';

const draftFor = (ref: string, amount: number | null): CapturedItem['draft'] => ({
    entryType: 'expense',
    sourceType: 'sms',
    amount,
    paymentDate: '2025-12-03',
    title: 'Debit from SBI XX1234',
    category: 'Other',
    paidTo: null,
    sourceText: SMS_TEXT,
    metadata: { patternId: 'generic_fallback', sender: 'VM-SBIUPI', parserVersion: PARSER_VERSION, modelVersion: null },
    isUserVerified: false,
    sourceRef: ref,
});

const parsed = { patternId: 'generic_fallback', amount: 250, reviewReasons: ['unverified_format'] } as unknown as CapturedItem['parsed'];

const item = (ref: string, status: CapturedItem['status'], capturedAt: number, amount: number | null = 250): CapturedItem => ({
    ref,
    status,
    draft: draftFor(ref, amount),
    originalDraft: draftFor(ref, amount),
    modelOutput: null,
    parsed,
    capturedAt,
});

/** The edits the review form sends when the user changes nothing. */
const unchangedEdits = { amount: 250, title: 'Debit from SBI XX1234', entryType: 'expense' as const, category: 'Other', paymentDate: '2025-12-03' };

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

describe('saveReviewedItem feedback', () => {
    it('queues confirmed_unchanged when the user saves the draft as is', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        await saveReviewedItem('a', unchangedEdits);

        expect(await feedbackQueue.getAll()).toEqual([
            {
                sourceRef: 'a',
                sender: 'VM-SBIUPI',
                sourceText: SMS_TEXT,
                parserOutput: parsed,
                modelOutput: null,
                finalValues: { amount: 250, direction: 'debit', counterparty: null, date: '2025-12-03', entryType: 'expense', category: 'Other' },
                outcome: 'confirmed_unchanged',
                parserVersion: PARSER_VERSION,
                modelVersion: null,
            },
        ]);
    });

    it.each([
        ['amount', { amount: 260 }],
        ['title / payee', { title: 'Paid to SWIGGY' }],
        ['entry type', { entryType: 'income' as const, category: null }],
        ['category', { category: 'Food' }],
        ['date', { paymentDate: '2025-12-02' }],
    ])('queues edited_in_review when the %s changed', async (_field, patch) => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        await saveReviewedItem('a', { ...unchangedEdits, ...patch });
        const [record] = await feedbackQueue.getAll();
        expect(record.outcome).toBe('edited_in_review');
    });

    it('counts filling in a missing amount as an edit', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1, null));
        await saveReviewedItem('a', unchangedEdits);
        const [record] = await feedbackQueue.getAll();
        expect(record).toMatchObject({ outcome: 'edited_in_review', finalValues: { amount: 250 } });
    });

    it('maps income to a credit and a person transfer to its payee', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        await saveReviewedItem('a', { ...unchangedEdits, title: 'Tanvi', entryType: 'paid_to_person', category: null });
        expect((await feedbackQueue.getAll())[0].finalValues).toEqual({
            amount: 250, direction: 'debit', counterparty: 'Tanvi', date: '2025-12-03', entryType: 'paid_to_person', category: null,
        });

        await captureStore.addIfNew(item('b', 'needs_review', 2));
        await saveReviewedItem('b', { ...unchangedEdits, title: 'Received from ACME CORP', entryType: 'income', category: null });
        expect((await feedbackQueue.getAll())[1].finalValues).toMatchObject({ direction: 'credit', counterparty: 'ACME CORP', entryType: 'income' });
    });

    it('compares against the capture-time draft, not an earlier edit', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        // e.g. a sync 400 sent an edited item back to review
        await captureStore.update('a', { draft: { ...draftFor('a', 999) } });
        await saveReviewedItem('a', unchangedEdits);
        expect((await feedbackQueue.getAll())[0].outcome).toBe('confirmed_unchanged');
    });
});

describe('dismissItem', () => {
    it('marks the item dismissed without syncing', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        await dismissItem('a');
        expect((await captureStore.getAll())[0].status).toBe('dismissed');
        expect(syncPending).not.toHaveBeenCalled();
    });

    it('queues a dismissed record with finalValues null', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        await dismissItem('a');
        expect(await feedbackQueue.getAll()).toEqual([
            {
                sourceRef: 'a',
                sender: 'VM-SBIUPI',
                sourceText: SMS_TEXT,
                parserOutput: parsed,
                modelOutput: null,
                finalValues: null,
                outcome: 'dismissed',
                parserVersion: PARSER_VERSION,
                modelVersion: null,
            },
        ]);
    });

    it('queues each (SMS, outcome) only once', async () => {
        await captureStore.addIfNew(item('a', 'needs_review', 1));
        await dismissItem('a');
        await dismissItem('a');
        expect(await feedbackQueue.getAll()).toHaveLength(1);
    });

    it('falls back to the current parser version and a null sender for items migrated from v1', async () => {
        const legacy = item('a', 'needs_review', 1);
        legacy.draft = { ...legacy.draft, metadata: { patternId: 'generic_fallback' } };
        legacy.originalDraft = legacy.draft;
        await captureStore.addIfNew(legacy);
        await dismissItem('a');
        expect((await feedbackQueue.getAll())[0]).toMatchObject({ sender: null, parserVersion: PARSER_VERSION });
    });
});

describe('reviewReasonText', () => {
    it('explains every reason in plain words', () => {
        for (const r of ['unverified_format', 'missing_amount', 'missing_direction', 'card_bill_payment', 'self_transfer', 'reversal'] as const) {
            expect(reviewReasonText(r).length).toBeGreaterThan(5);
        }
    });
});
