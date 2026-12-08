import {
    compareMonths,
    filterTransactionsByMonth,
    getRecentMonths,
    groupTransactionsByDate,
    summarizeMonth,
} from '../monthAnalytics';

const NOW = new Date(2026, 11, 8, 12, 0, 0); // 2026-12-08

const SAMPLE = [
    { id: '1', amount: 500, date: '2026-12-08', entryType: 'expense', category: 'Food' },
    { id: '2', amount: 1500, date: '2026-12-03', entryType: 'paid_to_person', category: null },
    { id: '3', amount: 5000, date: '2026-12-02', entryType: 'income', category: null },
    { id: '4', amount: 1000, date: '2026-11-20', entryType: 'expense', category: 'Shopping' },
    { id: '5', amount: 600, date: '2026-11-10', entryType: 'expense', category: 'Food' },
];

describe('getRecentMonths', () => {
    it('returns the last 6 calendar months newest first', () => {
        const months = getRecentMonths(6, NOW);
        expect(months.map((m) => m.key)).toEqual([
            '2026-12',
            '2026-11',
            '2026-10',
            '2026-09',
            '2026-08',
            '2026-07',
        ]);
        expect(months[0].shortLabel).toBe('Dec');
        expect(months[5].label).toBe('Jul 2026');
    });
});

describe('filterTransactionsByMonth', () => {
    it('filters to the selected YYYY-MM and passes all when null', () => {
        expect(filterTransactionsByMonth(SAMPLE, '2026-12').map((t) => t.id)).toEqual(['1', '2', '3']);
        expect(filterTransactionsByMonth(SAMPLE, '2026-11').map((t) => t.id)).toEqual(['4', '5']);
        expect(filterTransactionsByMonth(SAMPLE, null)).toHaveLength(5);
    });
});

describe('summarizeMonth and compareMonths', () => {
    it('excludes income from spending totals and computes delta + percentage', () => {
        const dec = summarizeMonth(SAMPLE, '2026-12', NOW);
        expect(dec.totalSpent).toBe(2000);
        expect(dec.incomeTotal).toBe(5000);
        expect(dec.spendingCount).toBe(2);
        expect(dec.totalCount).toBe(3);
        expect(dec.dailyAverage).toBe(250); // 2000 / 8 days elapsed in Dec
        expect(dec.topCategory).toEqual({ category: 'Transfers', amount: 1500 });

        const cmp = compareMonths(SAMPLE, '2026-12', '2026-11', NOW);
        expect(cmp.compare.totalSpent).toBe(1600);
        expect(cmp.delta).toBe(400);
        expect(cmp.percentChange).toBe(25);
    });

    it('returns null percentChange when comparison month has zero spend', () => {
        const cmp = compareMonths(SAMPLE, '2026-12', '2026-10', NOW);
        expect(cmp.delta).toBe(2000);
        expect(cmp.percentChange).toBeNull();
    });
});

describe('groupTransactionsByDate', () => {
    it('groups by YYYY-MM-DD sorted newest first', () => {
        const groups = groupTransactionsByDate(SAMPLE);
        expect(groups.map((g) => g.key)).toEqual(['2026-12-08', '2026-12-03', '2026-12-02', '2026-11-20', '2026-11-10']);
    });
});
