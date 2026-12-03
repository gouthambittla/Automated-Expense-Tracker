/**
 * Expense form shared by the SMS review screen and the edit sheet:
 * prefill, validation, and turning edits into a minimal PATCH body.
 */

export type EntryType = 'expense' | 'income' | 'paid_to_person';

/** What the form edits, as typed (strings straight from the inputs). */
export type ExpenseForm = {
    amount: string;
    title: string;
    entryType: EntryType;
    category: string | null;
    paymentDate: string;
};

/** Validated edits. */
export type ExpenseEdits = {
    amount: number;
    title: string;
    entryType: EntryType;
    category: string | null;
    paymentDate: string;
};

export type ExpenseFormValidation =
    | { ok: true; value: ExpenseEdits }
    | { ok: false; errors: Partial<Record<keyof ExpenseForm, string>> };

export const CATEGORIES = ['Food', 'Transport', 'Shopping', 'Bills', 'Entertainment', 'Other'];

const TITLE_PREFIX = /^(paid to|received from)\s+/i;

/** Payee name, matching the backend's rule key: paidTo, else "Paid to X" / "Received from X". */
export const payeeOf = (tx: { paidTo?: string | null; title?: string | null }): string | null => {
    if (tx.paidTo && tx.paidTo.trim()) return tx.paidTo.trim();
    const title = (tx.title ?? '').trim();
    if (!TITLE_PREFIX.test(title)) return null;
    return title.replace(TITLE_PREFIX, '').trim() || null;
};

const isRealDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(`${value}T00:00:00Z`);
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

const toEntryType = (v: unknown): EntryType =>
    v === 'income' || v === 'paid_to_person' ? v : 'expense';

/** YYYY-MM-DD from an ISO timestamp or date string; '' if unknown. */
export const dateOnly = (value: unknown): string => {
    if (!value) return '';
    const s = String(value);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const d = new Date(s);
    return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

export const formFromStoreItem = (tx: any): ExpenseForm => ({
    amount: tx.amount != null ? String(tx.amount) : '',
    title: tx.entryType === 'paid_to_person' && tx.paidTo ? tx.paidTo : tx.title ?? tx.name ?? '',
    entryType: toEntryType(tx.entryType),
    category: tx.category || 'Other',
    paymentDate: dateOnly(tx.date),
});

export const validateExpenseForm = (form: ExpenseForm): ExpenseFormValidation => {
    const errors: Partial<Record<keyof ExpenseForm, string>> = {};
    const amount = Number(form.amount.replace(/,/g, '').trim());
    if (!form.amount.trim() || !Number.isFinite(amount) || amount <= 0) errors.amount = 'Enter an amount above 0';
    const title = form.title.trim();
    if (!title) errors.title = 'Enter who was paid or what it was for';
    if (!isRealDate(form.paymentDate)) errors.paymentDate = 'Use YYYY-MM-DD';

    if (Object.keys(errors).length) return { ok: false, errors };
    return {
        ok: true,
        value: {
            amount,
            title,
            entryType: form.entryType,
            category: form.entryType === 'expense' ? form.category || 'Other' : null,
            paymentDate: form.paymentDate,
        },
    };
};

/**
 * PATCH body with only what changed. rememberCategory is sent only when the category
 * changed; editing a captured expense marks it as checked by the user.
 */
export const buildExpensePatch = (original: any, edits: ExpenseEdits, rememberCategory: boolean) => {
    const patch: Record<string, unknown> = {};
    const before = formFromStoreItem(original);

    if (edits.entryType !== before.entryType) patch.entryType = edits.entryType;
    if (edits.amount !== Number(original.amount)) patch.amount = edits.amount;
    if (edits.title !== before.title) patch.title = edits.title;
    if (edits.entryType === 'paid_to_person' && (patch.entryType || patch.title)) patch.paidTo = edits.title;
    const beforeCategory = before.entryType === 'expense' ? original.category ?? null : null;
    if ((edits.category ?? null) !== beforeCategory) patch.category = edits.category;
    if (edits.paymentDate !== before.paymentDate) patch.paymentDate = edits.paymentDate;

    if (rememberCategory && 'category' in patch && edits.category) patch.rememberCategory = true;
    if (Object.keys(patch).length && original.isUserVerified === false) patch.isUserVerified = true;
    return patch;
};
