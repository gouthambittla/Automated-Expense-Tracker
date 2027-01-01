import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ExpenseSlice } from '../../store/slices/expenseSlice';
import useStore from '../../store/useStore';
import type { SmsFeedbackPayload } from '../../services/expenseAPI';
import { clearSession, saveSession } from '../../services/session';
import { captureStore, type CapturedItem } from '../captureStore';
import { feedbackQueue } from '../feedback';
import { syncPending } from '../sync';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const draft = (ref: string): CapturedItem['draft'] =>
    ({ entryType: 'expense', sourceType: 'sms', amount: 250, paymentDate: '2025-12-03', title: 'Paid to SWIGGY', sourceRef: ref });

const item = (ref: string, status: CapturedItem['status']): CapturedItem => ({
    ref,
    status,
    draft: draft(ref),
    originalDraft: draft(ref),
    modelOutput: null,
    parsed: {} as CapturedItem['parsed'],
    capturedAt: 0,
});

const SMS_TEXT = 'Dear UPI user A/C X1234 debited by 250.0 trf to SWIGGY Refno 1 -SBI';

const feedback = (ref: string, outcome: SmsFeedbackPayload['outcome'] = 'dismissed'): SmsFeedbackPayload => ({
    sourceRef: ref,
    sender: 'VM-SBIUPI',
    sourceText: SMS_TEXT,
    parserOutput: { patternId: 'sbi_upi_debit' },
    modelOutput: null,
    finalValues: outcome === 'dismissed' ? null : { amount: 250, direction: 'debit', counterparty: 'SWIGGY', date: '2025-12-03', entryType: 'expense', category: 'Food' },
    outcome,
    parserVersion: 'rules-test',
    modelVersion: null,
});

const store = () => useStore.getState() as ExpenseSlice;

const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

const serverExpense = { id: 'e1', title: 'Paid to SWIGGY', amount: 250, payment_date: '2025-12-03', entry_type: 'expense', category: 'Food' };

