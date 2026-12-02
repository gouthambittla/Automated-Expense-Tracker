import AsyncStorage from '@react-native-async-storage/async-storage';
import { getExpensesRequest, postCapturedExpenseRequest, type CreateExpensePayload } from '../services/expenseAPI';
import type { ExpenseSlice } from '../store/slices/expenseSlice';
import useStore from '../store/useStore';
import { lightTheme } from '../theme/GlobalTheme';
import { mapExpenseToStoreItem } from '../utils/mapExpense';
import { captureStore } from './captureStore';

export type SyncResult = { synced: number; failed: number; authFailed: boolean };

const TOKEN_KEY = 'auth_token';

let inFlight: Promise<SyncResult> | null = null;

const refreshStore = async (token: string) => {
    const data = await getExpensesRequest(token);
    const state = useStore.getState() as ExpenseSlice;
    // Keep the icon colour the screens already use; sync runs outside React, without the theme.
    const iconBg = state.expenses[0]?.iconBgColor ?? lightTheme.colors.tertiaryContainer;
    state.setExpenses((data.expenses || []).map((e: any, idx: number) => mapExpenseToStoreItem(e, idx, iconBg)));
};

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
            await refreshStore(token);
        } catch {
            // The items are saved; the list refreshes on the next screen load.
        }
    }
    return result;
};

/** Posts every pending_sync item. Only one sync runs at a time; a second call joins the first. */
export const syncPending = (): Promise<SyncResult> => {
    if (!inFlight) {
        inFlight = runSync().finally(() => {
            inFlight = null;
        });
    }
    return inFlight;
};
