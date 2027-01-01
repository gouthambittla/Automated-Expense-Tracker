import AsyncStorage from '@react-native-async-storage/async-storage';
import { captureStore, type CapturedItem } from '../../sms/captureStore';
import { endAccountSession, restoreAccount, startAccountSession } from '../accountSession';
import { expireSession, getSession } from '../session';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../sms/sync', () => ({ syncPending: jest.fn(async () => undefined) }));
jest.mock('../../../modules/sms-listener', () => ({ hasReadSmsPermission: jest.fn(), readInbox: jest.fn() }));

const { syncPending } = jest.requireMock('../../sms/sync');
const alice = { id: 1, email: 'alice@example.com' };
const bob = { id: 2, email: 'bob@example.com' };
const tokens = { token: 'a1', refreshToken: 'r1' };
const pending = { ref: 'x', status: 'pending_sync', draft: {}, originalDraft: {}, modelOutput: null, parsed: {}, capturedAt: 0 } as unknown as CapturedItem;
const refs = async () => (await captureStore.getAll()).map((i) => i.ref);

beforeEach(async () => {
    await endAccountSession();
    await AsyncStorage.clear();
    global.fetch = jest.fn(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
    syncPending.mockClear();
    await startAccountSession(tokens, alice);
    await captureStore.addIfNew(pending);
});

it('restores the saved account', async () => {
    expect(await restoreAccount()).toEqual({ user: alice, token: 'a1' });
});

it('keeps unsynced items when the same account logs in after expiry, and syncs them', async () => {
    await expireSession();
    expect(await restoreAccount()).toBeNull();
    expect(await refs()).toEqual(['x']);

    syncPending.mockClear();
    await startAccountSession({ token: 'a2', refreshToken: 'r2' }, alice);
    expect(await refs()).toEqual(['x']);
    expect(syncPending).toHaveBeenCalledTimes(1);
});

it("drops unsynced items when another account logs in after expiry", async () => {
    await expireSession();
    await startAccountSession({ token: 'b1', refreshToken: 'r3' }, bob);
    expect(await refs()).toEqual([]);
});

it('logout clears everything and revokes the refresh token', async () => {
    await endAccountSession();
    expect(await getSession()).toBeNull();
    expect(await restoreAccount()).toBeNull();
    expect(await refs()).toEqual([]);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toMatch(/\/api\/auth\/logout$/);
    expect(JSON.parse(init.body)).toEqual({ refreshToken: 'r1' });
});

it('logout works offline', async () => {
    global.fetch = jest.fn(async () => {
        throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    await expect(endAccountSession()).resolves.toBeUndefined();
    expect(await getSession()).toBeNull();
});
