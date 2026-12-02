import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SmsExpenseDraft } from './toExpense';
import type { ParsedTransaction } from './types';

export type CaptureStatus = 'pending_sync' | 'needs_review' | 'synced' | 'dismissed';

export type CapturedItem = {
    ref: string;
    status: CaptureStatus;
    draft: SmsExpenseDraft;
    parsed: ParsedTransaction;
    capturedAt: number;
};

const STORAGE_KEY = 'sms_capture_items_v1';

// Every read-modify-write runs on this chain, one after another, so two callers
// (e.g. the live listener and the inbox catch-up) never overwrite each other.
let queue: Promise<unknown> = Promise.resolve();

const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
};

const load = async (): Promise<CapturedItem[]> => {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const save = (items: CapturedItem[]) => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));

export const captureStore = {
    getAll: (): Promise<CapturedItem[]> => serialized(load),

    /** Stores the item unless one with the same ref exists. Returns true if it was added. */
    addIfNew: (item: CapturedItem): Promise<boolean> =>
        serialized(async () => {
            const items = await load();
            if (items.some((i) => i.ref === item.ref)) return false;
            await save([...items, item]);
            return true;
        }),

    update: (ref: string, patch: Partial<Pick<CapturedItem, 'status' | 'draft'>>): Promise<void> =>
        serialized(async () => {
            const items = await load();
            await save(items.map((i) => (i.ref === ref ? { ...i, ...patch } : i)));
        }),

    counts: (): Promise<{ needsReview: number; pendingSync: number }> =>
        serialized(async () => {
            const items = await load();
            return {
                needsReview: items.filter((i) => i.status === 'needs_review').length,
                pendingSync: items.filter((i) => i.status === 'pending_sync').length,
            };
        }),
};

/** Removes every captured item. Called on logout. */
export const clearCaptureStore = (): Promise<void> => serialized(() => AsyncStorage.removeItem(STORAGE_KEY));
