import { captureStore, type CapturedItem } from './captureStore';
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
};

export const reviewReasonText = (reason: ReviewReason): string => REASON_TEXT[reason] ?? 'Needs a quick check.';

/** Captured SMS waiting for the user, newest first. */
export const listNeedsReview = async (): Promise<CapturedItem[]> =>
    (await captureStore.getAll())
        .filter((i) => i.status === 'needs_review')
        .sort((a, b) => b.capturedAt - a.capturedAt);

/** Applies the user's edits, marks the item verified and syncs it. */
export const saveReviewedItem = async (ref: string, edits: ExpenseEdits) => {
    const item = (await captureStore.getAll()).find((i) => i.ref === ref);
    if (!item) return;
    await captureStore.update(ref, {
        status: 'pending_sync',
        draft: {
            ...item.draft,
            amount: edits.amount,
            title: edits.title,
            entryType: edits.entryType,
            category: edits.category,
            paidTo: edits.entryType === 'paid_to_person' ? edits.title : null,
            paymentDate: edits.paymentDate,
            isUserVerified: true,
        },
    });
    return syncPending();
};

/** Hides the item for good (not a real transaction, or already recorded). */
export const dismissItem = (ref: string) => captureStore.update(ref, { status: 'dismissed' });
