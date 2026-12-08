export type SmsMessage = {
    sender: string;
    body: string;
    /** Receive time, ms since epoch. */
    timestamp: number;
};

export type Bank = 'SBI' | 'ICICI' | 'HDFC' | 'AXIS' | 'KOTAK' | 'PAYTM' | 'AMAZONPAY';
/** 'wallet' = a prepaid balance (Paytm Wallet, Amazon Pay Balance). */
export type Instrument = 'account' | 'credit_card' | 'wallet';
export type Direction = 'debit' | 'credit';
export type PaymentMethod = 'UPI' | 'CARD' | 'NEFT' | 'IMPS' | 'NETBANKING' | null;

export type ReviewReason =
    | 'unverified_format'
    | 'missing_amount'
    | 'missing_direction'
    | 'card_bill_payment'
    | 'self_transfer'
    | 'reversal'
    /** Rules and the on-device model read different amounts. */
    | 'amount_mismatch'
    /** DLT-style sender that isn't a known bank: always reviewed until its codes are added. */
    | 'unknown_sender'
    /** The model was consulted and isn't confident enough (< 0.85) to save on its own. */
    | 'low_confidence';

/** Which step produced the stored fields. 'merged' = rule fields, with the model filling gaps. */
export type Extractor = 'rules' | 'model' | 'merged';

export type ParsedTransaction = {
    /** Null only for an unknown DLT sender (no bank family). */
    bank: Bank | null;
    instrument: Instrument;
    amount: number | null;
    direction: Direction | null;
    /** 'YYYY-MM-DD': from the SMS body when it has a date, else the local date of the receive time. */
    date: string;
    dateFromBody: boolean;
    counterparty: string | null;
    /** Last 3–4 digits shown in the SMS (ICICI masks accounts to 3). Null when the SMS shows none in a known spot. */
    accountLast4: string | null;
    paymentMethod: PaymentMethod;
    /** Rule pattern id, or 'model' when no rule matched and the model supplied the fields. */
    patternId: string;
    reviewReasons: ReviewReason[];
};
