import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ModelOutput } from './model/smsModel';
import type { SmsExpenseDraft } from './toExpense';
import type { ParsedTransaction } from './types';

export type CaptureStatus = 'pending_sync' | 'needs_review' | 'synced' | 'dismissed';

export type CapturedItem = {
    ref: string;
    status: CaptureStatus;
    /** Current draft: what gets synced, including the user's review edits. */
    draft: SmsExpenseDraft;
    /** The draft exactly as built at capture time. Never updated; feedback compares against it. */
    originalDraft: SmsExpenseDraft;
    /** The fields the draft was built from: rules, or rules merged with the model (see pipeline.ts). */
    parsed: ParsedTransaction;
    /** What the on-device model produced. Null when it didn't run (clean rule match) or was unavailable. */
    modelOutput: ModelOutput | null;
    capturedAt: number;
};

const STORAGE_KEY = 'sms_capture_items_v2';
/** Pre-feedback format: items without originalDraft / modelOutput. Migrated once, then deleted. */
const LEGACY_KEY_V1 = 'sms_capture_items_v1';

// Every read-modify-write runs on this chain, one after another, so two callers
// (e.g. the live listener and the inbox catch-up) never overwrite each other.
let queue: Promise<unknown> = Promise.resolve();

const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
};

const parseList = (raw: string | null): any[] => {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

/**
 * One-time move from v1: each item keeps its fields, gets originalDraft = its current
 * draft (the closest record of the capture-time values) and modelOutput = null.
 * Writes v2 before deleting v1, so a crash in between loses nothing.
 */
const migrateV1 = async (): Promise<CapturedItem[] | null> => {
    const legacy = await AsyncStorage.getItem(LEGACY_KEY_V1);
    if (legacy === null) return null;
    const migrated: CapturedItem[] = parseList(legacy).map((i) => ({
        ...i,
        originalDraft: i.originalDraft ?? i.draft,
        modelOutput: i.modelOutput ?? null,
    }));
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
    await AsyncStorage.removeItem(LEGACY_KEY_V1);
    return migrated;
};

// Only ever called inside serialized(), so the migration runs once even under concurrent callers.
const load = async (): Promise<CapturedItem[]> => {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw !== null) return parseList(raw);
    return (await migrateV1()) ?? [];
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

/** Removes every captured item (and any unmigrated v1 list). Called on logout. */
export const clearCaptureStore = (): Promise<void> =>
    serialized(() => AsyncStorage.multiRemove([STORAGE_KEY, LEGACY_KEY_V1]));
