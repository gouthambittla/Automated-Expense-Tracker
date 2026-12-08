import type { ParsedTransaction, SmsMessage } from '../types';

export type SmsFixture = {
    name: string;
    /**
     * 'assumed' = written from the sender's publicly known format.
     * 'web' = copied verbatim from a published example (a community parser's sample set); the source URL is in a comment.
     * 'real' = masked SMS from the user's phone. Only 'real' fixtures justify marking a pattern verified.
     */
    source: 'assumed' | 'web' | 'real';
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

    // ── HDFC (assumed formats until a real masked SMS confirms them) ────────
    {
        name: 'HDFC UPI debit',
        source: 'assumed',
        msg: sms('VM-HDFCBK', 'Sent Rs.499.00 From HDFC Bank A/C *5678 To ZOMATO On 05/12/25 Ref 533712345678 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808'),
        expected: { patternId: 'hdfc_upi_debit', bank: 'HDFC', instrument: 'account', amount: 499, direction: 'debit', date: '2025-12-05', dateFromBody: true, counterparty: 'ZOMATO', paymentMethod: 'UPI', accountLast4: '5678' },
    },
    {
        name: 'HDFC UPI credit',
        source: 'assumed',
        msg: sms('VM-HDFCBK', 'Rs. 1200.00 credited to HDFC Bank A/c XX5678 on 02-12-25 from VPA rahul.k@okicici (UPI 533712340000)'),
        expected: { patternId: 'hdfc_upi_credit', bank: 'HDFC', instrument: 'account', amount: 1200, direction: 'credit', date: '2025-12-02', counterparty: 'rahul.k@okicici', paymentMethod: 'UPI', accountLast4: '5678' },
    },
    {
        name: 'HDFC account debit (IMPS)',
        source: 'assumed',
        msg: sms('AD-HDFCBN', 'Update! INR 5,000.00 debited from HDFC Bank XX5678 on 02-DEC-25. Info: IMPS-533712345678-RAHUL K. Avl bal:INR 12,345.00'),
        expected: { patternId: 'hdfc_account_debit', bank: 'HDFC', instrument: 'account', amount: 5000, direction: 'debit', date: '2025-12-02', counterparty: 'RAHUL K', paymentMethod: 'IMPS' },
    },
    {
        name: 'HDFC account credit (NEFT)',
        source: 'assumed',
        msg: sms('VM-HDFCBK', 'Update! INR 52,000.00 deposited in HDFC Bank A/c XX5678 on 01-DEC-25 for NEFT Cr-ACME0001234-ACME CORP-XXXXXXXX9012-N335251234567. Avl bal INR 64,000.00. Cheque deposits in A/C are subject to clearing'),
        expected: { patternId: 'hdfc_account_credit', bank: 'HDFC', instrument: 'account', amount: 52000, direction: 'credit', date: '2025-12-01', counterparty: 'ACME CORP', paymentMethod: 'NEFT', accountLast4: '5678' },
    },
    {
        name: 'HDFC credit card spend (year-first date)',
        source: 'assumed',
        msg: sms('VM-HDFCBK', 'Spent Rs.1,250.00 On HDFC Bank Card 4321 At SWIGGY On 2025-12-02:14:30:11 Not You? To Block+Reissue Call 18002586161/SMS BLOCK CC 4321 to 7308080808'),
        expected: { patternId: 'hdfc_card_spend', bank: 'HDFC', instrument: 'credit_card', amount: 1250, direction: 'debit', date: '2025-12-02', dateFromBody: true, counterparty: 'SWIGGY', paymentMethod: 'CARD', accountLast4: '4321' },
    },
    {
        name: 'HDFC account, unknown format (generic fallback)',
        source: 'assumed',
        msg: sms('VM-HDFCBK', 'Your A/c XX5678 is debited for Rs.300.00 at ATM on 03-12-2025. -HDFC Bank'),
        expected: { patternId: 'generic_fallback', bank: 'HDFC', instrument: 'account', amount: 300, direction: 'debit', accountLast4: '5678' },
    },

    // ── Axis ────────────────────────────────────────────────────────────────
    {
        name: 'Axis UPI debit',
        source: 'assumed',
        msg: sms('AX-AXISBK', 'Debit INR 500.00 A/c no. XX6789 02-12-25 10:15:20 UPI/P2M/533712345678/SWIGGY Not you? SMS BLOCKUPI Cust ID to 919951860002 Axis Bank'),
        expected: { patternId: 'axis_upi_debit', bank: 'AXIS', instrument: 'account', amount: 500, direction: 'debit', date: '2025-12-02', counterparty: 'SWIGGY', paymentMethod: 'UPI', accountLast4: '6789' },
    },
    {
        name: 'Axis UPI credit',
        source: 'assumed',
        msg: sms('AX-AXISBK-S', 'Credit INR 1,200.00 A/c no. XX6789 02-12-25 18:20:11 UPI/P2A/533712340000/RAHUL K - Axis Bank'),
        expected: { patternId: 'axis_upi_credit', bank: 'AXIS', amount: 1200, direction: 'credit', counterparty: 'RAHUL K', paymentMethod: 'UPI' },
    },
    {
        name: 'Axis account debit (IMPS)',
        source: 'assumed',
        msg: sms('AX-AXISBK', 'INR 2,500.00 debited from A/c no. XX6789 on 02-12-2025 at 10:15:20 IST. Info- IMPS/533712345678/RAHUL K. Not you? SMS BLOCKALL 6789 to 919951860002 - Axis Bank'),
        expected: { patternId: 'axis_account_debit', bank: 'AXIS', instrument: 'account', amount: 2500, direction: 'debit', date: '2025-12-02', counterparty: 'RAHUL K', paymentMethod: 'IMPS', accountLast4: '6789' },
    },
    {
        name: 'Axis account credit (NEFT)',
        source: 'assumed',
        msg: sms('AX-AXISBK', 'INR 52,000.00 credited to A/c no. XX6789 on 01-12-2025 at 09:00:00 IST. Info- NEFT/AXISP00012345/ACME CORP. Avl Bal INR 62,000.00 - Axis Bank'),
        expected: { patternId: 'axis_account_credit', bank: 'AXIS', amount: 52000, direction: 'credit', date: '2025-12-01', counterparty: 'ACME CORP', paymentMethod: 'NEFT' },
    },
    {
        name: 'Axis credit card spend',
        source: 'assumed',
        msg: sms('AX-AXISBK', 'Spent INR 1,999.00 Axis Bank Card no. XX4455 02-12-25 20:11:05 IST AMAZON Avl Limit: INR 98,001.00 Not you? SMS BLOCK 4455 to 919951860002'),
        expected: { patternId: 'axis_card_spend', bank: 'AXIS', instrument: 'credit_card', amount: 1999, direction: 'debit', date: '2025-12-02', counterparty: 'AMAZON', paymentMethod: 'CARD', accountLast4: '4455' },
    },

    // ── Kotak ───────────────────────────────────────────────────────────────
    {
        name: 'Kotak UPI debit',
        source: 'assumed',
        msg: sms('VM-KOTAKB', 'Sent Rs.350.00 from Kotak Bank AC X4567 to swiggy@ybl on 02-12-25.UPI Ref 533712345678. Not you, https://kotak.com/KBANKT/Fraud'),
        expected: { patternId: 'kotak_upi_debit', bank: 'KOTAK', instrument: 'account', amount: 350, direction: 'debit', date: '2025-12-02', counterparty: 'swiggy@ybl', paymentMethod: 'UPI' },
    },
    {
        name: 'Kotak UPI credit',
        source: 'assumed',
        msg: sms('VM-KOTAKB', 'Received Rs.1,200.00 in your Kotak Bank AC X4567 from rahul.k@okaxis on 02-12-25.UPI Ref:533712340000.'),
        expected: { patternId: 'kotak_upi_credit', bank: 'KOTAK', amount: 1200, direction: 'credit', date: '2025-12-02', counterparty: 'rahul.k@okaxis', paymentMethod: 'UPI' },
    },
    // Web samples: github.com/anuragjain-git/text-classification texting.py (Kotak block; VPAs are placeholders there).
    // Sender KOTAKB with JM-/AX- prefixes and the -S suffix: github.com/priyendu7/khata PR #67.
    {
        name: 'Kotak UPI debit (web sample)',
        source: 'web',
        msg: sms('JM-KOTAKB-S', 'Sent Rs.20.00 from Kotak Bank AC X8136 to abcd2003@oksbi on 03-02-24.UPI Ref 403418725300. Not you, kotak.com/fraud'),
        expected: { patternId: 'kotak_upi_debit', bank: 'KOTAK', instrument: 'account', amount: 20, direction: 'debit', date: '2024-02-03', counterparty: 'abcd2003@oksbi', paymentMethod: 'UPI' },
    },
    {
        name: 'Kotak UPI credit (web sample)',
        source: 'web',
        msg: sms('AX-KOTAKB-S', 'Received Rs.50.00 in your Kotak Bank AC X8136 from abcd4321@oksbi on 03-02-24.UPI Ref:400653974000.'),
        expected: { patternId: 'kotak_upi_credit', bank: 'KOTAK', amount: 50, direction: 'credit', date: '2024-02-03', counterparty: 'abcd4321@oksbi', paymentMethod: 'UPI' },
    },
    {
        name: 'Kotak account debit (IMPS)',
        source: 'assumed',
        msg: sms('VM-KOTAKB', 'Rs.5,000.00 debited from your Kotak Bank a/c XX4567 on 02-12-25 to RAHUL K via IMPS. Ref no 533712345678.'),
        expected: { patternId: 'kotak_account_debit', bank: 'KOTAK', instrument: 'account', amount: 5000, direction: 'debit', counterparty: 'RAHUL K', paymentMethod: 'IMPS', accountLast4: '4567' },
    },
    {
        name: 'Kotak account credit (NEFT)',
        source: 'assumed',
        msg: sms('VM-KOTAKB', 'Rs.52,000.00 credited to your Kotak Bank a/c XX4567 on 01-12-25 from ACME CORP via NEFT. Ref no N335251234567.'),
        expected: { patternId: 'kotak_account_credit', bank: 'KOTAK', amount: 52000, direction: 'credit', date: '2025-12-01', counterparty: 'ACME CORP', paymentMethod: 'NEFT' },
    },
    {
        name: 'Kotak credit card spend',
        source: 'assumed',
        msg: sms('VM-KOTAKM', 'INR 2,345.00 spent on Kotak Credit Card x7890 on 02-Dec-2025 at FLIPKART. Avl limit INR 50,000.00. Not you? Call 18602662666'),
        expected: { patternId: 'kotak_card_spend', bank: 'KOTAK', instrument: 'credit_card', amount: 2345, direction: 'debit', date: '2025-12-02', counterparty: 'FLIPKART', paymentMethod: 'CARD', accountLast4: '7890' },
    },

    // ── Paytm (wallet + Paytm Payments Bank) ────────────────────────────────
    {
        name: 'Paytm wallet payment (mixed-case sender)',
        source: 'assumed',
        msg: sms('JD-iPaytm', 'Paid Rs.250 to SWIGGY from Paytm Balance. Updated Balance: Paytm Wallet- Rs 750. Order ID 12345678901.'),
        expected: { patternId: 'paytm_wallet_debit', bank: 'PAYTM', instrument: 'wallet', amount: 250, direction: 'debit', date: '2025-12-03', dateFromBody: false, counterparty: 'SWIGGY', paymentMethod: null },
    },
    {
        name: 'Paytm wallet money received',
        source: 'assumed',
        msg: sms('JD-iPaytm', 'Received Rs.300 in your Paytm Wallet from RAHUL K. Updated Balance: Rs.1,050. Txn ID 12345678902.'),
        expected: { patternId: 'paytm_wallet_credit', bank: 'PAYTM', instrument: 'wallet', amount: 300, direction: 'credit', counterparty: 'RAHUL K' },
    },
    {
        name: 'Paytm Payments Bank UPI debit',
        source: 'assumed',
        msg: sms('VM-PAYTMB', 'Rs.199.00 sent to zomato@paytm from PPBL a/c XX3456 on 02-12-25 via UPI. UPI Ref 533712345678. Not you? Call 01204456456'),
        expected: { patternId: 'paytm_upi_debit', bank: 'PAYTM', instrument: 'account', amount: 199, direction: 'debit', date: '2025-12-02', counterparty: 'zomato@paytm', paymentMethod: 'UPI', accountLast4: '3456' },
    },
    // Web sample: github.com/anuragjain-git/text-classification texting.py (Paytm Payments Bank block).
    // The page shows no sender ID; iPaytm is still the best-sourced guess. The balance/help links at the end are shortened.
    // There is no date in the body, so the date falls back to the time the SMS was received.
    {
        name: 'Paytm Payments Bank UPI debit, no date (web sample)',
        source: 'web',
        msg: sms('VM-iPaytm', 'Rs.550 sent to abcd1234-1@okicici from PPBL a/c 91XX8089.UPI Ref:439432479819;Balance:m.paytm.me/pbCheckBal; Help:m.p-y.tm/care'),
        expected: { patternId: 'paytm_upi_debit', bank: 'PAYTM', instrument: 'account', amount: 550, direction: 'debit', date: '2025-12-03', dateFromBody: false, counterparty: 'abcd1234-1@okicici', paymentMethod: 'UPI', accountLast4: '8089' },
    },
    {
        name: 'Paytm Payments Bank account debit (IMPS)',
        source: 'assumed',
        msg: sms('VM-PAYTMB', 'Rs.1,000.00 debited from PPBL a/c XX3456 on 02-12-25 to RAHUL K via IMPS. Ref 533712345679'),
        expected: { patternId: 'paytm_account_debit', bank: 'PAYTM', instrument: 'account', amount: 1000, direction: 'debit', counterparty: 'RAHUL K', paymentMethod: 'IMPS' },
    },
    {
        name: 'Paytm Payments Bank account credit (IMPS)',
        source: 'assumed',
        msg: sms('VM-PAYTMB', 'Rs.2,000.00 credited to PPBL a/c XX3456 on 01-12-25 from RAHUL K via IMPS. Ref 533712340000'),
        expected: { patternId: 'paytm_account_credit', bank: 'PAYTM', instrument: 'account', amount: 2000, direction: 'credit', date: '2025-12-01', counterparty: 'RAHUL K', paymentMethod: 'IMPS' },
    },

    // ── Amazon Pay ──────────────────────────────────────────────────────────
    {
        name: 'Amazon Pay balance payment',
        source: 'assumed',
        msg: sms('AX-AMAZON', 'Payment of Rs.249.00 to SWIGGY using Amazon Pay Balance was successful. Balance: Rs.751.00'),
        expected: { patternId: 'amazonpay_wallet_debit', bank: 'AMAZONPAY', instrument: 'wallet', amount: 249, direction: 'debit', dateFromBody: false, counterparty: 'SWIGGY' },
    },
    {
        name: 'Amazon Pay balance refund',
        source: 'assumed',
        msg: sms('AX-AMAZON', 'Refund of Rs.499.00 for order 402-1234567-1234567 has been credited to your Amazon Pay Balance.'),
        expected: { patternId: 'amazonpay_wallet_credit', bank: 'AMAZONPAY', instrument: 'wallet', amount: 499, direction: 'credit', dateFromBody: false, reviewReasons: expect.arrayContaining(['reversal']) },
    },
    {
        name: 'Amazon Pay UPI payment',
        source: 'assumed',
        msg: sms('VM-AMZPAY', 'You paid Rs.299.00 to zomato@axl using Amazon Pay UPI from A/c XX1234 on 02-12-25. UPI Ref No 533712345678.'),
        expected: { patternId: 'amazonpay_upi_debit', bank: 'AMAZONPAY', instrument: 'account', amount: 299, direction: 'debit', date: '2025-12-02', counterparty: 'zomato@axl', paymentMethod: 'UPI', accountLast4: '1234' },
    },

    // ── Must be rejected ────────────────────────────────────────────────────
    {
        name: 'HDFC card OTP',
        source: 'assumed',
        msg: sms('VM-HDFCBK', 'OTP is 482913 for txn of INR 2,500.00 at AMAZON on HDFC Bank card ending 4321. Valid till 10:15. Do not share OTP with anyone.'),
        expected: null,
    },
    {
        name: 'Axis promotional offer',
        source: 'assumed',
        msg: sms('AX-AXISBK', 'Get 20% cashback on Axis Bank Credit Card spends at FLIPKART this weekend. T&C apply.'),
        expected: null,
    },
    {
        name: 'Kotak transaction OTP',
        source: 'assumed',
        msg: sms('VM-KOTAKB', 'OTP 482913 for Kotak Bank txn of Rs.1,500.00 at AMAZON. Valid for 5 mins. Do not share it with anyone.'),
        expected: null,
    },
    {
        name: 'Paytm promotional offer',
        source: 'assumed',
        msg: sms('JD-iPaytm', 'Get Rs.100 cashback on your next electricity bill payment with Paytm UPI. T&C apply.'),
        expected: null,
    },
    {
        name: 'Amazon order shipped (not a payment)',
        source: 'assumed',
        msg: sms('AX-AMAZON', "Shipped: Your Amazon.in order for 'boAt Earphones' worth Rs.1,499 will be delivered by Fri 05 Dec. Track: https://amzn.in/d/xyz"),
        expected: null,
    },
    {
        name: 'Amazon Pay promotional offer',
        source: 'assumed',
        msg: sms('AX-AMAZON', 'Get Rs.50 cashback on your first bill payment using Amazon Pay UPI. T&C apply.'),
        expected: null,
    },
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
        name: 'Unsupported bank (Yes Bank)',
        source: 'assumed',
        msg: sms('VM-YESBNK', 'Rs.499 debited from a/c **5678 on 05/12/25 to VPA zomato@hdfcbank. Not you? Call 18002586161'),
        expected: null,
    },
];
