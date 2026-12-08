import AsyncStorage from '@react-native-async-storage/async-storage';
import { smsFixtures } from '../__fixtures__/sms-fixtures';
import { captureStore } from '../captureStore';
import { buildFeedback } from '../feedback';
import { extractWithModel, MODEL_VERSION, type ModelOutput } from '../model/smsModel';
import { isDltSender, mergeModelOutput, parseTransactionSms } from '../parser';
import { smsPatterns } from '../patterns';
import { processSms } from '../pipeline';
import { reviewReasonText } from '../review';
import { decide } from '../toExpense';
import type { ParsedTransaction, SmsMessage } from '../types';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../model/smsModel', () => ({
    ...jest.requireActual('../model/smsModel'),
    extractWithModel: jest.fn(async () => null),
}));

const mockModel = extractWithModel as jest.MockedFunction<typeof extractWithModel>;

const fixture = (name: string) => {
    const f = smsFixtures.find((x) => x.name === name);
    if (!f) throw new Error(`no fixture ${name}`);
    return f.msg;
};

const RECEIVED = Date.UTC(2025, 11, 3, 6, 30);
const sms = (sender: string, body: string): SmsMessage => ({ sender, body, timestamp: RECEIVED });

/** A confident, complete model reading of the SBI UPI debit fixture. */
const modelOut = (over: Partial<ModelOutput> = {}): ModelOutput => ({
    isFinancial: true,
    confidence: 0.95,
    amount: 250,
    currency: 'INR',
    merchant: 'SWIGGY',
    date: '03Dec25',
    paymentMethod: null,
    transactionType: 'debited',
    accountRef: 'X1234',
    rawEntities: { AMOUNT: '250.0', TRANSACTION_TYPE: 'debited', MERCHANT: 'SWIGGY' },
    inferenceMs: 4,
    financialProb: 0.99,
    modelVersion: MODEL_VERSION,
    ...over,
});

const upiDebit = fixture('SBI UPI debit'); // matches sbi_upi_debit, which is unverified
// HDFC sender, but no rule pattern matches ("paid", no debited/credited/spent).
const hdfcNoPattern = sms('VM-HDFCBK', 'Rs.540.00 paid to ZOMATO from HDFC Bank A/c XX1234 on 03-12-25 via UPI.');
const unknownDlt = sms('JD-FOOBNK-S', 'Rs.499 debited from a/c **5678 on 05/12/25 to VPA zomato@hdfcbank.');

const stored = async () => {
    const all = await captureStore.getAll();
    expect(all).toHaveLength(1);
    return all[0];
};

beforeEach(async () => {
    await AsyncStorage.clear();
    mockModel.mockReset();
    mockModel.mockResolvedValue(null);
});

describe('preconditions', () => {
    it('the no-pattern HDFC SMS really has no rule match, and the DLT shapes are recognised', () => {
        expect(parseTransactionSms(hdfcNoPattern)).toBeNull();
        expect(parseTransactionSms(unknownDlt)).toBeNull();
        expect(isDltSender('JD-FOOBNK-S')).toBe(true);
        expect(isDltSender('VM-iPaytm')).toBe(true);
        expect(isDltSender('VM-FOOBNK')).toBe(true);
        expect(isDltSender('+919876543210')).toBe(false);
        expect(isDltSender('FOOBNK')).toBe(false);
        expect(isDltSender('VM-FOOBANK')).toBe(false);
    });
});

describe('rules first', () => {
    it('auto-saves a clean verified parse without running the model', async () => {
        const pattern = smsPatterns.find((p) => p.id === 'sbi_upi_debit')!;
        pattern.verified = true;
        try {
            expect(await processSms(upiDebit)).toBe('auto');
        } finally {
            pattern.verified = false;
        }
        expect(mockModel).not.toHaveBeenCalled();
        const item = await stored();
        expect(item.modelOutput).toBeNull();
        expect(item.draft).toMatchObject({ aiConfidence: null, aiRawJson: null });
        expect(item.draft.metadata).toMatchObject({ extractor: 'rules', modelVersion: null });
    });
});

