import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasReadSmsPermission, readInbox } from '../../../modules/sms-listener';
import { smsFixtures } from '../__fixtures__/sms-fixtures';
import { captureStore } from '../captureStore';
import { importHistory, LAST_SCAN_KEY, resetSmsCapture, runCatchUp, SETUP_DONE_KEY } from '../catchUp';
import { feedbackQueue } from '../feedback';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../../modules/sms-listener', () => ({ readInbox: jest.fn(), hasReadSmsPermission: jest.fn() }));

const readInboxMock = readInbox as jest.MockedFunction<typeof readInbox>;
const permissionMock = hasReadSmsPermission as jest.MockedFunction<typeof hasReadSmsPermission>;

const body = (name: string) => smsFixtures.find((f) => f.name === name)!.msg;
const inboxAt = (name: string, receivedAt: number) => ({ ...body(name), timestamp: receivedAt - 5, receivedAt });

beforeEach(async () => {
    await AsyncStorage.clear();
    readInboxMock.mockReset();
    permissionMock.mockReset().mockResolvedValue(true);
});

describe('runCatchUp', () => {
    it('does nothing before setup has chosen the first scan point', async () => {
        expect(await runCatchUp()).toEqual({ processed: 0 });
        expect(readInboxMock).not.toHaveBeenCalled();
    });

    it('does nothing without SMS permission', async () => {
        await AsyncStorage.setItem(LAST_SCAN_KEY, '1000');
        permissionMock.mockResolvedValue(false);
        expect(await runCatchUp()).toEqual({ processed: 0 });
        expect(readInboxMock).not.toHaveBeenCalled();
    });

    it('processes everything since the last scan and moves the cursor to the newest receipt time', async () => {
        await AsyncStorage.setItem(LAST_SCAN_KEY, '1000');
        readInboxMock.mockResolvedValue([inboxAt('SBI UPI debit', 2000), inboxAt('ICICI UPI debit', 3000)]);

        expect(await runCatchUp()).toEqual({ processed: 2 });
        expect(readInboxMock).toHaveBeenCalledWith(1000);
        expect(await captureStore.getAll()).toHaveLength(2);
        expect(await AsyncStorage.getItem(LAST_SCAN_KEY)).toBe('3000');
    });

    it('keeps the cursor when the inbox read fails', async () => {
        await AsyncStorage.setItem(LAST_SCAN_KEY, '1000');
        readInboxMock.mockRejectedValue(new Error('READ_SMS revoked'));
        expect(await runCatchUp()).toEqual({ processed: 0 });
        expect(await AsyncStorage.getItem(LAST_SCAN_KEY)).toBe('1000');
    });
});

describe('importHistory', () => {
    it('reads from N days ago and sets the cursor', async () => {
        const now = 1_765_000_000_000;
        jest.spyOn(Date, 'now').mockReturnValue(now);
        readInboxMock.mockResolvedValue([inboxAt('SBI UPI debit', now - 1000)]);

        expect(await importHistory(90)).toEqual({ processed: 1 });
        expect(readInboxMock).toHaveBeenCalledWith(now - 90 * 86_400_000);
        expect(await AsyncStorage.getItem(LAST_SCAN_KEY)).toBe(String(now - 1000));
        jest.restoreAllMocks();
    });

    it('sets the cursor to the scan start when the inbox is empty', async () => {
        const now = 1_765_000_000_000;
        jest.spyOn(Date, 'now').mockReturnValue(now);
        readInboxMock.mockResolvedValue([]);

        await importHistory(90);
        expect(await AsyncStorage.getItem(LAST_SCAN_KEY)).toBe(String(now));
        jest.restoreAllMocks();
    });
});

describe('resetSmsCapture (logout)', () => {
    it('empties the capture store and forgets the scan point and setup', async () => {
        await AsyncStorage.setItem(LAST_SCAN_KEY, '1000');
        await AsyncStorage.setItem(SETUP_DONE_KEY, '1');
        readInboxMock.mockResolvedValue([inboxAt('SBI UPI debit', 2000)]);
        await runCatchUp();
        expect(await captureStore.getAll()).toHaveLength(1);

        await resetSmsCapture();

        expect(await captureStore.getAll()).toEqual([]);
        expect(await AsyncStorage.getItem(LAST_SCAN_KEY)).toBeNull();
        expect(await AsyncStorage.getItem(SETUP_DONE_KEY)).toBeNull();
    });

    it('also empties the feedback queue', async () => {
        await feedbackQueue.enqueue({
            sourceRef: 'a', sender: null, sourceText: 'x', parserOutput: null, modelOutput: null,
            finalValues: null, outcome: 'dismissed', parserVersion: null, modelVersion: null,
        });
        expect(await feedbackQueue.getAll()).toHaveLength(1);

        await resetSmsCapture();

        expect(await feedbackQueue.getAll()).toEqual([]);
    });
});
