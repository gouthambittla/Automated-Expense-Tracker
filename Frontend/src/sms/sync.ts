import AsyncStorage from '@react-native-async-storage/async-storage';
import { postCapturedExpenseRequest, postSmsFeedbackRequest, type CreateExpensePayload } from '../services/expenseAPI';
import { reloadExpenses } from '../utils/reloadExpenses';
import { captureStore } from './captureStore';
import { feedbackQueue } from './feedback';

export type SyncResult = { synced: number; failed: number; authFailed: boolean };

const TOKEN_KEY = 'auth_token';

let inFlight: Promise<SyncResult> | null = null;

const runSync = async (): Promise<SyncResult> => {
    const result: SyncResult = { synced: 0, failed: 0, authFailed: false };
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return { ...result, authFailed: true };

    const pending = (await captureStore.getAll()).filter((i) => i.status === 'pending_sync');
    for (const item of pending) {
        if (item.draft.amount === null) {
            // decide() never queues these; if one gets here, the user has to fill it in.
            await captureStore.update(item.ref, { status: 'needs_review' });
            result.failed++;
            continue;
        }

        let status: number;
        try {
            ({ status } = await postCapturedExpenseRequest(token, item.draft as CreateExpensePayload & { sourceRef: string }));
        } catch {
            result.failed++; // offline: try again next time
            continue;
        }

        if (status === 201 || status === 200) {
            await captureStore.update(item.ref, { status: 'synced' });
            result.synced++;
        } else if (status === 401) {
            // Token expired: keep everything pending until the user logs in again.
            result.authFailed = true;
            break;
        } else if (status >= 400 && status < 500) {
            // The server will never accept this draft as is: let the user fix it.
            await captureStore.update(item.ref, { status: 'needs_review' });
            result.failed++;
        } else {
            result.failed++;
        }
    }

    if (result.synced > 0) {
        try {
            await reloadExpenses(token);
        } catch {
            // The items are saved; the list refreshes on the next screen load.
        }
    }

    if (!result.authFailed) await pushFeedback(token, result);
    return result;
};

/**
 * Sends queued feedback after the expenses, so the backend can link each record to its
 * synced expense. 201/200 duplicate → done; 400 → dropped (it will never be accepted);
 * 401 → kept, authFailed; network error or 429 → kept and the pass stops; anything
 * else → kept for the next sync.
 */
const pushFeedback = async (token: string, result: SyncResult): Promise<void> => {
    const records = await feedbackQueue.getAll();
    if (records.length === 0) return;
    const awaitingExpense = new Set(
        (await captureStore.getAll()).filter((i) => i.status === 'pending_sync').map((i) => i.ref),
    );

    for (const record of records) {
        if (awaitingExpense.has(record.sourceRef)) continue; // send once its expense is synced

        let status: number;
        let data: any;
        try {
            ({ status, data } = await postSmsFeedbackRequest(token, record));
        } catch {
            return; // offline: try again next time
        }

        if (status === 201 || status === 200) {
            await feedbackQueue.remove(record);
        } else if (status === 401) {
            result.authFailed = true;
            return;
        } else if (status === 429) {
            return; // rate limited (shared with /api/sms/*): wait for the next sync
        } else if (status === 400) {
            await feedbackQueue.remove(record);
            // Validation messages only; never the record, which holds the SMS text.
            const errors = Array.isArray(data?.errors) ? data.errors.filter((e: unknown) => typeof e === 'string') : [];
            console.warn(`SMS feedback rejected (400, ${record.outcome}): ${errors.join('; ') || data?.message || 'invalid payload'}`);
        }
    }
};

/**
 * Posts every pending_sync item, then the queued SMS feedback. Only one sync runs at a
 * time; a second call joins the first.
 */
export const syncPending = (): Promise<SyncResult> => {
    if (!inFlight) {
        inFlight = runSync().finally(() => {
            inFlight = null;
        });
    }
    return inFlight;
};
