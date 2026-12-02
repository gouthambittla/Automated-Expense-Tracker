import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ExpenseSlice } from '../../store/slices/expenseSlice';
import useStore from '../../store/useStore';
import { captureStore, type CapturedItem } from '../captureStore';
import { syncPending } from '../sync';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const item = (ref: string, status: CapturedItem['status']): CapturedItem => ({
    ref,
    status,
    draft: { entryType: 'expense', sourceType: 'sms', amount: 250, paymentDate: '2025-12-03', title: 'Paid to SWIGGY', sourceRef: ref },
    parsed: {} as CapturedItem['parsed'],
    capturedAt: 0,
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
    await AsyncStorage.setItem('auth_token', 'tok');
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
        await AsyncStorage.removeItem('auth_token');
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
