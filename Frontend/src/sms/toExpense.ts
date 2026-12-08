import type { CreateExpensePayload } from '../services/expenseAPI';
import { categoryFor, looksLikePerson } from './categories';
import { CONFIDENCE_THRESHOLD } from './model/decode';
import type { ModelOutput } from './model/smsModel';
import { PARSER_VERSION } from './patterns';
import type { Extractor, ParsedTransaction, ReviewReason, SmsMessage } from './types';

/**
 * Expense payload built from an SMS. `amount` can be null only for items that go to
 * review; anything synced to the backend has an amount (see decide()).
 */
export type SmsExpenseDraft = Omit<CreateExpensePayload, 'amount'> & {
    amount: number | null;
    sourceRef: string;
};

const accountLabel = (parsed: ParsedTransaction) =>
    `${parsed.bank ?? 'account'}${parsed.instrument === 'credit_card' ? ' Card' : ''}${parsed.accountLast4 ? ` XX${parsed.accountLast4}` : ''}`;

/** How the fields were produced. Defaults describe a rules-only capture. */
export type ExtractionInfo = { extractor: Extractor; model: ModelOutput | null };

const RULES_ONLY: ExtractionInfo = { extractor: 'rules', model: null };

export const toExpenseDraft = (
    parsed: ParsedTransaction,
    msg: SmsMessage,
    ref: string,
    extraction: ExtractionInfo = RULES_ONLY,
): SmsExpenseDraft => {
    const { model } = extraction;
    const payee = parsed.counterparty;
    const isCredit = parsed.direction === 'credit';
    const entryType = isCredit ? 'income' : payee && looksLikePerson(payee) ? 'paid_to_person' : 'expense';

    const title = payee
        ? `${isCredit ? 'Received from' : 'Paid to'} ${payee}`
        : `${isCredit ? 'Credit to' : 'Debit from'} ${accountLabel(parsed)}`;

    return {
        entryType,
        sourceType: 'sms',
        amount: parsed.amount,
        currency: 'INR',
        title,
        category: entryType === 'expense' ? categoryFor(payee) : null,
        paidTo: entryType === 'paid_to_person' ? payee : null,
        paymentFor: null,
        paymentMethod: parsed.paymentMethod,
        paymentDate: parsed.date,
        notes: null,
        sourceText: msg.body,
        aiConfidence: model?.confidence ?? null,
        // The model's output, for audit and training. Its rawEntities are slices of sourceText.
        aiRawJson: model ? { ...model } : null,
        metadata: {
            patternId: parsed.patternId,
            bank: parsed.bank,
            instrument: parsed.instrument,
            accountLast4: parsed.accountLast4,
            // Read by the backend when it snapshots later edits/deletes into sms_feedback.
            sender: msg.sender,
            parserVersion: PARSER_VERSION,
            extractor: extraction.extractor,
            modelVersion: model?.modelVersion ?? null,
        },
        isUserVerified: false,
        sourceRef: ref,
    };
};

/**
 * Reasons that send an item to review however confident the model is. 'unverified_format',
 * 'missing_*' and 'low_confidence' are not listed: the model can resolve the first, and the
 * others are checked directly below.
 */
const BLOCKING_REASONS: ReadonlySet<ReviewReason> = new Set<ReviewReason>([
    'card_bill_payment',
    'self_transfer',
    'reversal',
    'amount_mismatch',
    'unknown_sender',
]);

/**
 * Without a model reading (rules only, or the model unavailable): auto-save only a clean
 * parse, i.e. no review reason and both amount and direction known.
 *
 * With a model reading (merged by mergeModelOutput): auto-save only when the model says
 * financial with confidence ≥ 0.85, amount and direction are both known, the sender is a
 * known bank, and there is no blocking reason (card bill, self transfer, reversal,
 * rules/model amount mismatch, unknown sender). Everything else goes to review.
 */
export const decide = (parsed: ParsedTransaction, model: ModelOutput | null = null): 'auto' | 'review' => {
    const complete = parsed.amount !== null && parsed.direction !== null;
    if (!model) return parsed.reviewReasons.length === 0 && complete ? 'auto' : 'review';

    const confident = model.isFinancial && model.confidence >= CONFIDENCE_THRESHOLD;
    const blocked = parsed.reviewReasons.some((r) => BLOCKING_REASONS.has(r));
    return confident && complete && parsed.bank !== null && !blocked ? 'auto' : 'review';
};
