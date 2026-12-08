import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasReadSmsPermission, readInbox, type InboxMessage } from '../../modules/sms-listener';
import { clearCaptureStore } from './captureStore';
import { clearFeedbackQueue } from './feedback';
import { processSms } from './pipeline';

/** Receipt time (ms) of the newest inbox SMS already scanned. Missing = setup not done. */
export const LAST_SCAN_KEY = 'sms_last_scan_ms';
/** Set once the user finished (or skipped) the SMS setup screen. */
export const SETUP_DONE_KEY = 'sms_setup_done';

const DAY_MS = 86_400_000;

// Scans run one at a time, so a catch-up on app focus can't race the history import.
let scanQueue: Promise<unknown> = Promise.resolve();
const oneAtATime = <T>(work: () => Promise<T>): Promise<T> => {
    const run = scanQueue.then(work, work);
    scanQueue = run.catch(() => undefined);
    return run;
};

/**
 * Reads the inbox after `sinceMs`, stores the bank SMS among them and moves the cursor
 * to the newest receipt time seen (or `scanStart` when there were none). Moving to the
 * last message seen rather than "now" means an SMS that arrives mid-scan isn't skipped.
 * A failed read leaves the cursor where it was.
 */
const scanSince = async (sinceMs: number, scanStart: number): Promise<{ processed: number }> => {
    let messages: InboxMessage[];
    try {
        messages = await readInbox(sinceMs);
    } catch {
        return { processed: 0 };
    }

    let processed = 0;
    let cursor = messages.length === 0 ? scanStart : sinceMs;
    for (const msg of messages) {
        try {
            await processSms({ sender: msg.sender, body: msg.body, timestamp: msg.timestamp });
            processed++;
        } catch {
            break; // storage failed: keep the cursor before this message so it is retried
        }
        cursor = Math.max(cursor, msg.receivedAt);
    }
    await AsyncStorage.setItem(LAST_SCAN_KEY, String(cursor));
    return { processed };
};

/** Picks up SMS that arrived while the app wasn't listening. Runs on launch and on focus. */
export const runCatchUp = (): Promise<{ processed: number }> =>
    oneAtATime(async () => {
        const last = await AsyncStorage.getItem(LAST_SCAN_KEY);
        if (last === null || !(await hasReadSmsPermission())) return { processed: 0 };
        return scanSince(Number(last), Date.now());
    });

/** One-time import of the last `days` days, offered on the setup screen. */
export const importHistory = (days: number): Promise<{ processed: number }> =>
    oneAtATime(async () => {
        const now = Date.now();
        return scanSince(now - days * DAY_MS, now);
    });

/** Logout: drop this user's captured SMS, unsent feedback and scan state, so the next account starts clean. */
export const resetSmsCapture = async (): Promise<void> => {
    await clearCaptureStore();
    await clearFeedbackQueue();
    await AsyncStorage.multiRemove([LAST_SCAN_KEY, SETUP_DONE_KEY]);
};
