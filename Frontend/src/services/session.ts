import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** refreshToken identifies the session: it stays the same until logout. Null = logged in before refresh tokens existed. */
export type Session = { accessToken: string; refreshToken: string | null };

const SESSION_KEY = 'auth_session';
/** Where older app versions kept the access token, unencrypted. */
const LEGACY_TOKEN_KEY = 'auth_token';

// Secure storage doesn't exist on web. AFTER_FIRST_UNLOCK lets background work read it on iOS.
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
const storage =
    Platform.OS === 'web'
        ? AsyncStorage
        : {
              getItem: (key: string) => SecureStore.getItemAsync(key, options),
              setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value, options),
              removeItem: (key: string) => SecureStore.deleteItemAsync(key, options),
          };

export const saveSession = async (session: Session): Promise<void> => {
    await storage.setItem(SESSION_KEY, JSON.stringify(session));
    await AsyncStorage.removeItem(LEGACY_TOKEN_KEY);
};

export const clearSession = async (): Promise<void> => {
    await storage.removeItem(SESSION_KEY);
    await AsyncStorage.removeItem(LEGACY_TOKEN_KEY);
};

/** The saved session, or null when logged out. Moves a token saved by an older app version. */
export const getSession = async (): Promise<Session | null> => {
    const raw = await storage.getItem(SESSION_KEY);
    if (raw) return JSON.parse(raw);

    const legacy = await AsyncStorage.getItem(LEGACY_TOKEN_KEY);
    if (!legacy) {
        // Another call may have moved the legacy token between the two reads above.
        const moved = await storage.getItem(SESSION_KEY);
        return moved ? JSON.parse(moved) : null;
    }
    const session: Session = { accessToken: legacy, refreshToken: null };
    await saveSession(session);
    return session;
};

const expiredListeners = new Set<() => void>();

/** Called when the server ends the session, so the user has to log in again. Returns an unsubscribe. */
export const onSessionExpired = (listener: () => void): (() => void) => {
    expiredListeners.add(listener);
    return () => {
        expiredListeners.delete(listener);
    };
};

export const expireSession = async (): Promise<void> => {
    await clearSession();
    expiredListeners.forEach((listener) => listener());
};
