import { CustomHeader } from '@/src/header/CustomHeader'
import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View, ScrollView } from 'react-native'
import { Icon, Searchbar, useTheme } from 'react-native-paper'
import PillSegment from '@/src/styleComponents/PillSegment'
import CustomCard from '@/src/styleComponents/CustomCard'
import { useExpenses } from '@/src/store/useStore'
import CategoryIcon from '@/src/utils/CategoryIcon'
import { formatDayDateMonth } from '@/src/utils/dateUtils'
import dayjs from 'dayjs'
import { useAuth } from '@/src/context/AuthContext'
import { reloadExpenses } from '@/src/utils/reloadExpenses'
import EditExpenseSheet from './components/EditExpenseSheet'
import { CATEGORIES } from '@/src/utils/expenseForm'
import { categoryColorsFor } from '@/src/theme/categoryColors'
import { activeFilterCount, DEFAULT_FILTERS, filterTransactions, type DateRange, type SourceFilter, type TransactionFilters } from '@/src/utils/transactionFilters'
import customParseFormat from 'dayjs/plugin/customParseFormat'

dayjs.extend(customParseFormat)

const Transcations = () => {
    const [filters, setFilters] = useState<TransactionFilters>(DEFAULT_FILTERS)
    const [showFilters, setShowFilters] = useState(false)
    const setFilter = <K extends keyof TransactionFilters>(key: K, value: TransactionFilters[K]) =>
        setFilters((f) => ({ ...f, [key]: value }))
    const extraFilters = activeFilterCount(filters)
    const theme = useTheme()
    const styles = createStyles(theme)

    const expenses = useExpenses() || [];
    const { token } = useAuth()
    const [editing, setEditing] = useState<any | null>(null)

    const normalizeDate = (dStr: string) => {
        if (!dStr) return null;
        const year = new Date().getFullYear();

        // Try formats using dayjs with custom parse formats
        const formats = [
            'D MMM', 'D MMMM', 'MMM D', 'MMMM D', // e.g. 10 Apr, April 10
            'YYYY-MM-DD', 'DD-MM-YYYY', 'MM/DD/YYYY', // common
            'YYYY/MM/DD',
        ];

        for (const fmt of formats) {
            const parsed = dayjs(dStr, fmt, true);
            if (parsed.isValid()) {
                // If year-less format, dayjs will default to current year when parsing with format
                return parsed.toDate();
            }
            // Try with appended year for day/month formats
            if (fmt === 'D MMM' || fmt === 'D MMMM' || fmt === 'MMM D' || fmt === 'MMMM D') {
                const parsedWithYear = dayjs(`${dStr} ${year}`, `${fmt} YYYY`, true);
                if (parsedWithYear.isValid()) return parsedWithYear.toDate();
            }
        }

        // ISO fallback
        const isoTry = dayjs(dStr);
        if (isoTry.isValid()) return isoTry.toDate();

        return null;
    };

    const groupExpensesByDate = (list: any[]) => {
        const groups: Record<string, any[]> = {};
        for (const item of list) {
            const d = normalizeDate(item.date);
            const key = d ? d.toISOString().slice(0, 10) : (item.date || 'unknown');
            if (!groups[key]) groups[key] = [];
            groups[key].push(item);
        }

        // Convert to array sorted by date desc
        const result = Object.keys(groups).map(key => {
            const sample = groups[key][0];
            let dateObj: Date | null = null;
            if (key === 'unknown') dateObj = null;
            else {
                // key might already be ISO (YYYY-MM-DD) or original date string
                const isoTry = new Date(key + 'T00:00:00');
                if (!isNaN(isoTry.getTime())) dateObj = isoTry;
                else {
                    const norm = normalizeDate(key);
                    dateObj = norm;
                }
            }

            const label = dateObj
                ? formatDayDateMonth(dateObj)
                : String(sample.date || key);
            return { key, label, items: groups[key] };
        });

        result.sort((a, b) => {
            if (a.key === 'unknown') return 1;
            if (b.key === 'unknown') return -1;
            return new Date(b.key).getTime() - new Date(a.key).getTime();
        });

        return result;
    };

    const filtered = filterTransactions(expenses, filters);

    const grouped = groupExpensesByDate(filtered);

    return (
        <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 90 }}>
            <CustomHeader>
                <View>
                    <Text style={styles.headerText}>Transactions</Text>
                    <Searchbar
                        style={styles.searchBar}
                        placeholder="Search transactions..."
                        onChangeText={(v) => setFilter('query', v)}
                        value={filters.query}
                        icon="magnify"
                    />
                </View>
            </CustomHeader>

            <View style={styles.filterContainer}>
                <PillSegment
                    value={filters.range}
                    onChange={(v) => setFilter('range', v as DateRange)}
                    options={[
                        { value: 'All', label: 'All' },
                        { value: 'Today', label: 'Today' },
                        { value: 'Week', label: 'Week' },
                        { value: 'Month', label: 'Month' },
                    ]}
                />
                <View style={styles.filterBar}>
                    <Pressable
                        onPress={() => setShowFilters((s) => !s)}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: showFilters }}
                        style={[styles.filterToggle, { borderColor: extraFilters ? theme.colors.primary : theme.colors.outline }]}
                    >
                        <Icon source="filter-variant" size={18} color={extraFilters ? theme.colors.primary : theme.colors.onSurface} />
                        <Text style={{ color: extraFilters ? theme.colors.primary : theme.colors.onSurface, fontWeight: '600' }}>
                            {extraFilters ? `Filters (${extraFilters})` : 'Filters'}
                        </Text>
                    </Pressable>
                    {extraFilters > 0 && (
                        <Pressable
                            onPress={() => setFilters((f) => ({ ...DEFAULT_FILTERS, query: f.query, range: f.range }))}
                            accessibilityRole="button"
                            style={styles.clearButton}
                        >
                            <Text style={{ color: theme.colors.primary, fontWeight: '600' }}>Clear</Text>
                        </Pressable>
                    )}
                    <Text style={[styles.resultCount, { color: theme.colors.onSurfaceVariant }]}>
                        {filtered.length} {filtered.length === 1 ? 'result' : 'results'}
                    </Text>
                </View>

                {showFilters && (
                    <View style={[styles.panel, { backgroundColor: theme.colors.surface }]}>
                        <Text style={styles.panelLabel}>Category</Text>
                        <View style={styles.chips}>
                            {CATEGORIES.map((c) => {
                                const selected = filters.category === c
                                const colors = categoryColorsFor(c)
                                return (
                                    <Pressable
                                        key={c}
                                        onPress={() => setFilter('category', selected ? null : c)}
                                        accessibilityRole="button"
                                        accessibilityState={{ selected }}
                                        style={[styles.chip, { backgroundColor: selected ? colors.bg : 'transparent', borderColor: selected ? colors.fg : theme.colors.outline }]}
                                    >
                                        <Text style={{ color: selected ? colors.fg : theme.colors.onSurface, fontWeight: selected ? '700' : '500' }}>{c}</Text>
                                    </Pressable>
                                )
                            })}
                        </View>

                        <Text style={styles.panelLabel}>Source</Text>
                        <PillSegment
                            value={filters.source}
                            onChange={(v) => setFilter('source', v as SourceFilter)}
                            options={[
                                { value: 'all', label: 'All' },
                                { value: 'manual', label: 'Added by me' },
                                { value: 'sms', label: 'From SMS' },
                            ]}
                        />

                        <Text style={styles.panelLabel}>Amount (₹)</Text>
                        <View style={styles.amountRow}>
                            <TextInput
                                style={[styles.amountInput, { borderColor: theme.colors.outline, color: theme.colors.onSurface }]}
                                value={filters.minAmount}
                                onChangeText={(v) => setFilter('minAmount', v)}
                                placeholder="Min"
                                placeholderTextColor={theme.colors.onSurfaceVariant}
                                keyboardType="decimal-pad"
                                accessibilityLabel="Minimum amount"
                            />
                            <Text style={{ color: theme.colors.onSurfaceVariant }}>to</Text>
                            <TextInput
                                style={[styles.amountInput, { borderColor: theme.colors.outline, color: theme.colors.onSurface }]}
                                value={filters.maxAmount}
                                onChangeText={(v) => setFilter('maxAmount', v)}
                                placeholder="Max"
                                placeholderTextColor={theme.colors.onSurfaceVariant}
                                keyboardType="decimal-pad"
                                accessibilityLabel="Maximum amount"
                            />
                        </View>
                    </View>
                )}
            </View>
            <View style={styles.content}>
                {grouped.length === 0 ? (
                    <Text style={styles.dateText}>
                        {expenses.length === 0 ? 'No transactions yet' : 'No transactions match these filters'}
                    </Text>
                ) : (
                    grouped.map((g) => (
                        <View key={g.key} style={{ marginBottom: 12 }}>
                            <Text style={styles.dateText}>{g.label}</Text>
                            <CustomCard style={{ marginBottom: 12, elevation: 0, shadowOpacity: 0 }} contentStyle={{ paddingHorizontal: 12 }}>
                                {g.items.map((tx: any) => (
                                    <Pressable
                                        key={String(tx.id)}
                                        onPress={() => setEditing(tx)}
                                        accessibilityRole="button"
                                        accessibilityHint="Edit or delete this expense"
                                        style={({ pressed }) => ({ paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}
                                    >
                                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                            <CategoryIcon category={tx.category} entryType={tx.entryType} merchant={tx.name} size={24} bgColor={tx.iconBgColor} />

                                            <View style={{ flex: 1, marginLeft: 12 }}>
                                                <Text style={{ color: theme.colors.onSurface, fontWeight: '600' }}>
                                                    {tx.name}
                                                </Text>
                                                <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: 12 }}>
                                                    {tx.category}
                                                </Text>
                                            </View>

                                            <View style={{ alignItems: 'flex-end' }}>
                                                <Text style={{ color: theme.colors.onSurface, fontWeight: '600' }}>
                                                    ₹{tx.amount}
                                                </Text>
                                                <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: 12 }}>
                                                    {formatDayDateMonth(tx.date)}
                                                </Text>
                                            </View>
                                        </View>
                                    </Pressable>
                                ))}
                            </CustomCard>
                        </View>
                    ))
                )}
            </View>
            <EditExpenseSheet
                expense={editing}
                onClose={() => setEditing(null)}
                onPastUpdated={() => { if (token) reloadExpenses(token).catch(() => undefined) }}
            />
        </ScrollView>
    )
}