describe('model unavailable: today\'s behaviour', () => {
    it('sends an unverified rule match to review with the rule reasons only', async () => {
        expect(await processSms(upiDebit)).toBe('review');
        expect(mockModel).toHaveBeenCalledTimes(1);
        const item = await stored();
        expect(item.parsed.reviewReasons).toEqual(['unverified_format']);
        expect(item.modelOutput).toBeNull();
        expect(item.draft.metadata).toMatchObject({ extractor: 'rules', modelVersion: null });
        expect(item.draft.aiConfidence).toBeNull();
    });

    it('ignores a known-bank SMS no rule matches, and an unknown DLT sender', async () => {
        expect(await processSms(hdfcNoPattern)).toBe('ignored');
        expect(await processSms(unknownDlt)).toBe('ignored');
        expect(await captureStore.getAll()).toEqual([]);
    });
});

describe('merged with the model', () => {
    it('auto-saves an unverified format when the model is confident and agrees', async () => {
        const out = modelOut();
        mockModel.mockResolvedValue(out);
        expect(await processSms(upiDebit)).toBe('auto');
        const item = await stored();
        expect(item.status).toBe('pending_sync');
        expect(item.modelOutput).toEqual(out);
        expect(item.draft).toMatchObject({ amount: 250, aiConfidence: 0.95, aiRawJson: out });
        expect(item.draft.metadata).toMatchObject({ extractor: 'merged', modelVersion: MODEL_VERSION });
        expect(item.originalDraft).toEqual(item.draft);
    });

    it('sends an amount disagreement to review and keeps the rule amount', async () => {
        mockModel.mockResolvedValue(modelOut({ amount: 2500 }));
        expect(await processSms(upiDebit)).toBe('review');
        const item = await stored();
        expect(item.parsed.reviewReasons).toContain('amount_mismatch');
        expect(item.draft.amount).toBe(250);
    });

    it('treats amounts within half a paisa as equal', async () => {
        mockModel.mockResolvedValue(modelOut({ amount: 250.004 }));
        expect(await processSms(upiDebit)).toBe('auto');
    });

    it('sends a low-confidence model reading to review', async () => {
        mockModel.mockResolvedValue(modelOut({ confidence: 0.84 }));
        expect(await processSms(upiDebit)).toBe('review');
        expect((await stored()).parsed.reviewReasons).toContain('low_confidence');
    });

    it.each([
        ['SBI transfer to own account', 'self_transfer'],
        ['ICICI reversal', 'reversal'],
        ['SBI credit card bill payment received', 'card_bill_payment'],
    ])('always reviews %s (%s), however confident the model', async (name, reason) => {
        const msg = fixture(name);
        const rules = parseTransactionSms(msg)!;
        mockModel.mockResolvedValue(modelOut({ amount: rules.amount, confidence: 0.99, transactionType: 'credited' }));
        expect(await processSms(msg)).toBe('review');
        expect((await stored()).parsed.reviewReasons).toContain(reason);
    });
});

