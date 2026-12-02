import AsyncStorage from '@react-native-async-storage/async-storage';
import { LAST_SCAN_KEY } from './catchUp';
import { processSms } from './pipeline';
import { syncPending } from './sync';

export type SmsReceivedData = { sender: string; body: string; timestamp: number };

/**
 * Headless JS task 'SmsReceivedTask', started by the native SMS receiver even when the
 * app is closed. Stores the SMS locally, then tries to sync. Never throws: a failure
 * here would only kill the task, and the inbox catch-up picks the message up later.
 */
export async function smsReceivedTask(data: SmsReceivedData): Promise<void> {
    try {
        // No scan point = SMS setup not done, or logged out: capture nothing.
        if ((await AsyncStorage.getItem(LAST_SCAN_KEY)) === null) return;
        const outcome = await processSms({
            sender: String(data.sender ?? ''),
            body: String(data.body ?? ''),
            // Bundles from native can carry the long as a string or double.
            timestamp: Number(data.timestamp),
        });
        if (outcome === 'ignored') return;
        await syncPending();
    } catch {
        // Nothing to report from the background; never log the SMS text.
    }
}
