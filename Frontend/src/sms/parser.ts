import { SENDER_CODES, SenderFamily, SmsPattern, smsPatterns } from './patterns';
import type { Bank, Direction, Instrument, ParsedTransaction, PaymentMethod, ReviewReason, SmsMessage } from './types';

export { smsPatterns } from './patterns';

/** Messages that mention money but are not a completed transaction. */
const NOT_A_TRANSACTION =
    /\bOTP\b|one[- ]time password|\b(?:will|to) be debited\b|\bamt due\b|\bamount due\b|\bpayable by\b|statement is generated|\bcashback\b|\bT&C\b/i;

const CURRENCY_AMOUNT = /(?:Rs\.?|INR|₹)\s*([\d,]+(?:\.\d+)?)/i;
const VERB_AMOUNT = /\b(?:debited|credited|spent|received payment of)\s+(?:by|for|with|of)?\s*(?:Rs\.?|INR|₹)?\s*([\d,]+(?:\.\d+)?)/i;
const LAST_DIGITS = /(?:A\/C|Acct|a\/c no\.?|Card|ending)\s*(?:No\.?\s*)?[X*]*(\d{3,4})\b/i;

const MONTHS: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const senderFamily = (sender: string): SenderFamily | null => {
    // "VM-SBIUPI", "AD-SBICRD-S" → "SBIUPI", "SBICRD"
    const code = sender.toUpperCase().replace(/^[A-Z]{2}-/, '').replace(/-[A-Z]$/, '');
    for (const family of Object.keys(SENDER_CODES) as SenderFamily[]) {
        if (SENDER_CODES[family].includes(code)) return family;
    }
    return null;
};

const parseAmount = (body: string): number | null => {
    const match = body.match(VERB_AMOUNT) ?? body.match(CURRENCY_AMOUNT);
    if (!match) return null;
    const value = Number(match[1].replace(/,/g, '').replace(/\.$/, ''));
    return Number.isFinite(value) && value > 0 ? value : null;
};

const pad = (n: number) => String(n).padStart(2, '0');

const toIsoDate = (day: number, month: number, year: number): string | null => {
    const fullYear = year < 100 ? 2000 + year : year;
    const d = new Date(fullYear, month - 1, day);
    if (d.getFullYear() !== fullYear || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return `${fullYear}-${pad(month)}-${pad(day)}`;
};

const localDate = (timestamp: number): string => {
    const d = new Date(timestamp);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Dates as Indian banks write them: 03Dec25, 02-Dec-25, 02/12/25, 01-12-2025. Day comes first. */
const parseBodyDate = (body: string): string | null => {
    const named = body.match(/\b(\d{1,2})-?([A-Za-z]{3})-?(\d{2,4})\b/);
    if (named && MONTHS[named[2].toLowerCase()]) {
        const iso = toIsoDate(Number(named[1]), MONTHS[named[2].toLowerCase()], Number(named[3]));
        if (iso) return iso;
    }
    const numeric = body.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})\b/);
    if (numeric) {
        return toIsoDate(Number(numeric[1]), Number(numeric[2]), Number(numeric[3]));
    }
    return null;
};

const paymentMethodFrom = (body: string, instrument: Instrument): PaymentMethod => {
    if (instrument === 'credit_card') return 'CARD';
    if (/\bUPI\b/i.test(body)) return 'UPI';
    if (/\bNEFT\b/i.test(body)) return 'NEFT';
    if (/\bIMPS\b/i.test(body)) return 'IMPS';
    if (/net ?banking/i.test(body)) return 'NETBANKING';
    return null;
};

const directionFromVerb = (body: string): Direction | null => {
    const verb = body.match(/\b(debited|credited|spent)\b/i)?.[1].toLowerCase();
    if (verb === 'credited') return 'credit';
    if (verb === 'debited' || verb === 'spent') return 'debit';
    return null;
};

const bankFor = (pattern: SmsPattern, family: SenderFamily): Bank =>
    pattern.bank !== 'any' ? pattern.bank : family === 'ICICI' ? 'ICICI' : 'SBI';

const instrumentFor = (pattern: SmsPattern, family: SenderFamily, body: string): Instrument => {
    if (pattern.instrument !== 'from_sender') return pattern.instrument;
    if (family === 'SBI_CARD' || /credit card/i.test(body)) return 'credit_card';
    return 'account';
};

/**
 * Parse a bank/card SMS. Returns null for anything that is not a completed
 * transaction from a supported sender (OTPs, offers, reminders, chats, other banks).
 * Never guesses: a field it can't read confidently is null and the result goes to review.
 */
export const parseTransactionSms = (msg: SmsMessage): ParsedTransaction | null => {
    const family = senderFamily(msg.sender);
    if (!family) return null;

    const body = msg.body.replace(/\s+/g, ' ').trim();
    if (NOT_A_TRANSACTION.test(body)) return null;

    const pattern = smsPatterns.find((p) => p.senders.includes(family) && p.match.test(body));
    if (!pattern) return null;

    const instrument = instrumentFor(pattern, family, body);
    const amount = parseAmount(body);
    const direction = pattern.direction === 'from_verb' ? directionFromVerb(body) : pattern.direction;
    const bodyDate = parseBodyDate(body);
    const counterparty = pattern.counterparty?.exec(body)?.[1]?.trim() || null;

    const reviewReasons: ReviewReason[] = [];
    if (!pattern.verified) reviewReasons.push('unverified_format');
    if (amount === null) reviewReasons.push('missing_amount');
    if (direction === null) reviewReasons.push('missing_direction');
    if (pattern.isCardBillPayment) reviewReasons.push('card_bill_payment');
    if (counterparty?.toUpperCase() === 'SELF' || /\bto self\b/i.test(body)) reviewReasons.push('self_transfer');
    if (/\breversal\b|\breversed\b|\brefund/i.test(body)) reviewReasons.push('reversal');

    return {
        bank: bankFor(pattern, family),
        instrument,
        amount,
        direction,
        date: bodyDate ?? localDate(msg.timestamp),
        dateFromBody: bodyDate !== null,
        counterparty,
        accountLast4: body.match(LAST_DIGITS)?.[1] ?? null,
        paymentMethod: paymentMethodFrom(body, instrument),
        patternId: pattern.id,
        reviewReasons,
    };
};

export const isTransactional = (msg: SmsMessage): boolean => parseTransactionSms(msg) !== null;
