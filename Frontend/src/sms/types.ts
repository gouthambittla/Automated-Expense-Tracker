export type SmsMessage = {
    sender: string;
    body: string;
    /** Receive time, ms since epoch. */
    timestamp: number;
};

export type Bank = 'SBI' | 'ICICI';
export type Instrument = 'account' | 'credit_card';
export type Direction = 'debit' | 'credit';
export type PaymentMethod = 'UPI' | 'CARD' | 'NEFT' | 'IMPS' | 'NETBANKING' | null;

export type ReviewReason =
    | 'unverified_format'
    | 'missing_amount'
    | 'missing_direction'
    | 'card_bill_payment'
    | 'self_transfer'
    | 'reversal';

export type ParsedTransaction = {
    bank: Bank;
    instrument: Instrument;
    amount: number | null;
    direction: Direction | null;
    /** 'YYYY-MM-DD': from the SMS body when it has a date, else the local date of the receive time. */
    date: string;
    dateFromBody: boolean;
    counterparty: string | null;
    /** Last 3–4 digits shown in the SMS (ICICI masks accounts to 3). */
    accountLast4: string | null;
    paymentMethod: PaymentMethod;
    patternId: string;
    reviewReasons: ReviewReason[];
};
