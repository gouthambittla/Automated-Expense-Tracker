import AsyncStorage from '@react-native-async-storage/async-storage';
import { captureStore, clearCaptureStore, type CapturedItem } from '../captureStore';
import { smsRef } from '../smsRef';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const msg = { sender: 'VM-SBIUPI', body: 'debited by 250.0 trf to SWIGGY Refno 1', timestamp: 1_764_743_400_000 };

const item = (ref: string, status: CapturedItem['status']): CapturedItem =>
    ({ ref, status, draft: {} as CapturedItem['draft'], parsed: {} as CapturedItem['parsed'], capturedAt: 0 });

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
});
