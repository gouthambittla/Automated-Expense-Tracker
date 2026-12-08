import dayjs from 'dayjs';
import { formatDayDateMonth } from './dateUtils';
import { isSpendingEntry } from './spending';
import { parseTxDate } from './transactionFilters';

export type MonthOption = {
    /** YYYY-MM */
    key: string;
    /** e.g. "Dec 2026" */
    label: string;
    /** e.g. "December 2026" */
    fullLabel: string;
    /** e.g. "Dec" */
    shortLabel: string;
    year: number;
    /** 0-indexed (0 = Jan, 11 = Dec) */
    month: number;
};

export type MonthSummary = {
    monthKey: string;
    totalSpent: number;
    incomeTotal: number;
    spendingCount: number;
    totalCount: number;
    dailyAverage: number;
    topCategory: { category: string; amount: number } | null;
};

export type MonthComparison = {
    primary: MonthSummary;
    compare: MonthSummary;
    delta: number;
    percentChange: number | null;
};

export type DateGroup<T = any> = {
    key: string;
    label: string;
    items: T[];
};

const pad2 = (n: number) => String(n).padStart(2, '0');

export const monthKeyForDate = (d: Date): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;

/** Returns the last `count` calendar months (newest first). */
export const getRecentMonths = (count = 6, now: Date = new Date()): MonthOption[] => {
    const months: MonthOption[] = [];
    for (let i = 0; i < count; i += 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const m = dayjs(d);
        months.push({
            key: monthKeyForDate(d),
            label: m.format('MMM YYYY'),
            fullLabel: m.format('MMMM YYYY'),
            shortLabel: m.format('MMM'),
            year: d.getFullYear(),
            month: d.getMonth(),
        });
    }
    return months;
};

export const monthKeyForTx = (tx: any): string | null => {
    const raw = tx?.date ?? tx?.payment_date ?? tx?.created_at;
    const d = parseTxDate(raw);
    return d ? monthKeyForDate(d) : null;
};

export const filterTransactionsByMonth = <T>(list: T[], monthKey: string | null): T[] => {
    if (!monthKey) return list;
    return list.filter((tx) => monthKeyForTx(tx) === monthKey);
};

const daysInMonthForKey = (monthKey: string, now: Date): number => {
    const [y, m] = monthKey.split('-').map(Number);
    if (!y || !m) return 30;
    if (y === now.getFullYear() && m - 1 === now.getMonth()) {
        return Math.max(1, now.getDate());
    }
    return new Date(y, m, 0).getDate();
};

export const summarizeMonth = (transactions: any[], monthKey: string, now: Date = new Date()): MonthSummary => {
    const items = filterTransactionsByMonth(transactions, monthKey);
    let totalSpent = 0;
    let incomeTotal = 0;
    let spendingCount = 0;
    const byCategory = new Map<string, number>();

    for (const tx of items) {
        const amount = Number(tx?.amount || 0);
        if (!Number.isFinite(amount) || amount <= 0) continue;

        if (!isSpendingEntry(tx)) {
            incomeTotal += amount;
            continue;
        }

        totalSpent += amount;
        spendingCount += 1;
        const cat = String(tx?.category || (tx?.entryType === 'paid_to_person' ? 'Transfers' : 'Other')).trim() || 'Other';
        byCategory.set(cat, (byCategory.get(cat) ?? 0) + amount);
    }

    let topCategory: { category: string; amount: number } | null = null;
    for (const [category, amount] of byCategory.entries()) {
        if (!topCategory || amount > topCategory.amount) {
            topCategory = { category, amount };
        }
    }

    const days = daysInMonthForKey(monthKey, now);
    return {
        monthKey,
        totalSpent,
        incomeTotal,
        spendingCount,
        totalCount: items.length,
        dailyAverage: Math.round(totalSpent / days),
        topCategory,
    };
};

export const compareMonths = (
    transactions: any[],
    primaryMonthKey: string,
    compareMonthKey: string,
    now: Date = new Date(),
): MonthComparison => {
    const primary = summarizeMonth(transactions, primaryMonthKey, now);
    const compare = summarizeMonth(transactions, compareMonthKey, now);
    const delta = primary.totalSpent - compare.totalSpent;
    const percentChange = compare.totalSpent > 0 ? Math.round((delta / compare.totalSpent) * 100) : null;

    return { primary, compare, delta, percentChange };
};

/** Groups transactions by local calendar date (YYYY-MM-DD), sorted newest first. */
export const groupTransactionsByDate = <T>(list: T[]): DateGroup<T>[] => {
    const groups: Record<string, { dateObj: Date | null; items: T[] }> = {};

    for (const item of list) {
        const rawDate = (item as any)?.date;
        const d = parseTxDate(rawDate);
        const key = d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` : String(rawDate || 'unknown');
        if (!groups[key]) groups[key] = { dateObj: d, items: [] };
        groups[key].items.push(item);
    }

    return Object.entries(groups)
        .map(([key, group]) => ({
            key,
            label: group.dateObj ? formatDayDateMonth(group.dateObj) : String((group.items[0] as any)?.date || key),
            items: group.items,
        }))
        .sort((a, b) => {
            if (a.key === 'unknown') return 1;
            if (b.key === 'unknown') return -1;
            return b.key.localeCompare(a.key);
        });
};
