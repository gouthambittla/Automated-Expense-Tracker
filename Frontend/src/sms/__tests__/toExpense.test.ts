import { smsFixtures } from '../__fixtures__/sms-fixtures';
import { parseTransactionSms } from '../parser';
import { PARSER_VERSION } from '../patterns';
import { decide, toExpenseDraft } from '../toExpense';
import type { ParsedTransaction, SmsMessage } from '../types';

const fixture = (name: string) => {
    const f = smsFixtures.find((x) => x.name === name);
    if (!f) throw new Error(`no fixture ${name}`);
    const parsed = parseTransactionSms(f.msg) as ParsedTransaction;
    return { msg: f.msg as SmsMessage, parsed };
};

describe('toExpenseDraft', () => {
    it('turns a credit into income', () => {
        const { msg, parsed } = fixture('SBI account credit (salary transfer)');
        const draft = toExpenseDraft(parsed, msg, 'ref1');
        expect(draft).toMatchObject({
            entryType: 'income',
            amount: 52000,
            title: 'Received from ACME CORP',
            category: null,
            sourceType: 'sms',
            sourceRef: 'ref1',
            sourceText: msg.body,
            paymentDate: '2025-12-01',
            isUserVerified: false,
        });
    });

    it('files a debit to a person as paid_to_person', () => {
        const { msg, parsed } = fixture('ICICI credit from a person');
        const debitToPerson: ParsedTransaction = { ...parsed, direction: 'debit' };
        const draft = toExpenseDraft(debitToPerson, msg, 'ref2');
        expect(draft).toMatchObject({ entryType: 'paid_to_person', paidTo: 'RAHUL K', category: null, title: 'Paid to RAHUL K' });
    });

    it('files a debit to a known merchant as an expense with its category', () => {
        const { msg, parsed } = fixture('ICICI credit card spend (ignores available limit)');
        const draft = toExpenseDraft(parsed, msg, 'ref3');
        expect(draft).toMatchObject({
            entryType: 'expense',
            category: 'Shopping',
            paidTo: null,
            paymentMethod: 'CARD',
            metadata: { patternId: 'icici_card_spend', bank: 'ICICI', instrument: 'credit_card', accountLast4: '9876' },
        });
    });

    it('records the sender and extractor versions in metadata (read by the backend for after-save feedback)', () => {
        const { msg, parsed } = fixture('SBI UPI debit');
        expect(toExpenseDraft(parsed, msg, 'ref5').metadata).toEqual({
            patternId: 'sbi_upi_debit',
            bank: 'SBI',
            instrument: 'account',
            accountLast4: '1234',
            sender: 'VM-SBIUPI',
            parserVersion: PARSER_VERSION,
            extractor: 'rules',
            modelVersion: null,
        });
    });

    it('gives a generic title when there is no payee', () => {
        const { msg, parsed } = fixture('SBI account, unknown format (generic fallback)');
        expect(toExpenseDraft(parsed, msg, 'ref4')).toMatchObject({ entryType: 'expense', title: 'Debit from SBI XX1234', category: 'Other' });
    });
});

describe('decide', () => {
    const clean = (): ParsedTransaction => ({
        ...fixture('SBI UPI debit').parsed,
        reviewReasons: [],
    });

    it('auto-saves a clean parse', () => {
        expect(decide(clean())).toBe('auto');
    });

    it('sends any review reason to review', () => {
        expect(decide({ ...clean(), reviewReasons: ['unverified_format'] })).toBe('review');
        expect(decide({ ...clean(), reviewReasons: ['self_transfer'] })).toBe('review');
    });

    it('sends a missing amount or direction to review', () => {
        expect(decide({ ...clean(), amount: null })).toBe('review');
        expect(decide({ ...clean(), direction: null })).toBe('review');
    });
});
