import AsyncStorage from '@react-native-async-storage/async-storage';
import { captureStore, clearCaptureStore, type CapturedItem } from '../captureStore';
import { smsRef } from '../smsRef';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const msg = { sender: 'VM-SBIUPI', body: 'debited by 250.0 trf to SWIGGY Refno 1', timestamp: 1_764_743_400_000 };

const item = (ref: string, status: CapturedItem['status']): CapturedItem => ({
    ref,
    status,
    draft: {} as CapturedItem['draft'],
    originalDraft: {} as CapturedItem['draft'],
    modelOutput: null,
    parsed: {} as CapturedItem['parsed'],
    capturedAt: 0,
});

const V1_KEY = 'sms_capture_items_v1';
const V2_KEY = 'sms_capture_items_v2';

beforeEach(async () => {
    await AsyncStorage.clear();
});

describe('smsRef', () => {
    it('is 16 hex chars and stable for equal input', () => {
        expect(smsRef(msg)).toMatch(/^[0-9a-f]{16}$/);
        expect(smsRef({ ...msg })).toBe(smsRef(msg));
    });

    it('differs when the timestamp differs', () => {
        expect(smsRef({ ...msg, timestamp: msg.timestamp + 1 })).not.toBe(smsRef(msg));
    });
});

describe('captureStore', () => {
    it('adds an item once and rejects the same ref again', async () => {
        expect(await captureStore.addIfNew(item('a', 'needs_review'))).toBe(true);
        expect(await captureStore.addIfNew(item('a', 'pending_sync'))).toBe(false);
        const all = await captureStore.getAll();
        expect(all).toHaveLength(1);
        expect(all[0].status).toBe('needs_review');
    });

    it('keeps every concurrent write', async () => {
        await Promise.all(['a', 'b', 'c', 'd'].map((r) => captureStore.addIfNew(item(r, 'pending_sync'))));
        await Promise.all([captureStore.update('a', { status: 'synced' }), captureStore.update('b', { status: 'dismissed' })]);
        const byRef = Object.fromEntries((await captureStore.getAll()).map((i) => [i.ref, i.status]));
        expect(byRef).toEqual({ a: 'synced', b: 'dismissed', c: 'pending_sync', d: 'pending_sync' });
    });

    it('counts items needing review and waiting to sync', async () => {
        await captureStore.addIfNew(item('a', 'needs_review'));
        await captureStore.addIfNew(item('b', 'pending_sync'));
        await captureStore.addIfNew(item('c', 'pending_sync'));
        await captureStore.addIfNew(item('d', 'synced'));
        expect(await captureStore.counts()).toEqual({ needsReview: 1, pendingSync: 2 });
    });

    it('clearCaptureStore empties the store', async () => {
        await captureStore.addIfNew(item('a', 'needs_review'));
        await clearCaptureStore();
        expect(await captureStore.getAll()).toEqual([]);
        expect(await captureStore.counts()).toEqual({ needsReview: 0, pendingSync: 0 });
    });

    it('clearCaptureStore also removes a leftover v1 list', async () => {
        await AsyncStorage.setItem(V1_KEY, JSON.stringify([{ ref: 'old' }]));
        await clearCaptureStore();
        expect(await AsyncStorage.getItem(V1_KEY)).toBeNull();
        expect(await captureStore.getAll()).toEqual([]);
    });

    it('keeps the draft at capture time when a later update changes the draft', async () => {
        await captureStore.addIfNew({ ...item('a', 'needs_review'), draft: { title: 'x' } as CapturedItem['draft'], originalDraft: { title: 'x' } as CapturedItem['draft'] });
        await captureStore.update('a', { draft: { title: 'y' } as CapturedItem['draft'] });
        const [saved] = await captureStore.getAll();
        expect(saved.draft.title).toBe('y');
        expect(saved.originalDraft.title).toBe('x');
    });
});

describe('captureStore v1 → v2 migration', () => {
    const v1Item = (ref: string, status: string) => ({
        ref,
        status,
        draft: { entryType: 'expense', amount: 250, title: 'Paid to SWIGGY', paymentDate: '2025-12-03', sourceRef: ref },
        parsed: { patternId: 'sbi_upi_debit' },
        capturedAt: 7,
    });

    it('moves v1 items to v2 once, with originalDraft = draft and modelOutput = null, then deletes v1', async () => {
        await AsyncStorage.setItem(V1_KEY, JSON.stringify([v1Item('a', 'needs_review'), v1Item('b', 'synced')]));

        const all = await captureStore.getAll();
        expect(all).toHaveLength(2);
        expect(all[0]).toMatchObject({ ref: 'a', status: 'needs_review', modelOutput: null, capturedAt: 7 });
        expect(all[0].originalDraft).toEqual(all[0].draft);
        expect(all[1]).toMatchObject({ ref: 'b', status: 'synced', modelOutput: null });

        expect(await AsyncStorage.getItem(V1_KEY)).toBeNull();
        expect(JSON.parse((await AsyncStorage.getItem(V2_KEY))!)).toHaveLength(2);
    });

    it('does not migrate again or overwrite v2 data', async () => {
        await AsyncStorage.setItem(V1_KEY, JSON.stringify([v1Item('a', 'needs_review')]));
        await captureStore.getAll();
        await captureStore.update('a', { status: 'dismissed' });

        // A stray v1 list (e.g. written by an old build) must not replace v2.
        await AsyncStorage.setItem(V1_KEY, JSON.stringify([v1Item('z', 'needs_review')]));
        const all = await captureStore.getAll();
        expect(all.map((i) => [i.ref, i.status])).toEqual([['a', 'dismissed']]);
    });

    it('treats a corrupt v1 list as empty and still removes it', async () => {
        await AsyncStorage.setItem(V1_KEY, '{not json');
        expect(await captureStore.getAll()).toEqual([]);
        expect(await AsyncStorage.getItem(V1_KEY)).toBeNull();
    });

    it('migrates exactly once under concurrent first reads', async () => {
        await AsyncStorage.setItem(V1_KEY, JSON.stringify([v1Item('a', 'needs_review')]));
        await Promise.all([captureStore.getAll(), captureStore.addIfNew(item('b', 'pending_sync')), captureStore.counts()]);
        expect((await captureStore.getAll()).map((i) => i.ref)).toEqual(['a', 'b']);
    });
});
