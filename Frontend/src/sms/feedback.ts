import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SmsFeedbackFinalValues, SmsFeedbackOutcome, SmsFeedbackPayload } from '../services/expenseAPI';
import { payeeOf } from '../utils/expenseForm';
import type { CapturedItem } from './captureStore';
import { PARSER_VERSION } from './patterns';
import type { SmsExpenseDraft } from './toExpense';

/**
 * Feedback queue: how the user resolved each captured SMS, waiting to be sent to
 * POST /api/sms/feedback (see sync.ts). Records match the request body exactly.
 * They hold raw SMS text: never log them.
 */
export const FEEDBACK_QUEUE_KEY = 'sms_feedback_queue_v1';

let queue: Promise<unknown> = Promise.resolve();

const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
};

const load = async (): Promise<SmsFeedbackPayload[]> => {
    const raw = await AsyncStorage.getItem(FEEDBACK_QUEUE_KEY);
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const save = (records: SmsFeedbackPayload[]) => AsyncStorage.setItem(FEEDBACK_QUEUE_KEY, JSON.stringify(records));

const sameRecord = (a: SmsFeedbackPayload, b: { sourceRef: string; outcome: SmsFeedbackOutcome }) =>
    a.sourceRef === b.sourceRef && a.outcome === b.outcome;

export const feedbackQueue = {
    getAll: (): Promise<SmsFeedbackPayload[]> => serialized(load),

    /** Adds the record unless one for the same (sourceRef, outcome) is queued; the server dedupes on the same key. */
    enqueue: (record: SmsFeedbackPayload): Promise<void> =>
        serialized(async () => {
            const records = await load();
            if (records.some((r) => sameRecord(r, record))) return;
            await save([...records, record]);
        }),

    remove: (key: { sourceRef: string; outcome: SmsFeedbackOutcome }): Promise<void> =>
        serialized(async () => {
            const records = await load();
            await save(records.filter((r) => !sameRecord(r, key)));
        }),
};

/** Removes every queued record. Called on logout. */
export const clearFeedbackQueue = (): Promise<void> => serialized(() => AsyncStorage.removeItem(FEEDBACK_QUEUE_KEY));

/** The fields that make up FinalValues, with amount allowed to be null (a draft can lack it). */
const comparable = (draft: SmsExpenseDraft) => ({
    amount: draft.amount ?? null,
    direction: draft.entryType === 'income' ? 'credit' : 'debit',
    counterparty: payeeOf(draft),
    date: draft.paymentDate,
    entryType: draft.entryType,
    category: draft.category ?? null,
});

/** A draft in the FinalValues shape. Null when it has no amount (never the case after review). */
export const toFinalValues = (draft: SmsExpenseDraft): SmsFeedbackFinalValues | null => {
    const values = comparable(draft);
    if (values.amount === null) return null;
    return { ...values, amount: values.amount, direction: values.direction as SmsFeedbackFinalValues['direction'] };
};

/** 'edited_in_review' when any FinalValues field differs from the capture-time draft. */
export const reviewOutcome = (item: CapturedItem, finalDraft: SmsExpenseDraft): SmsFeedbackOutcome => {
    const before = comparable(item.originalDraft ?? item.draft);
    const after = comparable(finalDraft);
    const changed = (Object.keys(after) as (keyof typeof after)[]).some((k) => before[k] !== after[k]);
    return changed ? 'edited_in_review' : 'confirmed_unchanged';
};

const asObject = (value: unknown): Record<string, unknown> | null =>
    value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/**
 * The feedback record for a resolved item, or null when it can't satisfy the contract
 * (no SMS text, or a non-dismissed outcome without an amount).
 */
export const buildFeedback = (
    item: CapturedItem,
    outcome: SmsFeedbackOutcome,
    finalDraft: SmsExpenseDraft | null,
): SmsFeedbackPayload | null => {
    const sourceText = item.originalDraft?.sourceText ?? item.draft.sourceText;
    if (!sourceText) return null;

    const finalValues = outcome === 'dismissed' || !finalDraft ? null : toFinalValues(finalDraft);
    if (outcome !== 'dismissed' && !finalValues) return null;

    const metadata = asObject(item.originalDraft?.metadata ?? item.draft.metadata) ?? {};
    return {
        sourceRef: item.ref,
        sender: stringOrNull(metadata.sender),
        sourceText,
        parserOutput: asObject(item.parsed),
        modelOutput: asObject(item.modelOutput),
        finalValues,
        outcome,
        // The version that parsed this SMS; items from before versions were recorded get the current one.
        parserVersion: stringOrNull(metadata.parserVersion) ?? PARSER_VERSION,
        modelVersion: stringOrNull(metadata.modelVersion),
    };
};

/** Builds and queues the record. Never throws: feedback must not block the user's save or dismiss. */
export const enqueueFeedback = async (
    item: CapturedItem,
    outcome: SmsFeedbackOutcome,
    finalDraft: SmsExpenseDraft | null,
): Promise<void> => {
    try {
        const record = buildFeedback(item, outcome, finalDraft);
        if (record) await feedbackQueue.enqueue(record);
    } catch {
        // Losing one training example is fine; the expense itself is already stored.
    }
};