export default Transcations

const createStyles = (theme: any) =>
    StyleSheet.create({
        container: {
            flex: 1,
            backgroundColor: theme.colors.background,
        },
        headerText: {
            fontSize: 28,
            fontWeight: '700',
            color: theme.colors.onPrimary,
            marginBottom: 16,
        },
        searchBar: {
            backgroundColor: theme.colors.secondaryContainer,
            borderRadius: 28,
            elevation: 0,
        },
        filterContainer: {
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: 10,
            backgroundColor: theme.colors.background,
        },
        filterBar: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            marginTop: 12,
        },
        filterToggle: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            borderWidth: 1,
            borderRadius: 18,
            paddingHorizontal: 14,
            minHeight: 36,
        },
        clearButton: {
            minHeight: 36,
            justifyContent: 'center',
            paddingHorizontal: 4,
        },
        resultCount: {
            marginLeft: 'auto',
            fontSize: 13,
        },
        panel: {
            marginTop: 12,
            borderRadius: 14,
            padding: 14,
        },
        panelLabel: {
            fontSize: 13,
            fontWeight: '600',
            color: theme.colors.onSurfaceVariant,
            marginTop: 8,
            marginBottom: 8,
        },
        chips: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
        },
        chip: {
            borderWidth: 1,
            borderRadius: 18,
            paddingHorizontal: 14,
            paddingVertical: 8,
            minHeight: 36,
            justifyContent: 'center',
        },
        amountRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
        },
        amountInput: {
            flex: 1,
            borderWidth: 1,
            borderRadius: 10,
            paddingHorizontal: 12,
            minHeight: 44,
            fontSize: 16,
        },
        content: {
            flex: 1,
            paddingHorizontal: 16,
            paddingVertical: 16,
        },
        iconContainer: {
            padding: 15,
            borderRadius: 28,
        },
        dateText: {
            fontSize: 14,
            fontWeight: '500',
            color: theme.colors.onSurfaceVariant,
            marginBottom: 12,
        },
    })
