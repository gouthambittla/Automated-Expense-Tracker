import { captureStore, type CapturedItem } from './captureStore';
import { enqueueFeedback, reviewOutcome } from './feedback';
import { syncPending } from './sync';
import type { ReviewReason } from './types';
import type { ExpenseEdits } from '../utils/expenseForm';

// The form and its validation are shared with the expense edit sheet.
export type { EntryType as ReviewEntryType, ExpenseForm as ReviewForm, ExpenseEdits as ReviewEdits } from '../utils/expenseForm';
export { validateExpenseForm as validateReviewEdits } from '../utils/expenseForm';

const REASON_TEXT: Record<ReviewReason, string> = {
    unverified_format: "This bank's message format isn't fully recognised yet.",
    missing_amount: "The amount couldn't be read.",
    missing_direction: "It's unclear whether money went out or came in.",
    card_bill_payment: 'Looks like a credit card bill payment, which may already be counted.',
    self_transfer: 'Looks like a transfer between your own accounts.',
    reversal: 'Looks like a refund or reversal of an earlier payment.',
    amount_mismatch: 'Two readings of this message found different amounts. Check the amount.',
    unknown_sender: "This sender isn't one of the banks we know yet.",
    low_confidence: "The details were read automatically but aren't certain.",
};

export const reviewReasonText = (reason: ReviewReason): string => REASON_TEXT[reason] ?? 'Needs a quick check.';

/** Captured SMS waiting for the user, newest first. */
export const listNeedsReview = async (): Promise<CapturedItem[]> =>
    (await captureStore.getAll())
        .filter((i) => i.status === 'needs_review')
        .sort((a, b) => b.capturedAt - a.capturedAt);

const findItem = async (ref: string) => (await captureStore.getAll()).find((i) => i.ref === ref);

/**
 * Applies the user's edits, marks the item verified, queues feedback
 * (confirmed_unchanged or edited_in_review against the capture-time draft) and syncs.
 */
export const saveReviewedItem = async (ref: string, edits: ExpenseEdits) => {
    const item = await findItem(ref);
    if (!item) return;
    const draft = {
        ...item.draft,
        amount: edits.amount,
        title: edits.title,
        entryType: edits.entryType,
        category: edits.category,
        paidTo: edits.entryType === 'paid_to_person' ? edits.title : null,
        paymentDate: edits.paymentDate,
        isUserVerified: true,
    };
    await captureStore.update(ref, { status: 'pending_sync', draft });
    await enqueueFeedback(item, reviewOutcome(item, draft), draft);
    return syncPending();
};

/**
 * Hides the item for good (not a real transaction, or already recorded) and queues a
 * 'dismissed' feedback record. The record is sent on the next sync.
 */
export const dismissItem = async (ref: string) => {
    const item = await findItem(ref);
    await captureStore.update(ref, { status: 'dismissed' });
    if (item) await enqueueFeedback(item, 'dismissed', null);
};
