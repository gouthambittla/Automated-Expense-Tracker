import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';

dayjs.extend(customParseFormat);

export type DateRange = 'All' | 'Today' | 'Week' | 'Month';
export type SourceFilter = 'all' | 'manual' | 'sms';

export type TransactionFilters = {
    query: string;
    range: DateRange;
    monthKey?: string | null;
    category: string | null;
    source: SourceFilter;
    /** As typed in the inputs; empty or non-numeric means "no bound". */
    minAmount: string;
    maxAmount: string;
};

export const DEFAULT_FILTERS: TransactionFilters = {
    query: '',
    range: 'All',
    monthKey: null,
    category: null,
    source: 'all',
    minAmount: '',
    maxAmount: '',
};

const DATE_FORMATS = ['YYYY-MM-DD', 'DD-MM-YYYY', 'MM/DD/YYYY', 'YYYY/MM/DD', 'D MMM', 'D MMMM', 'MMM D', 'MMMM D'];

/** Local Date for a stored date (ISO timestamp, YYYY-MM-DD, or older "10 Apr" style), or null. */
export const parseTxDate = (value: unknown): Date | null => {
    if (!value) return null;
    const s = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const [y, m, d] = s.split('-').map(Number);
        return new Date(y, m - 1, d);
    }
    for (const fmt of DATE_FORMATS) {
        const parsed = dayjs(s, fmt, true);
        if (parsed.isValid()) return parsed.toDate();
    }
    const loose = dayjs(s);
    return loose.isValid() ? loose.toDate() : null;
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const inRange = (tx: any, range: DateRange, now: Date) => {
    if (range === 'All') return true;
    const d = parseTxDate(tx.date);
    if (!d) return false;
    const today = startOfDay(now);
    const day = startOfDay(d);
    if (range === 'Today') return day.getTime() === today.getTime();
    if (range === 'Week') {
        const diffDays = (today.getTime() - day.getTime()) / 86_400_000;
        return diffDays >= 0 && diffDays < 7;
    }
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
};

const isSms = (tx: any) => String(tx.sourceType ?? '').startsWith('sms');

const bound = (raw: string): number | null => {
    if (!raw.trim()) return null;
    const n = Number(raw.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
};

const matchesQuery = (tx: any, q: string) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [tx.name, tx.title, tx.paidTo, tx.category, tx.amount != null ? String(tx.amount) : '']
        .some((v) => String(v ?? '').toLowerCase().includes(s));
};

const pad2 = (n: number) => String(n).padStart(2, '0');

const inMonth = (tx: any, monthKey?: string | null) => {
    if (!monthKey) return true;
    const d = parseTxDate(tx.date);
    if (!d) return false;
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}` === monthKey;
};

export const filterTransactions = <T>(list: T[], f: TransactionFilters, now: Date = new Date()): T[] => {
    const min = bound(f.minAmount);
    const max = bound(f.maxAmount);
    return list.filter((tx: any) => {
        if (!inMonth(tx, f.monthKey)) return false;
        if (!matchesQuery(tx, f.query)) return false;
        if (!inRange(tx, f.range, now)) return false;
        if (f.category && tx.category !== f.category) return false;
        if (f.source === 'sms' && !isSms(tx)) return false;
        if (f.source === 'manual' && isSms(tx)) return false;
        const amount = Number(tx.amount);
        if (min !== null && !(amount >= min)) return false;
        if (max !== null && !(amount <= max)) return false;
        return true;
    });
};

/** Number of filters set in the "Filters" panel (search and date range are shown separately). */
export const activeFilterCount = (f: TransactionFilters) =>
    [f.category !== null, f.source !== 'all', bound(f.minAmount) !== null, bound(f.maxAmount) !== null].filter(Boolean).length;
