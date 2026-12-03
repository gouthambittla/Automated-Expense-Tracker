import { pickIconName } from '@/src/utils/CategoryIcon';

/** Backend expense row → the item shape the Zustand store and the screens use. */
export const mapExpenseToStoreItem = (e: any, idx = 0, iconBg?: string) => ({
    id: e.id ?? idx,
    name: e.title || e.category || e.paid_to || e.payment_for || 'Expense',
    category: e.category || e.payment_for || '',
    amount: e.amount ?? e.value ?? 0,
    date: e.payment_date || e.paymentDate || e.created_at,
    icon: pickIconName(e.category, e.entry_type),
    entryType: e.entry_type,
    // Kept for editing: the raw title, payee, origin and whether the user checked it.
    title: e.title ?? null,
    paidTo: e.paid_to ?? null,
    sourceType: e.source_type ?? null,
    isUserVerified: e.is_user_verified ?? null,
    iconBgColor: iconBg,
});