/** POST answers with `post`; GET lists one expense. */
const mockFetch = (post: () => unknown) => {
    const fetchMock = jest.fn(async (_url: string, init?: { method?: string }) =>
        init?.method === 'POST' ? post() : json(200, { expenses: [serverExpense] }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    return fetchMock;
};

const posts = (fetchMock: jest.Mock) => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
const statusOf = async (ref: string) => (await captureStore.getAll()).find((i) => i.ref === ref)?.status;

beforeEach(async () => {
    await AsyncStorage.clear();
    await saveSession({ accessToken: 'tok', refreshToken: null });
    store().setExpenses([]);
});

describe('syncPending', () => {
    it('marks an item synced on 201, sends its sourceRef and refreshes the store', async () => {
        const fetchMock = mockFetch(() => json(201, { expense: serverExpense }));
        await captureStore.addIfNew(item('a', 'pending_sync'));

        expect(await syncPending()).toEqual({ synced: 1, failed: 0, authFailed: false });
        expect(await statusOf('a')).toBe('synced');
        const [, init] = posts(fetchMock)[0];
        expect(JSON.parse(init.body)).toMatchObject({ sourceRef: 'a', amount: 250 });
        expect(init.headers.Authorization).toBe('Bearer tok');
        expect(store().expenses).toEqual([expect.objectContaining({ id: 'e1', name: 'Paid to SWIGGY', entryType: 'expense' })]);
    });

    it('treats 200 duplicate as synced', async () => {
        mockFetch(() => json(200, { message: 'Expense already exists', expense: serverExpense, duplicate: true }));
        await captureStore.addIfNew(item('a', 'pending_sync'));

        expect(await syncPending()).toEqual({ synced: 1, failed: 0, authFailed: false });
        expect(await statusOf('a')).toBe('synced');
    });

    it('keeps items pending and stops on 401', async () => {
        const fetchMock = mockFetch(() => json(401, { message: 'Invalid token' }));
        await captureStore.addIfNew(item('a', 'pending_sync'));
        await captureStore.addIfNew(item('b', 'pending_sync'));

        expect(await syncPending()).toEqual({ synced: 0, failed: 0, authFailed: true });
        expect(await statusOf('a')).toBe('pending_sync');
        expect(await statusOf('b')).toBe('pending_sync');
        expect(posts(fetchMock)).toHaveLength(1);
    });

    it('reports authFailed without a token and posts nothing', async () => {
        await clearSession();
        const fetchMock = mockFetch(() => json(201, { expense: serverExpense }));
        await captureStore.addIfNew(item('a', 'pending_sync'));

        expect(await syncPending()).toEqual({ synced: 0, failed: 0, authFailed: true });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('leaves items pending on a network error or 5xx', async () => {
        let call = 0;
        mockFetch(() => {
            call++;
            if (call === 1) throw new TypeError('Network request failed');
            return json(503, { message: 'down' });
        });
        await captureStore.addIfNew(item('a', 'pending_sync'));
        await captureStore.addIfNew(item('b', 'pending_sync'));

        expect(await syncPending()).toEqual({ synced: 0, failed: 2, authFailed: false });
        expect(await statusOf('a')).toBe('pending_sync');
        expect(await statusOf('b')).toBe('pending_sync');
    });

    it('sends an item the server rejects as invalid (400) to review', async () => {
        mockFetch(() => json(400, { message: 'Invalid expense' }));
        await captureStore.addIfNew(item('a', 'pending_sync'));

        expect(await syncPending()).toEqual({ synced: 0, failed: 1, authFailed: false });
        expect(await statusOf('a')).toBe('needs_review');
    });

    it('never posts needs_review items', async () => {
        const fetchMock = mockFetch(() => json(201, { expense: serverExpense }));
        await captureStore.addIfNew(item('a', 'needs_review'));

        expect(await syncPending()).toEqual({ synced: 0, failed: 0, authFailed: false });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('runs one sync at a time', async () => {
        const fetchMock = mockFetch(() => json(201, { expense: serverExpense }));
        await captureStore.addIfNew(item('a', 'pending_sync'));

        await Promise.all([syncPending(), syncPending()]);
        expect(posts(fetchMock)).toHaveLength(1);
    });
});

const FEEDBACK_URL = /\/api\/sms\/feedback$/;

/** /api/expenses POST answers 201; /api/sms/feedback answers with `onFeedback`; GET lists one expense. */
const mockFetchWithFeedback = (onFeedback: (body: SmsFeedbackPayload) => unknown) => {
    const calls: string[] = [];
    const fetchMock = jest.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (init?.method !== 'POST') return json(200, { expenses: [serverExpense] });
        if (FEEDBACK_URL.test(url)) {
            const body = JSON.parse(init.body!);
            calls.push(`feedback:${body.sourceRef}`);
            return onFeedback(body);
        }
        calls.push(`expense:${JSON.parse(init.body!).sourceRef}`);
        return json(201, { expense: serverExpense });
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    return { fetchMock, calls };
};

const queuedRefs = async () => (await feedbackQueue.getAll()).map((r) => `${r.sourceRef}:${r.outcome}`);

describe('syncPending: feedback queue', () => {
    let warn: jest.SpyInstance;
    beforeEach(() => {
        warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => warn.mockRestore());

    it('posts the exact contract body after expenses and removes it on 201', async () => {
        const { fetchMock, calls } = mockFetchWithFeedback(() => json(201, { feedback: { id: 1, outcome: 'confirmed_unchanged' } }));
        await captureStore.addIfNew(item('a', 'pending_sync'));
        await feedbackQueue.enqueue(feedback('a', 'confirmed_unchanged'));
        await feedbackQueue.enqueue(feedback('b'));

        expect(await syncPending()).toEqual({ synced: 1, failed: 0, authFailed: false });
        expect(calls).toEqual(['expense:a', 'feedback:a', 'feedback:b']);
        const [, init] = fetchMock.mock.calls.find(([url]) => FEEDBACK_URL.test(url))! as unknown as [string, RequestInit & { body: string; headers: Record<string, string> }];
        expect(JSON.parse(init.body)).toEqual(feedback('a', 'confirmed_unchanged'));
        expect(init.headers.Authorization).toBe('Bearer tok');
        expect(await feedbackQueue.getAll()).toEqual([]);
    });

    it('treats 200 duplicate as done', async () => {
        mockFetchWithFeedback(() => json(200, { feedback: null, duplicate: true }));
        await feedbackQueue.enqueue(feedback('a'));
        await syncPending();
        expect(await feedbackQueue.getAll()).toEqual([]);
    });

    it('keeps records and reports authFailed on 401', async () => {
        const { calls } = mockFetchWithFeedback(() => json(401, { message: 'Invalid token' }));
        await feedbackQueue.enqueue(feedback('a'));
        await feedbackQueue.enqueue(feedback('b'));

        expect(await syncPending()).toEqual({ synced: 0, failed: 0, authFailed: true });
        expect(calls).toEqual(['feedback:a']);
        expect(await queuedRefs()).toEqual(['a:dismissed', 'b:dismissed']);
    });

    it('drops a record the server rejects with 400 and logs no SMS text', async () => {
        mockFetchWithFeedback((body) =>
            body.sourceRef === 'bad'
                ? json(400, { message: 'Invalid payload', errors: ['finalValues: finalValues is required unless outcome is dismissed'] })
                : json(201, { feedback: { id: 2, outcome: 'dismissed' } }),
        );
        await feedbackQueue.enqueue(feedback('bad', 'edited_in_review'));
        await feedbackQueue.enqueue(feedback('ok'));

        await syncPending();
        expect(await feedbackQueue.getAll()).toEqual([]);
        expect(warn).toHaveBeenCalled();
        const logged = warn.mock.calls.flat().map(String).join(' ');
        expect(logged).toContain('400');
        expect(logged).not.toContain(SMS_TEXT);
        expect(logged).not.toContain('SWIGGY');
    });

    it('keeps the record and stops the pass on a network error', async () => {
        const { calls } = mockFetchWithFeedback(() => {
            throw new TypeError('Network request failed');
        });
        await feedbackQueue.enqueue(feedback('a'));
        await feedbackQueue.enqueue(feedback('b'));

        expect(await syncPending()).toEqual({ synced: 0, failed: 0, authFailed: false });
        expect(calls).toEqual(['feedback:a']);
        expect(await queuedRefs()).toEqual(['a:dismissed', 'b:dismissed']);
    });

    it('keeps the record and stops the pass on 429 (rate limited)', async () => {
        const { calls } = mockFetchWithFeedback(() => json(429, { message: 'Too many requests' }));
        await feedbackQueue.enqueue(feedback('a'));
        await feedbackQueue.enqueue(feedback('b'));

        await syncPending();
        expect(calls).toEqual(['feedback:a']);
        expect(await queuedRefs()).toEqual(['a:dismissed', 'b:dismissed']);
    });

    it('keeps the record on 5xx and tries the next one', async () => {
        mockFetchWithFeedback((body) => (body.sourceRef === 'a' ? json(503, { message: 'down' }) : json(201, { feedback: { id: 3 } })));
        await feedbackQueue.enqueue(feedback('a'));
        await feedbackQueue.enqueue(feedback('b'));

        await syncPending();
        expect(await queuedRefs()).toEqual(['a:dismissed']);
    });

    it('holds feedback for an SMS whose expense has not synced yet', async () => {
        const fetchMock = jest.fn(async (url: string, init?: { method?: string }) => {
            if (init?.method !== 'POST') return json(200, { expenses: [] });
            if (FEEDBACK_URL.test(url)) return json(201, { feedback: { id: 4 } });
            return json(503, { message: 'down' });
        });
        global.fetch = fetchMock as unknown as typeof fetch;
        await captureStore.addIfNew(item('a', 'pending_sync'));
        await feedbackQueue.enqueue(feedback('a', 'confirmed_unchanged'));

        await syncPending();
        expect(fetchMock.mock.calls.filter(([url]) => FEEDBACK_URL.test(url))).toHaveLength(0);
        expect(await queuedRefs()).toEqual(['a:confirmed_unchanged']);
    });

    it('does not post feedback when expenses hit 401', async () => {
        const fetchMock = jest.fn(async () => json(401, { message: 'Invalid token' }));
        global.fetch = fetchMock as unknown as typeof fetch;
        await captureStore.addIfNew(item('a', 'pending_sync'));
        await feedbackQueue.enqueue(feedback('b'));

        expect(await syncPending()).toEqual({ synced: 0, failed: 0, authFailed: true });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(await queuedRefs()).toEqual(['b:dismissed']);
    });

    it('posts each record once when two syncs overlap', async () => {
        const { calls } = mockFetchWithFeedback(() => json(201, { feedback: { id: 5 } }));
        await feedbackQueue.enqueue(feedback('a'));
        await Promise.all([syncPending(), syncPending()]);
        expect(calls).toEqual(['feedback:a']);
    });
});
