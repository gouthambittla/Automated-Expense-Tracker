import { buildExpensePatch, formFromStoreItem, payeeOf, validateExpenseForm } from '../expenseForm';

const item = {
    id: 'e1',
    name: 'Paid to ZEPTO',
    title: 'Paid to ZEPTO',
    category: 'Other',
    amount: 250,
    date: '2025-12-03T00:00:00.000Z',
    entryType: 'expense',
    paidTo: null,
    sourceType: 'sms',
};

describe('payeeOf', () => {
    it('uses paidTo, else the title without its prefix', () => {
        expect(payeeOf({ paidTo: 'Tanvi' })).toBe('Tanvi');
        expect(payeeOf({ title: 'Paid to ZEPTO' })).toBe('ZEPTO');
        expect(payeeOf({ title: 'Received from RAHUL K' })).toBe('RAHUL K');
    });

    it('is null for generic titles, matching the backend rule key', () => {
        expect(payeeOf({ title: 'Debit from SBI XX1234' })).toBeNull();
        expect(payeeOf({})).toBeNull();
    });
});

describe('formFromStoreItem', () => {
    it('prefills the form from a store item', () => {
        expect(formFromStoreItem(item)).toEqual({
            amount: '250',
            title: 'Paid to ZEPTO',
            entryType: 'expense',
            category: 'Other',
            paymentDate: '2025-12-03',
        });
    });
});

describe('validateExpenseForm', () => {
    it('rejects a zero amount and a bad date', () => {
        const res = validateExpenseForm({ ...formFromStoreItem(item), amount: '0', paymentDate: '3/12/25' });
        expect(res.ok).toBe(false);
        if (!res.ok) expect(Object.keys(res.errors).sort()).toEqual(['amount', 'paymentDate']);
    });
});

describe('buildExpensePatch', () => {
    const edits = (patch = {}) => {
        const res = validateExpenseForm({ ...formFromStoreItem(item), ...patch });
        if (!res.ok) throw new Error('invalid');
        return res.value;
    };

    it('sends only the fields that changed', () => {
        expect(buildExpensePatch(item, edits({ category: 'Shopping' }), false)).toEqual({ category: 'Shopping' });
        expect(buildExpensePatch(item, edits(), false)).toEqual({});
    });

    it('adds rememberCategory only when the category changed', () => {
        expect(buildExpensePatch(item, edits({ category: 'Shopping' }), true)).toEqual({ category: 'Shopping', rememberCategory: true });
        expect(buildExpensePatch(item, edits({ amount: '300' }), true)).toEqual({ amount: 300 });
    });

    it('sets paidTo and clears the category for a person transfer', () => {
        expect(buildExpensePatch(item, edits({ entryType: 'paid_to_person', title: 'Tanvi' }), false)).toEqual({
            entryType: 'paid_to_person',
            title: 'Tanvi',
            paidTo: 'Tanvi',
            category: null,
        });
    });

    it('marks an edited captured expense as verified by the user', () => {
        expect(buildExpensePatch({ ...item, isUserVerified: false }, edits({ amount: '260' }), false)).toEqual({
            amount: 260,
            isUserVerified: true,
        });
    });
});
