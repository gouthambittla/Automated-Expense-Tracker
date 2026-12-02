import { captureStore } from './captureStore';
import { parseTransactionSms } from './parser';
import { smsRef } from './smsRef';
import { decide, toExpenseDraft } from './toExpense';
import type { SmsMessage } from './types';

export type CaptureOutcome = 'ignored' | 'duplicate' | 'auto' | 'review';

/**
 * Parses one SMS and stores it locally: ready to sync ('auto') or waiting for the
 * user ('review'). Non-transactions are dropped without being stored. No network here.
 */
export const processSms = async (msg: SmsMessage): Promise<CaptureOutcome> => {
    const parsed = parseTransactionSms(msg);
    if (!parsed) return 'ignored';

    const ref = smsRef(msg);
    const outcome = decide(parsed);
    const added = await captureStore.addIfNew({
        ref,
        status: outcome === 'auto' ? 'pending_sync' : 'needs_review',
        draft: toExpenseDraft(parsed, msg, ref),
        parsed,
        capturedAt: Date.now(),
    });
    return added ? outcome : 'duplicate';
};
