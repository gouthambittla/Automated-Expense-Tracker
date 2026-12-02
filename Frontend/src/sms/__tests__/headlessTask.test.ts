import AsyncStorage from '@react-native-async-storage/async-storage';
import { LAST_SCAN_KEY } from '../catchUp';
import { smsReceivedTask } from '../headlessTask';
import { processSms } from '../pipeline';
import { syncPending } from '../sync';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../../modules/sms-listener', () => ({ readInbox: jest.fn(), hasReadSmsPermission: jest.fn() }));
jest.mock('../pipeline', () => ({ processSms: jest.fn() }));
jest.mock('../sync', () => ({ syncPending: jest.fn() }));

const processMock = processSms as jest.MockedFunction<typeof processSms>;
const syncMock = syncPending as jest.MockedFunction<typeof syncPending>;

const data = { sender: 'VM-SBIUPI', body: 'debited by 250.0 trf to SWIGGY', timestamp: 1_764_743_400_000 };

beforeEach(async () => {
    processMock.mockReset();
    syncMock.mockReset();
    await AsyncStorage.clear();
    await AsyncStorage.setItem(LAST_SCAN_KEY, '1000'); // setup done, logged in
});

describe('smsReceivedTask', () => {
    it('processes the message, then syncs', async () => {
        const order: string[] = [];
        processMock.mockImplementation(async () => {
            order.push('process');
            return 'auto';
        });
        syncMock.mockImplementation(async () => {
            order.push('sync');
            return { synced: 1, failed: 0, authFailed: false };
        });

        await smsReceivedTask(data);

        expect(processMock).toHaveBeenCalledWith({ sender: data.sender, body: data.body, timestamp: data.timestamp });
        expect(order).toEqual(['process', 'sync']);
    });

    it('accepts a timestamp passed as a string from the native bundle', async () => {
        processMock.mockResolvedValue('ignored');
        await smsReceivedTask({ ...data, timestamp: String(data.timestamp) as unknown as number });
        expect(processMock).toHaveBeenCalledWith(expect.objectContaining({ timestamp: data.timestamp }));
    });

    it('does not sync an ignored message', async () => {
        processMock.mockResolvedValue('ignored');
        await smsReceivedTask(data);
        expect(syncMock).not.toHaveBeenCalled();
    });

    it('captures nothing before setup or after logout', async () => {
        await AsyncStorage.removeItem(LAST_SCAN_KEY);
        await smsReceivedTask(data);
        expect(processMock).not.toHaveBeenCalled();
        expect(syncMock).not.toHaveBeenCalled();
    });

    it('never throws when processing fails', async () => {
        processMock.mockRejectedValue(new Error('storage full'));
        await expect(smsReceivedTask(data)).resolves.toBeUndefined();
    });

    it('never throws when sync fails', async () => {
        processMock.mockResolvedValue('auto');
        syncMock.mockRejectedValue(new Error('offline'));
        await expect(smsReceivedTask(data)).resolves.toBeUndefined();
    });
});
