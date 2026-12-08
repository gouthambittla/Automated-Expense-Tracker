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

/**
 * Version of the rule set, sent with SMS feedback so training data can be tied to the
 * rules that produced it. Bump it whenever a pattern or extractor in parser.ts changes.
 */
export const PARSER_VERSION = 'rules-2026-12-07';

export type SenderFamily = 'SBI_ACCOUNT' | 'SBI_CARD' | 'ICICI' | 'HDFC' | 'AXIS' | 'KOTAK' | 'PAYTM' | 'AMAZONPAY';

/** Bank that each sender family belongs to. */
export const FAMILY_BANK: Record<SenderFamily, Bank> = {
    SBI_ACCOUNT: 'SBI',
    SBI_CARD: 'SBI',
    ICICI: 'ICICI',
    HDFC: 'HDFC',
    AXIS: 'AXIS',
    KOTAK: 'KOTAK',
    PAYTM: 'PAYTM',
    AMAZONPAY: 'AMAZONPAY',
};

/**
 * DLT header codes (the part after "XX-"), per sender family. Matched case-insensitively.
 * Sources for the new banks (checked 2026-12-07):
 *   HDFCBK, HDFCBN: HDFC Bank's own security page ("SMS only comes from HDFCBK / HDFCBN").
 *   AXISBK: Axis Bank RBI notice booklet / fraud-awareness pages. AXISBN: a guess.
 *   KOTAKB: matched by a community parser built on 16 real Kotak SMS (github.com/priyendu7/khata PR #67,
 *     e.g. JM-KOTAKB-S, AX-KOTAKB-S). KOTAKM: still a guess.
 *   iPaytm: named as Paytm Payments Bank's header in 2020 reporting. PAYTMB: one 2024
 *     third-party list only.
 *   AMAZON, AMZPAY, AMZNPY: guesses. (DLT headers are 6 letters, so "AMZNPAY" can't be one.) AMZNPY is only
 *     a hypothetical example in a 2025 tracker issue. Amazon Pay Balance spends may arrive only by email,
 *     not SMS, so these patterns may never fire.
 * Replace guesses with codes seen on real SMS.
 */
export const SENDER_CODES: Record<SenderFamily, string[]> = {
    SBI_ACCOUNT: ['SBIUPI', 'SBIINB', 'SBIPSG', 'SBIBNK', 'CBSSBI', 'ATMSBI'],
    SBI_CARD: ['SBICRD', 'SBICARD'],
    ICICI: ['ICICIB', 'ICICIT', 'ICICIO'],
    HDFC: ['HDFCBK', 'HDFCBN'],
    AXIS: ['AXISBK', 'AXISBN'],
    KOTAK: ['KOTAKB', 'KOTAKM'],
    PAYTM: ['iPaytm', 'PAYTMB'],
    AMAZONPAY: ['AMAZON', 'AMZPAY', 'AMZNPY'],
};

