import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';
import type { SmsMessage } from '../../src/sms/types';

type NativeInboxRow = { address: string; body: string; date: number; receivedAt: number };

/** An inbox SMS plus the time this phone stored it (the cursor for the next scan). */
export type InboxMessage = SmsMessage & { receivedAt: number };

type SmsListenerNative = {
    readInbox(sinceMs: number): Promise<NativeInboxRow[]>;
};

const native = Platform.OS === 'android' ? requireOptionalNativeModule<SmsListenerNative>('SmsListener') : null;

/** True when the native module is in this build (Android dev/release build, not Expo Go). */
export const isSmsListenerAvailable = (): boolean => native !== null;

/**
 * Inbox messages stored on this phone after `sinceMs` (receipt time), oldest first. `timestamp` is the time the
 * bank's SMS centre sent the message, the same value the live receiver reports, so both
 * paths produce the same smsRef for one SMS. Needs READ_SMS. Returns [] off Android.
 */
export const readInbox = async (sinceMs: number): Promise<InboxMessage[]> => {
    if (!native) return [];
    const rows = await native.readInbox(sinceMs);
    return rows.map((r) => ({
        sender: String(r.address ?? ''),
        body: String(r.body ?? ''),
        timestamp: Number(r.date),
        receivedAt: Number(r.receivedAt),
    }));
};

/** True when this app may read the SMS inbox (Android, READ_SMS granted). */
export const hasReadSmsPermission = async (): Promise<boolean> => {
    if (!native) return false;
    return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS);
};
