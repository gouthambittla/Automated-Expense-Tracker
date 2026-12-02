type EntryTypeCarrier = {
    entryType?: string | null;
    entry_type?: string | null;
};

/**
 * True when an entry should count toward spending totals and budgets.
 * Income is excluded; a missing type counts as spending so older data
 * (saved before entry types existed) keeps its current totals.
 */
export const isSpendingEntry = (item: EntryTypeCarrier): boolean => {
    const type = String(item.entryType ?? item.entry_type ?? '').toLowerCase();
    return type !== 'income';
};
