import type { CreateExpensePayload } from '../services/expenseAPI';
import { categoryFor, looksLikePerson } from './categories';
import type { ParsedTransaction, SmsMessage } from './types';

/**
 * Expense payload built from an SMS. `amount` can be null only for items that go to
 * review; anything synced to the backend has an amount (see decide()).
 */
export type SmsExpenseDraft = Omit<CreateExpensePayload, 'amount'> & {
    amount: number | null;
    sourceRef: string;
};

const accountLabel = (parsed: ParsedTransaction) =>
    `${parsed.bank}${parsed.instrument === 'credit_card' ? ' Card' : ''}${parsed.accountLast4 ? ` XX${parsed.accountLast4}` : ''}`;

export const toExpenseDraft = (parsed: ParsedTransaction, msg: SmsMessage, ref: string): SmsExpenseDraft => {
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
        aiConfidence: null,
        metadata: {
            patternId: parsed.patternId,
            bank: parsed.bank,
            instrument: parsed.instrument,
            accountLast4: parsed.accountLast4,
        },
        isUserVerified: false,
        sourceRef: ref,
    };
};

/** Auto-save only a clean parse: no review reason, and amount and direction both known. */
export const decide = (parsed: ParsedTransaction): 'auto' | 'review' =>
    parsed.reviewReasons.length === 0 && parsed.amount !== null && parsed.direction !== null ? 'auto' : 'review';