const AMT = String.raw`(?:Rs\.?|INR|₹)\s*[\d,.]+`;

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

    // ── HDFC (assumed formats) ──────────────────────────────────────────────
    {
        id: 'hdfc_upi_debit',
        bank: 'HDFC',
        senders: ['HDFC'],
        instrument: 'account',
        match: new RegExp(String.raw`^Sent ${AMT} From HDFC Bank A\/C\b`, 'i'),
        direction: 'debit',
        counterparty: /\bTo\s+(.+?)\s+On\s+\d/i,
        verified: false,
    },
    {
        id: 'hdfc_upi_credit',
        bank: 'HDFC',
        senders: ['HDFC'],
        instrument: 'account',
        match: /\bcredited to HDFC Bank A\/c\b.*\bfrom VPA\b/i,
        direction: 'credit',
        counterparty: /\bfrom VPA\s+(\S+?)\s*\(/i,
        verified: false,
    },
    {
        id: 'hdfc_account_debit',
        bank: 'HDFC',
        senders: ['HDFC'],
        instrument: 'account',
        match: /\bdebited from HDFC Bank\b/i,
        direction: 'debit',
        counterparty: /\bInfo:\s*(?:UPI|IMPS|NEFT|RTGS)-\d+-(.+?)\.\s*Avl\b/i,
        verified: false,
    },
    {
        id: 'hdfc_account_credit',
        bank: 'HDFC',
        senders: ['HDFC'],
        instrument: 'account',
        match: /\bdeposited in HDFC Bank A\/c\b/i,
        direction: 'credit',
        counterparty: /\bCr-[A-Z0-9]+-(.+?)-/i,
        verified: false,
    },
    {
        id: 'hdfc_card_spend',
        bank: 'HDFC',
        senders: ['HDFC'],
        instrument: 'credit_card',
        match: new RegExp(String.raw`\bSpent ${AMT} On HDFC Bank Card\b`, 'i'),
        direction: 'debit',
        counterparty: /\bAt\s+(.+?)\s+On\s+\d{4}-\d{2}-\d{2}/i,
        verified: false,
    },

    // ── Axis (assumed formats) ──────────────────────────────────────────────
    {
        id: 'axis_upi_debit',
        bank: 'AXIS',
        senders: ['AXIS'],
        instrument: 'account',
        match: new RegExp(String.raw`^Debit ${AMT} A\/c no\.`, 'i'),
        direction: 'debit',
        counterparty: /\bUPI\/P2[AM]\/\d+\/(.+?)\s+Not you\b/i,
        verified: false,
    },
    {
        id: 'axis_upi_credit',
        bank: 'AXIS',
        senders: ['AXIS'],
        instrument: 'account',
        match: new RegExp(String.raw`^Credit ${AMT} A\/c no\.`, 'i'),
        direction: 'credit',
        counterparty: /\bUPI\/P2[AM]\/\d+\/(.+?)\s+-\s+Axis Bank\b/i,
        verified: false,
    },
    {
        id: 'axis_account_debit',
        bank: 'AXIS',
        senders: ['AXIS'],
        instrument: 'account',
        match: /\bdebited from A\/c no\. X*\d+\b.*\bAxis Bank\b/i,
        direction: 'debit',
        counterparty: /\bInfo-?\s*(?:UPI|IMPS|NEFT|RTGS)\/[A-Z0-9]+\/(.+?)\.\s/i,
        verified: false,
    },
    {
        id: 'axis_account_credit',
        bank: 'AXIS',
        senders: ['AXIS'],
        instrument: 'account',
        match: /\bcredited to A\/c no\. X*\d+\b.*\bAxis Bank\b/i,
        direction: 'credit',
        counterparty: /\bInfo-?\s*(?:UPI|IMPS|NEFT|RTGS)\/[A-Z0-9]+\/(.+?)\.\s/i,
        verified: false,
    },
    {
        id: 'axis_card_spend',
        bank: 'AXIS',
        senders: ['AXIS'],
        instrument: 'credit_card',
        match: new RegExp(String.raw`\bSpent ${AMT} Axis Bank Card\b`, 'i'),
        direction: 'debit',
        counterparty: /\d{2}:\d{2}:\d{2}(?:\s+IST)?\s+(.+?)\s+Avl Limit\b/i,
        verified: false,
    },

    // ── Kotak (assumed formats) ─────────────────────────────────────────────
    {
        id: 'kotak_upi_debit',
        bank: 'KOTAK',
        senders: ['KOTAK'],
        instrument: 'account',
        match: new RegExp(String.raw`^Sent ${AMT} from Kotak Bank AC\b`, 'i'),
        direction: 'debit',
        counterparty: /\bto\s+(\S+)\s+on\s+\d/i,
        verified: false,
    },
    {
        id: 'kotak_upi_credit',
        bank: 'KOTAK',
        senders: ['KOTAK'],
        instrument: 'account',
        match: new RegExp(String.raw`^Received ${AMT} in your Kotak Bank AC\b`, 'i'),
        direction: 'credit',
        counterparty: /\bfrom\s+(\S+)\s+on\s+\d/i,
        verified: false,
    },
    {
        id: 'kotak_account_debit',
        bank: 'KOTAK',
        senders: ['KOTAK'],
        instrument: 'account',
        match: /\bdebited from (?:your )?Kotak Bank a\/c\b/i,
        direction: 'debit',
        counterparty: /\bto\s+(.+?)\s+via\s+(?:IMPS|NEFT|RTGS|UPI)\b/i,
        verified: false,
    },
    {
        id: 'kotak_account_credit',
        bank: 'KOTAK',
        senders: ['KOTAK'],
        instrument: 'account',
        match: /\bcredited to (?:your )?Kotak Bank a\/c\b/i,
        direction: 'credit',
        counterparty: /\bfrom\s+(.+?)\s+via\s+(?:IMPS|NEFT|RTGS|UPI)\b/i,
        verified: false,
    },
    {
        id: 'kotak_card_spend',
        bank: 'KOTAK',
        senders: ['KOTAK'],
        instrument: 'credit_card',
        match: /\bspent on Kotak (?:Bank )?Credit Card\b/i,
        direction: 'debit',
        counterparty: /\bat\s+(.+?)\.\s*Avl\b/i,
        verified: false,
    },

    // ── Paytm wallet + Paytm Payments Bank (assumed formats; no card) ──────
    {
        id: 'paytm_wallet_debit',
        bank: 'PAYTM',
        senders: ['PAYTM'],
        instrument: 'wallet',
        match: new RegExp(String.raw`^Paid ${AMT} to .+? from Paytm (?:Balance|Wallet)\b`, 'i'),
        direction: 'debit',
        counterparty: new RegExp(String.raw`^Paid ${AMT} to\s+(.+?)\s+from Paytm\b`, 'i'),
        verified: false,
    },
    {
        id: 'paytm_wallet_credit',
        bank: 'PAYTM',
        senders: ['PAYTM'],
        instrument: 'wallet',
        match: new RegExp(String.raw`^Received ${AMT} in your Paytm Wallet\b`, 'i'),
        direction: 'credit',
        counterparty: /\bfrom\s+(.+?)\.\s*Updated Balance\b/i,
        verified: false,
    },
    {
        id: 'paytm_upi_debit',
        bank: 'PAYTM',
        senders: ['PAYTM'],
        instrument: 'account',
        match: /\bsent to\s+\S+\s+from (?:PPBL|Paytm Payments Bank) a\/c\b/i,
        direction: 'debit',
        counterparty: /\bsent to\s+(\S+)\s+from\b/i,
        verified: false,
    },
    {
        id: 'paytm_account_debit',
        bank: 'PAYTM',
        senders: ['PAYTM'],
        instrument: 'account',
        match: /\bdebited from (?:PPBL|Paytm Payments Bank) a\/c\b/i,
        direction: 'debit',
        counterparty: /\bto\s+(.+?)\s+via\b/i,
        verified: false,
    },
    {
        id: 'paytm_account_credit',
        bank: 'PAYTM',
        senders: ['PAYTM'],
        instrument: 'account',
        match: /\bcredited to (?:PPBL|Paytm Payments Bank) a\/c\b/i,
        direction: 'credit',
        counterparty: /\bfrom\s+(.+?)\s+via\b/i,
        verified: false,
    },

    // ── Amazon Pay (assumed formats; Amazon Pay ICICI card SMS come from ICICI) ──
    {
        id: 'amazonpay_wallet_debit',
        bank: 'AMAZONPAY',
        senders: ['AMAZONPAY'],
        instrument: 'wallet',
        match: new RegExp(String.raw`\bPayment of ${AMT} to .+? using Amazon Pay Balance\b`, 'i'),
        direction: 'debit',
        counterparty: /\bto\s+(.+?)\s+using Amazon Pay\b/i,
        verified: false,
    },
    {
        id: 'amazonpay_wallet_credit',
        bank: 'AMAZONPAY',
        senders: ['AMAZONPAY'],
        instrument: 'wallet',
        match: /\bcredited to your Amazon Pay Balance\b/i,
        direction: 'credit',
        verified: false,
    },
    {
        id: 'amazonpay_upi_debit',
        bank: 'AMAZONPAY',
        senders: ['AMAZONPAY'],
        instrument: 'account',
        match: new RegExp(String.raw`\bpaid ${AMT} to \S+ using Amazon Pay UPI\b`, 'i'),
        direction: 'debit',
        counterparty: new RegExp(String.raw`\bpaid ${AMT}\s+to\s+(\S+)\s+using\b`, 'i'),
        verified: false,
    },

    {
        // Any other SMS from a supported sender that says money moved. Goes to review,
        // so a new format is never silently dropped.
        id: 'generic_fallback',
        bank: 'any',
        senders: ['SBI_ACCOUNT', 'SBI_CARD', 'ICICI', 'HDFC', 'AXIS', 'KOTAK', 'PAYTM', 'AMAZONPAY'],
        instrument: 'from_sender',
        match: /\b(debited|credited|spent)\b/i,
        direction: 'from_verb',
        verified: false,
    },
];
