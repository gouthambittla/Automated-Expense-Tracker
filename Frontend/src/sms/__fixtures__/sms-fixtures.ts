import type { ParsedTransaction, SmsMessage } from '../types';

export type SmsFixture = {
    name: string;
    /** 'assumed' = written from the sender's publicly known format; 'real' = masked SMS from the user's phone. */
    source: 'assumed' | 'real';
    msg: SmsMessage;
    /** null = must be rejected (not a transaction). */
    expected: Partial<ParsedTransaction> | null;
};

// 2025-12-03 12:00 IST. Midday UTC keeps the local date the same in any common timezone.
const RECEIVED = Date.UTC(2025, 11, 3, 6, 30);

const sms = (sender: string, body: string): SmsMessage => ({ sender, body, timestamp: RECEIVED });

export const smsFixtures: SmsFixture[] = [
    // ── SBI account ─────────────────────────────────────────────────────────
    {
        name: 'SBI UPI debit',
        source: 'assumed',
        msg: sms('VM-SBIUPI', 'Dear UPI user A/C X1234 debited by 250.0 on date 03Dec25 trf to SWIGGY Refno 533712345678. If not u? call 1800111109. -SBI'),
        expected: { patternId: 'sbi_upi_debit', bank: 'SBI', instrument: 'account', amount: 250, direction: 'debit', date: '2025-12-03', dateFromBody: true, counterparty: 'SWIGGY', paymentMethod: 'UPI', accountLast4: '1234' },
    },
    {
        name: 'SBI account credit (salary transfer)',
        source: 'assumed',
        msg: sms('AD-SBIINB', 'Dear SBI User, your A/c X1234-credited by Rs.52000 on 01Dec25 transfer from ACME CORP Ref No 123456789 -SBI'),
        expected: { patternId: 'sbi_account_credit', bank: 'SBI', instrument: 'account', amount: 52000, direction: 'credit', date: '2025-12-01', counterparty: 'ACME CORP', accountLast4: '1234' },
    },
    {
        name: 'SBI UPI debit with no date in the body',
        source: 'assumed',
        msg: sms('VM-SBIUPI-S', 'Dear UPI user A/C X1234 debited by 120.0 trf to RAPIDO Refno 533700001111. If not u? call 1800111109. -SBI'),
        expected: { patternId: 'sbi_upi_debit', amount: 120, direction: 'debit', date: '2025-12-03', dateFromBody: false, counterparty: 'RAPIDO' },
    },
    {
        name: 'SBI transfer to own account',
        source: 'assumed',
        msg: sms('VM-SBIUPI', 'Dear UPI user A/C X1234 debited by 10000.0 on date 02Dec25 trf to SELF Refno 533700002222. If not u? call 1800111109. -SBI'),
        expected: { patternId: 'sbi_upi_debit', amount: 10000, direction: 'debit', reviewReasons: expect.arrayContaining(['self_transfer']) },
    },
    {
        name: 'SBI account, unknown format (generic fallback)',
        source: 'assumed',
        msg: sms('AD-SBIINB', 'Your a/c no. XXXXXXXX1234 is debited for Rs.2,000.00 on 03-12-2025 at ATM SBIN0001. -SBI'),
        expected: { patternId: 'generic_fallback', bank: 'SBI', amount: 2000, direction: 'debit', date: '2025-12-03', accountLast4: '1234' },
    },

    // ── ICICI account ───────────────────────────────────────────────────────
    {
        name: 'ICICI UPI debit',
        source: 'assumed',
        msg: sms('AX-ICICIT', 'ICICI Bank Acct XX234 debited for Rs 499.00 on 02-Dec-25; ZOMATO credited. UPI:533798765432. Call 18002662 for dispute. SMS BLOCK 234 to 9215676766.'),
        expected: { patternId: 'icici_account_debit', bank: 'ICICI', instrument: 'account', amount: 499, direction: 'debit', date: '2025-12-02', counterparty: 'ZOMATO', paymentMethod: 'UPI', accountLast4: '234' },
    },
    {
        name: 'ICICI credit from a person',
        source: 'assumed',
        msg: sms('AX-ICICIT', 'Dear Customer, Acct XX234 is credited with Rs 1,200.00 on 02-Dec-25 from RAHUL K. UPI:533712340000-ICICI Bank.'),
        expected: { patternId: 'icici_account_credit', bank: 'ICICI', amount: 1200, direction: 'credit', date: '2025-12-02', counterparty: 'RAHUL K', paymentMethod: 'UPI' },
    },
    {
        name: 'ICICI reversal',
        source: 'assumed',
        msg: sms('AX-ICICIT', 'Dear Customer, Acct XX234 is credited with Rs 499.00 on 03-Dec-25 towards reversal of UPI txn 533798765432 to ZOMATO -ICICI Bank'),
        expected: { patternId: 'icici_account_credit', amount: 499, direction: 'credit', reviewReasons: expect.arrayContaining(['reversal']) },
    },

    // ── ICICI credit card ───────────────────────────────────────────────────
    {
        name: 'ICICI credit card spend (ignores available limit)',
        source: 'assumed',
        msg: sms('VM-ICICIB', 'INR 3,499.00 spent using ICICI Bank Card XX9876 on 01-Dec-25 on AMAZON. Avl Limit: INR 1,23,456.00. If not you, call 1800 2662/SMS BLOCK 9876 to 9215676766'),
        expected: { patternId: 'icici_card_spend', bank: 'ICICI', instrument: 'credit_card', amount: 3499, direction: 'debit', date: '2025-12-01', counterparty: 'AMAZON', paymentMethod: 'CARD', accountLast4: '9876' },
    },
    {
        name: 'ICICI credit card, large amount with Indian grouping',
        source: 'assumed',
        msg: sms('VM-ICICIB', 'INR 1,23,456.78 spent using ICICI Bank Card XX9876 on 01-Dec-25 on CROMA. Avl Limit: INR 50,000.00. If not you, call 1800 2662/SMS BLOCK 9876 to 9215676766'),
        expected: { patternId: 'icici_card_spend', amount: 123456.78, counterparty: 'CROMA' },
    },

    // ── SBI credit card ─────────────────────────────────────────────────────
    {
        name: 'SBI credit card spend',
        source: 'assumed',
        msg: sms('AD-SBICRD', 'Rs.1,250.00 spent on your SBI Credit Card ending 4321 at SWIGGY on 02/12/25. Trxn. not done by you? Report at https://sbicard.com/Dispute'),
        expected: { patternId: 'sbi_card_spend', bank: 'SBI', instrument: 'credit_card', amount: 1250, direction: 'debit', date: '2025-12-02', counterparty: 'SWIGGY', paymentMethod: 'CARD', accountLast4: '4321' },
    },
    {
        name: 'SBI credit card bill payment received',
        source: 'assumed',
        msg: sms('AD-SBICRD', 'We have received payment of Rs.15,000.00 via BBPS on 01/12/25 for your SBI Credit Card ending 4321. Your available limit is Rs.85,000.00.'),
        expected: { patternId: 'sbi_card_payment', instrument: 'credit_card', amount: 15000, direction: 'credit', reviewReasons: expect.arrayContaining(['card_bill_payment']) },
    },

    // ── Must be rejected ────────────────────────────────────────────────────
    {
        name: 'SBI card OTP',
        source: 'assumed',
        msg: sms('AD-SBIINB', 'OTP for transaction of Rs 2,500.00 at AMAZON on your SBI card ending 4321 is 482913. Do not share it with anyone. -SBI'),
        expected: null,
    },
    {
        name: 'ICICI promotional offer',
        source: 'assumed',
        msg: sms('VM-ICICIB', 'Get flat Rs 500 cashback on your ICICI Bank Credit Card spends of Rs 5000. T&C apply. Click https://icici.co/xyz'),
        expected: null,
    },
    {
        name: 'ICICI autopay notice (will be debited)',
        source: 'assumed',
        msg: sms('AX-ICICIT', 'Dear Customer, Rs 649.00 will be debited from Acct XX234 on 05-Dec-25 towards NETFLIX autopay mandate. -ICICI Bank'),
        expected: null,
    },
    {
        name: 'SBI credit card bill due reminder',
        source: 'assumed',
        msg: sms('AD-SBICRD', 'Your SBI Credit Card ending 4321 statement is generated. Total Amt Due Rs.12,345.00, Min Amt Due Rs.620.00, payable by 20/12/25.'),
        expected: null,
    },
    {
        name: 'Personal chat mentioning money',
        source: 'assumed',
        msg: sms('+919876543210', 'Paid you Rs 500 for dinner, debited from my account'),
        expected: null,
    },
    {
        name: 'Unsupported bank (HDFC)',
        source: 'assumed',
        msg: sms('VM-HDFCBK', 'Rs.499 debited from a/c **5678 on 05/12/25 to VPA zomato@hdfcbank. Not you? Call 18002586161'),
        expected: null,
    },
];
