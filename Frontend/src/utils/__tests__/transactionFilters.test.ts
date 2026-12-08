import { activeFilterCount, DEFAULT_FILTERS, filterTransactions, type TransactionFilters } from '../transactionFilters';

// Wed 2025-12-10, local noon.
const NOW = new Date(2025, 11, 10, 12, 0, 0);

const tx = (over: Record<string, unknown>) => ({
    id: Math.random(),
    name: 'Paid to SWIGGY',
    title: 'Paid to SWIGGY',
    category: 'Food',
    amount: 250,
    date: '2025-12-10',
    entryType: 'expense',
    sourceType: 'manual',
    ...over,
});

const LIST = [
    tx({ id: 'today-food-manual' }),
    tx({ id: 'mon-transport-sms', name: 'Paid to UBER', title: 'Paid to UBER', category: 'Transport', amount: 1200, date: '2025-12-08', sourceType: 'sms' }),
    tx({ id: 'lastmonth-shop-ai', name: 'Paid to AMAZON', title: 'Paid to AMAZON', category: 'Shopping', amount: 3499, date: '2025-11-20', sourceType: 'sms_ai' }),
    tx({ id: 'person', name: 'Tanvi', title: 'Paid to Tanvi', paidTo: 'Tanvi', category: null, entryType: 'paid_to_person', amount: 500, date: '2025-12-01' }),
];

const ids = (f: Partial<TransactionFilters>) => filterTransactions(LIST, { ...DEFAULT_FILTERS, ...f }, NOW).map((t) => t.id);

describe('filterTransactions', () => {
    it('returns everything with the default filters', () => {
        expect(ids({})).toHaveLength(4);
    });

    it('searches title, payee, category and amount', () => {
        expect(ids({ query: 'uber' })).toEqual(['mon-transport-sms']);
        expect(ids({ query: 'tanvi' })).toEqual(['person']);
        expect(ids({ query: 'shopping' })).toEqual(['lastmonth-shop-ai']);
        expect(ids({ query: '3499' })).toEqual(['lastmonth-shop-ai']);
    });

    it('filters by date range', () => {
        expect(ids({ range: 'Today' })).toEqual(['today-food-manual']);
        expect(ids({ range: 'Week' })).toEqual(['today-food-manual', 'mon-transport-sms']);
        expect(ids({ range: 'Month' })).toEqual(['today-food-manual', 'mon-transport-sms', 'person']);
    });

    it('filters by category', () => {
        expect(ids({ category: 'Transport' })).toEqual(['mon-transport-sms']);
    });

    it('filters by source: SMS covers rule-based and AI capture', () => {
        expect(ids({ source: 'sms' })).toEqual(['mon-transport-sms', 'lastmonth-shop-ai']);
        expect(ids({ source: 'manual' })).toEqual(['today-food-manual', 'person']);
    });

    it('filters by amount range, inclusive, ignoring empty bounds', () => {
        expect(ids({ minAmount: '500', maxAmount: '1200' })).toEqual(['mon-transport-sms', 'person']);
        expect(ids({ minAmount: '1000' })).toEqual(['mon-transport-sms', 'lastmonth-shop-ai']);
        expect(ids({ maxAmount: 'abc' })).toHaveLength(4);
    });

    it('combines filters', () => {
        expect(ids({ range: 'Month', source: 'sms', query: 'uber' })).toEqual(['mon-transport-sms']);
        expect(ids({ monthKey: '2025-11' })).toEqual(['lastmonth-shop-ai']);
    });
});

describe('activeFilterCount', () => {
    it('counts the extra filters (not search or date range)', () => {
        expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
        expect(activeFilterCount({ ...DEFAULT_FILTERS, category: 'Food', source: 'sms', minAmount: '10', maxAmount: '' })).toBe(3);
    });
});
