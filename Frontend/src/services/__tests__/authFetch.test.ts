import AsyncStorage from '@react-native-async-storage/async-storage';
import { authFetch } from '../authFetch';
import { clearSession, getSession, onSessionExpired, saveSession } from '../session';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

type Init = { method: string; body?: string; headers: Record<string, string> };
const json = (status: number, body: unknown = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

/** API calls accept only `valid`; /api/auth/refresh answers with `onRefresh`. */
const mockServer = (valid: string, onRefresh: () => unknown) => {
    const calls: string[] = [];
    global.fetch = jest.fn(async (url: string, init: Init) => {
        if (url.endsWith('/api/auth/refresh')) {
            calls.push(`refresh:${JSON.parse(init.body!).refreshToken}`);
            return onRefresh();
        }
        calls.push(init.headers.Authorization);
        return init.headers.Authorization === `Bearer ${valid}` ? json(200) : json(401);
    }) as unknown as typeof fetch;
    return calls;
};

const get = () => authFetch('/api/expenses', { method: 'GET' });

let expired: jest.Mock;
let unsubscribe: () => void;
beforeEach(async () => {
    await AsyncStorage.clear();
    await saveSession({ accessToken: 'old', refreshToken: 'r1' });
    expired = jest.fn();
    unsubscribe = onSessionExpired(expired);
});
afterEach(() => unsubscribe());

describe('authFetch', () => {
    it('does not refresh while the token works', async () => {
        const calls = mockServer('old', () => json(500));
        expect((await get()).status).toBe(200);
        expect(calls).toEqual(['Bearer old']);
    });

    it('renews the token on a 401, retries once and saves it', async () => {
        const calls = mockServer('new', () => json(200, { token: 'new' }));
        expect((await get()).status).toBe(200);
        expect(calls).toEqual(['Bearer old', 'refresh:r1', 'Bearer new']);
        expect(await getSession()).toEqual({ accessToken: 'new', refreshToken: 'r1' });
        expect(expired).not.toHaveBeenCalled();
    });

    it('refreshes once when several requests fail together', async () => {
        const calls = mockServer('new', () => json(200, { token: 'new' }));
        const responses = await Promise.all([get(), get(), get()]);
        expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
        expect(calls.filter((c) => c.startsWith('refresh'))).toHaveLength(1);
    });

    it('ends the session once when the refresh token is rejected', async () => {
        mockServer('new', () => json(401));
        const responses = await Promise.all([get(), get()]);
        expect(responses.map((r) => r.status)).toEqual([401, 401]);
        expect(await getSession()).toBeNull();
        expect(expired).toHaveBeenCalledTimes(1);
    });

    it.each([429, 500, 503])('stays logged in when the refresh answers %i', async (status) => {
        mockServer('new', () => json(status));
        await expect(get()).rejects.toThrow('Network request failed');
        expect(await getSession()).toEqual({ accessToken: 'old', refreshToken: 'r1' });
        expect(expired).not.toHaveBeenCalled();
    });

    it('stays logged in when the refresh has no network, and can try again', async () => {
        let online = false;
        mockServer('new', () => {
            if (!online) throw new TypeError('Network request failed');
            return json(200, { token: 'new' });
        });
        await expect(get()).rejects.toThrow('Network request failed');
        expect(expired).not.toHaveBeenCalled();
        online = true;
        expect((await get()).status).toBe(200);
    });

    it('does not restore a session the user logged out of during the refresh', async () => {
        const calls = mockServer('new', async () => {
            await clearSession();
            return json(200, { token: 'new' });
        });
        expect((await get()).status).toBe(401);
        expect(await getSession()).toBeNull();
        expect(calls).not.toContain('Bearer new');
    });

    it('never resends a request under another account', async () => {
        const calls: string[] = [];
        global.fetch = jest.fn(async (_url: string, init: Init) => {
            calls.push(init.headers.Authorization);
            await saveSession({ accessToken: 'other', refreshToken: 'r2' });
            return json(401);
        }) as unknown as typeof fetch;
        expect((await get()).status).toBe(401);
        expect(calls).toEqual(['Bearer old']);
        expect(await getSession()).toEqual({ accessToken: 'other', refreshToken: 'r2' });
    });

    it('ends a session from before refresh tokens on a 401', async () => {
        await saveSession({ accessToken: 'old', refreshToken: null });
        const calls = mockServer('new', () => json(200, { token: 'new' }));
        expect((await get()).status).toBe(401);
        expect(calls).toEqual(['Bearer old']);
        expect(expired).toHaveBeenCalledTimes(1);
    });

    it('sends nothing when logged out', async () => {
        await clearSession();
        const calls = mockServer('old', () => json(200));
        await expect(get()).rejects.toThrow('Unauthorized');
        expect(calls).toEqual([]);
    });
});

describe('getSession', () => {
    it('moves the token of an older app version out of AsyncStorage, also for parallel reads', async () => {
        await clearSession();
        await AsyncStorage.setItem('auth_token', 'legacy');
        const expected = { accessToken: 'legacy', refreshToken: null };
        expect(await Promise.all([getSession(), getSession(), getSession()])).toEqual([expected, expected, expected]);
        expect(await AsyncStorage.getItem('auth_token')).toBeNull();
        expect(await getSession()).toEqual(expected);
    });
});
