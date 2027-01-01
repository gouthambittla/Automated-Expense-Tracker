import AsyncStorage from '@react-native-async-storage/async-storage';
import { resetSmsCapture } from '../sms/catchUp';
import { syncPending } from '../sms/sync';
import { logoutRequest, type AuthResponse } from './authApi';
import { clearSession, getSession, saveSession } from './session';

export type User = {
    id?: number;
    name?: string;
    email: string;
};

/** Kept when the session expires, so the next login can tell whose captured SMS are on the phone. */
const USER_KEY = 'auth_user';

const isSameUser = (a: User, b: User) =>
    a.id != null && b.id != null ? a.id === b.id : a.email.toLowerCase() === b.email.toLowerCase();

/** The logged-in account on app launch, or null. */
export const restoreAccount = async (): Promise<{ user: User; token: string } | null> => {
    const session = await getSession();
    const savedUser = await AsyncStorage.getItem(USER_KEY);
    return session && savedUser ? { user: JSON.parse(savedUser), token: session.accessToken } : null;
};

/** After a login or signup. Keeps unsynced SMS items only when the same account logs back in. */
export const startAccountSession = async (data: AuthResponse, user: User): Promise<void> => {
    const previous = await AsyncStorage.getItem(USER_KEY);
    if (previous && !isSameUser(JSON.parse(previous), user)) await resetSmsCapture();

    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
    await saveSession({ accessToken: data.token, refreshToken: data.refreshToken ?? null });

    // Send what was waiting for this login.
    syncPending().catch(() => undefined);
};

/** Logout chosen by the user: removes everything of this account from the phone. */
export const endAccountSession = async (): Promise<void> => {
    const session = await getSession().catch(() => null);
    await clearSession();
    // Captured SMS belong to this account: never let the next login sync them.
    await resetSmsCapture();
    await AsyncStorage.removeItem(USER_KEY);

    // Best effort: offline, the server copy simply expires.
    if (session?.refreshToken) logoutRequest(session.refreshToken).catch(() => undefined);
};
