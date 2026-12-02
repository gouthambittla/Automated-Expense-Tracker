import { isSpendingEntry } from '../spending';

describe('isSpendingEntry', () => {
    it('counts expenses as spending', () => {
        expect(isSpendingEntry({ entryType: 'expense' })).toBe(true);
    });

    it('counts payments to a person as spending', () => {
        expect(isSpendingEntry({ entryType: 'paid_to_person' })).toBe(true);
    });

    it('does not count income as spending', () => {
        expect(isSpendingEntry({ entryType: 'income' })).toBe(false);
    });

    it('reads the raw API field and ignores case', () => {
        expect(isSpendingEntry({ entry_type: 'INCOME' })).toBe(false);
    });

    it('treats a missing type as spending so old data is unchanged', () => {
        expect(isSpendingEntry({})).toBe(true);
    });
});
