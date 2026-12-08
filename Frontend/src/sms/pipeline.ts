import { captureStore } from './captureStore';
import { extractWithModel, type ModelOutput } from './model/smsModel';
import { isDltSender, isRejectedBody, mergeModelOutput, parseTransactionSms, senderFamily } from './parser';
import { smsRef } from './smsRef';
import { decide, toExpenseDraft, type ExtractionInfo } from './toExpense';
import type { ParsedTransaction, SmsMessage } from './types';

export type CaptureOutcome = 'ignored' | 'duplicate' | 'auto' | 'review';

/** An unknown DLT sender is let in only when the model is at least this sure the SMS is financial. */
const UNKNOWN_SENDER_MIN_FINANCIAL_PROB = 0.9;

type Extraction = ExtractionInfo & { parsed: ParsedTransaction };

/**
 * Rules first; the on-device model only when the rules can't auto-save on their own.
 * Null = not a transaction (or nothing can be read without the model): drop it.
 */
const extract = async (msg: SmsMessage): Promise<Extraction | null> => {
    const family = senderFamily(msg.sender);
    // Gate 1: a known bank, or at least a DLT-registered business header (not a person).
    if (!family && !isDltSender(msg.sender)) return null;
    // Gate 2: OTP / offer / reminder rejections run before any model call.
    if (isRejectedBody(msg.body)) return null;

    const rules = family ? parseTransactionSms(msg) : null;
    if (rules && decide(rules) === 'auto') return { parsed: rules, extractor: 'rules', model: null };

    const model: ModelOutput | null = await extractWithModel(msg);
    if (!model) {
        // Model unavailable (Expo Go, no binding, load/run error): the rules-only behaviour.
        return rules ? { parsed: rules, extractor: 'rules', model: null } : null;
    }
    if (!rules) {
        // Gate 3: with no rule match the model decides whether this is a transaction at all.
        if (!model.isFinancial) return null;
        if (!family && model.financialProb < UNKNOWN_SENDER_MIN_FINANCIAL_PROB) return null;
    }
    return {
        parsed: mergeModelOutput(rules, model, msg, family),
        extractor: rules ? 'merged' : 'model',
        model,
    };
};

/**
 * Reads one SMS and stores it locally: ready to sync ('auto') or waiting for the user
 * ('review'). Non-transactions are dropped without being stored. No network here.
 */
export const processSms = async (msg: SmsMessage): Promise<CaptureOutcome> => {
    const extraction = await extract(msg);
    if (!extraction) return 'ignored';

    const { parsed, model } = extraction;
    const ref = smsRef(msg);
    const outcome = decide(parsed, model);
    const draft = toExpenseDraft(parsed, msg, ref, extraction);
    const added = await captureStore.addIfNew({
        ref,
        status: outcome === 'auto' ? 'pending_sync' : 'needs_review',
        draft,
        originalDraft: {
            ...draft,
            metadata: draft.metadata ? { ...draft.metadata } : draft.metadata,
            aiRawJson: draft.aiRawJson ? { ...draft.aiRawJson } : draft.aiRawJson,
        },
        parsed,
        modelOutput: model,
        capturedAt: Date.now(),
    });
    return added ? outcome : 'duplicate';
};
