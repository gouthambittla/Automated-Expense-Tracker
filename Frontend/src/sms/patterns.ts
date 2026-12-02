import type { Bank, Direction, Instrument } from './types';

/**
 * One known SMS format. `verified` stays false until a real (masked) SMS from the
 * user's phone is added to the fixtures and matches it; unverified matches always
 * go to review instead of being saved automatically.
 */
export type SmsPattern = {
    id: string;
    bank: Bank | 'any';
    /** Which sender family this pattern applies to. */
    senders: SenderFamily[];
    instrument: Instrument | 'from_sender';
    /** Identifies the format. Checked after the rejection rules. */
    match: RegExp;
    /** Fixed direction, or 'from_verb' to read it from debited/spent vs credited. */
    direction: Direction | 'from_verb';
    /** First capture group = payee or payer. */
    counterparty?: RegExp;
    isCardBillPayment?: boolean;
    verified: boolean;
};

export type SenderFamily = 'SBI_ACCOUNT' | 'SBI_CARD' | 'ICICI';

/** DLT header codes (the part after "XX-"), per sender family. */
export const SENDER_CODES: Record<SenderFamily, string[]> = {
    SBI_ACCOUNT: ['SBIUPI', 'SBIINB', 'SBIPSG', 'SBIBNK', 'CBSSBI', 'ATMSBI'],
    SBI_CARD: ['SBICRD', 'SBICARD'],
    ICICI: ['ICICIB', 'ICICIT', 'ICICIO'],
};

export const smsPatterns: SmsPattern[] = [
    {
        id: 'sbi_upi_debit',
        bank: 'SBI',
        senders: ['SBI_ACCOUNT'],
        instrument: 'account',
        match: /debited by\s+[\d,.]+.*\btrf to\b/i,
        direction: 'debit',
        counterparty: /\btrf to\s+(.+?)\s+Ref\s?no\b/i,
        verified: false,
    },
    {
        id: 'sbi_account_credit',
        bank: 'SBI',
        senders: ['SBI_ACCOUNT'],
        instrument: 'account',
        match: /credited by\s+(?:Rs\.?|INR|₹)?\s*[\d,.]+.*\btransfer from\b/i,
        direction: 'credit',
        counterparty: /\btransfer from\s+(.+?)\s+Ref\b/i,
        verified: false,
    },
    {
        id: 'icici_account_debit',
        bank: 'ICICI',
        senders: ['ICICI'],
        instrument: 'account',
        match: /\bAcct\s+X*\d{3,4}\s+debited for\b/i,
        direction: 'debit',
        counterparty: /;\s*(.+?)\s+credited\b/i,
        verified: false,
    },
    {
        id: 'icici_account_credit',
        bank: 'ICICI',
        senders: ['ICICI'],
        instrument: 'account',
        match: /\bAcct\s+X*\d{3,4}\s+is credited with\b/i,
        direction: 'credit',
        counterparty: /\bfrom\s+([A-Z0-9][A-Z0-9 .&'-]*?)\.\s/i,
        verified: false,
    },
    {
        id: 'icici_card_spend',
        bank: 'ICICI',
        senders: ['ICICI'],
        instrument: 'credit_card',
        match: /\bspent using ICICI Bank Card\b/i,
        direction: 'debit',
        counterparty: /\bon \d{1,2}-[A-Za-z]{3}-\d{2,4} on\s+(.+?)\.\s*Avl\b/i,
        verified: false,
    },
    {
        id: 'sbi_card_spend',
        bank: 'SBI',
        senders: ['SBI_CARD'],
        instrument: 'credit_card',
        match: /\bspent on your SBI Credit Card\b/i,
        direction: 'debit',
        counterparty: /\bat\s+(.+?)\s+on \d{1,2}\/\d{1,2}\/\d{2,4}\b/i,
        verified: false,
    },
    {
        id: 'sbi_card_payment',
        bank: 'SBI',
        senders: ['SBI_CARD'],
        instrument: 'credit_card',
        match: /\breceived payment of\b.*\bSBI Credit Card\b/i,
        direction: 'credit',
        isCardBillPayment: true,
        verified: false,
    },
    {
        // Any other SMS from a supported sender that says money moved. Goes to review,
        // so a new format is never silently dropped.
        id: 'generic_fallback',
        bank: 'any',
        senders: ['SBI_ACCOUNT', 'SBI_CARD', 'ICICI'],
        instrument: 'from_sender',
        match: /\b(debited|credited|spent)\b/i,
        direction: 'from_verb',
        verified: false,
    },
];