describe('model fills what the rules left out', () => {
    const rulesWithGaps = (): ParsedTransaction => ({
        ...parseTransactionSms(upiDebit)!,
        amount: null,
        direction: null,
        counterparty: null,
        reviewReasons: ['unverified_format', 'missing_amount', 'missing_direction'],
    });

    it('fills a missing amount, direction and payee, and drops the missing_* reasons', () => {
        const merged = mergeModelOutput(rulesWithGaps(), modelOut(), upiDebit, 'SBI_ACCOUNT');
        expect(merged).toMatchObject({ amount: 250, direction: 'debit', counterparty: 'SWIGGY', patternId: 'sbi_upi_debit' });
        expect(merged.reviewReasons).toEqual(['unverified_format']);
        expect(decide(merged, modelOut())).toBe('auto');
    });

    it('never overrides a rule field', () => {
        const rules = { ...parseTransactionSms(upiDebit)!, counterparty: 'RULES PAYEE' };
        const merged = mergeModelOutput(rules, modelOut({ merchant: 'MODEL PAYEE', transactionType: 'credited' }), upiDebit, 'SBI_ACCOUNT');
        expect(merged).toMatchObject({ counterparty: 'RULES PAYEE', direction: 'debit' });
    });

    it.each([
        ['debited', 'debit'],
        ['Spent', 'debit'],
        ['PAID', 'debit'],
        ['sent', 'debit'],
        ['withdrawn', 'debit'],
        ['credited', 'credit'],
        ['Received', 'credit'],
        ['refund', 'credit'],
        ['done', null],
        [null, null],
    ])('reads direction %p as %p', (transactionType, direction) => {
        const merged = mergeModelOutput(rulesWithGaps(), modelOut({ transactionType }), upiDebit, 'SBI_ACCOUNT');
        expect(merged.direction).toBe(direction);
    });

    it('builds the whole record from the model for a known bank with no rule match', async () => {
        const out = modelOut({ amount: 540, merchant: 'ZOMATO', transactionType: 'paid', date: '03-12-25', accountRef: 'XX1234', paymentMethod: 'UPI' });
        mockModel.mockResolvedValue(out);
        expect(await processSms(hdfcNoPattern)).toBe('auto');
        const item = await stored();
        expect(item.parsed).toMatchObject({
            bank: 'HDFC',
            patternId: 'model',
            amount: 540,
            direction: 'debit',
            counterparty: 'ZOMATO',
            date: '2025-12-03',
            dateFromBody: true,
            accountLast4: '1234',
            paymentMethod: 'UPI',
        });
        expect(item.draft.metadata).toMatchObject({ extractor: 'model', modelVersion: MODEL_VERSION });
    });

    it('reviews when the model has no direction ("done"), even when confident', async () => {
        mockModel.mockResolvedValue(modelOut({ amount: 540, transactionType: 'done', confidence: 0.9 }));
        expect(await processSms(hdfcNoPattern)).toBe('review');
        expect((await stored()).parsed.reviewReasons).toContain('missing_direction');
    });

    it('drops a known-bank SMS the model calls non-financial, storing nothing', async () => {
        mockModel.mockResolvedValue(modelOut({ isFinancial: false, financialProb: 0.1, confidence: 0.9, amount: null }));
        expect(await processSms(hdfcNoPattern)).toBe('ignored');
        expect(await captureStore.getAll()).toEqual([]);
    });
});

describe('unknown DLT senders', () => {
    it('reviews a financial SMS (P ≥ 0.9) with unknown_sender, never auto', async () => {
        mockModel.mockResolvedValue(modelOut({ amount: 499, merchant: 'zomato@hdfcbank', confidence: 0.99, financialProb: 0.95 }));
        expect(await processSms(unknownDlt)).toBe('review');
        const item = await stored();
        expect(item.parsed.bank).toBeNull();
        expect(item.parsed.reviewReasons).toContain('unknown_sender');
        expect(item.draft.metadata).toMatchObject({ extractor: 'model', sender: 'JD-FOOBNK-S' });
    });

    it('drops it below P = 0.9', async () => {
        mockModel.mockResolvedValue(modelOut({ financialProb: 0.89 }));
        expect(await processSms(unknownDlt)).toBe('ignored');
        expect(await captureStore.getAll()).toEqual([]);
    });

    it('runs the OTP / promo / "will be debited" rejections before the model', async () => {
        mockModel.mockResolvedValue(modelOut());
        expect(await processSms(sms('JD-FOOBNK', 'OTP 482910 for txn of Rs 2,000 at AMAZON. Do not share.'))).toBe('ignored');
        expect(await processSms(sms('JD-FOOBNK', 'Rs 999 will be debited on 05-12-25 for your autopay.'))).toBe('ignored');
        expect(await processSms(fixture('Unsupported bank (Yes Bank)'))).toBe('review');
        expect(mockModel).toHaveBeenCalledTimes(1);
    });

    it('never runs the model for a non-DLT sender (a phone number)', async () => {
        mockModel.mockResolvedValue(modelOut());
        expect(await processSms(fixture('Personal chat mentioning money'))).toBe('ignored');
        expect(mockModel).not.toHaveBeenCalled();
    });
});

describe('feedback and review text', () => {
    it('records the model output and version in the feedback record', async () => {
        const out = modelOut({ amount: 2500 });
        mockModel.mockResolvedValue(out);
        await processSms(upiDebit);
        const record = buildFeedback(await stored(), 'dismissed', null)!;
        expect(record.modelOutput).toEqual(out);
        expect(record.modelVersion).toBe(MODEL_VERSION);
    });

    it.each(['amount_mismatch', 'unknown_sender', 'low_confidence'] as const)('has readable text for %s', (reason) => {
        expect(reviewReasonText(reason)).not.toBe('Needs a quick check.');
    });
});
