import { useAuth } from '@/src/context/AuthContext';
import { useSnackbar } from '@/src/context/SnackbarContext';
import { CustomHeader } from '@/src/header/CustomHeader';
import { getExpensesRequest } from '@/src/services/expenseAPI';
import { runCatchUp } from '@/src/sms/catchUp';
import { syncPending } from '@/src/sms/sync';
import { useExpenses, useGetUser, useSetExpenses } from '@/src/store/useStore';
import CustomCard from '@/src/styleComponents/CustomCard';
import ErrorStateView from '@/src/styleComponents/ErrorStateView';
import PillSegment from '@/src/styleComponents/PillSegment';
import { categoryColorsFor } from '@/src/theme/categoryColors';
import CategoryIcon from '@/src/utils/CategoryIcon';
import { friendlyErrorMessage } from '@/src/utils/errorMessage';
import { CATEGORIES } from '@/src/utils/expenseForm';
import { mapExpenseToStoreItem } from '@/src/utils/mapExpense';
import {
    compareMonths,
    getRecentMonths,
    groupTransactionsByDate,
} from '@/src/utils/monthAnalytics';
import { reloadExpenses } from '@/src/utils/reloadExpenses';
import {
    activeFilterCount,
    DEFAULT_FILTERS,
    filterTransactions,
    type DateRange,
    type SourceFilter,
    type TransactionFilters,
} from '@/src/utils/transactionFilters';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Icon, Searchbar, useTheme } from 'react-native-paper';
import EditExpenseSheet from './components/EditExpenseSheet';
import ReviewQueueCard from './components/ReviewQueueCard';

const subtitleForTx = (tx: any): string => {
    const base =
        tx.category ||
        (tx.entryType === 'income'
            ? 'Income'
            : tx.entryType === 'paid_to_person'
                ? 'Transfer'
                : 'Expense');
    const isSms = String(tx.sourceType ?? '').startsWith('sms');
    return isSms ? `${base} • SMS` : base;
};

const Home = () => {
    const theme = useTheme();
    const user = useGetUser();
    const name = user?.name ?? '';
    const { token } = useAuth();
    const { showSnackbar } = useSnackbar();

    const transactions = useExpenses();
    const setTransactions = useSetExpenses();
    const [refreshing, setRefreshing] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const months = useMemo(() => getRecentMonths(6), []);
    const currentMonthKey = months[0].key;
    const [selectedMonthKey, setSelectedMonthKey] = useState<string>(currentMonthKey);

    const [filters, setFilters] = useState<TransactionFilters>(DEFAULT_FILTERS);
    const [showFilters, setShowFilters] = useState(false);
    const [editing, setEditing] = useState<any | null>(null);

    const setFilter = <K extends keyof TransactionFilters>(key: K, value: TransactionFilters[K]) =>
        setFilters((f) => ({ ...f, [key]: value }));

    const selectedMonthIndex = Math.max(0, months.findIndex((m) => m.key === selectedMonthKey));
    const selectedMonth = months[selectedMonthIndex] ?? months[0];
    const compareMonth = months[selectedMonthIndex + 1] ?? months[selectedMonthIndex - 1] ?? months[0];
    const isCurrentMonth = selectedMonth.key === currentMonthKey;

    const handleSelectMonth = (monthKey: string) => {
        setSelectedMonthKey(monthKey);
        if (monthKey !== currentMonthKey && filters.range !== 'All') {
            setFilter('range', 'All');
        }
    };

    const loadTransactions = useCallback(async () => {
        if (!token) return;
        const data = await getExpensesRequest(token);
        const expenses = data.expenses || [];
        const mapped = expenses.map((e: any, idx: number) => mapExpenseToStoreItem(e, idx));
        const byId = new Map<string, any>();
        for (const m of mapped) {
            byId.set(String(m.id), m);
        }
        setTransactions(Array.from(byId.values()));
    }, [token, setTransactions]);

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        const run = async () => {
            setLoadError(null);
            try {
                await loadTransactions();
            } catch (err: any) {
                if (!cancelled) {
                    const msg = friendlyErrorMessage(err, 'Failed to load expenses.');
                    setLoadError(msg);
                    showSnackbar(msg, { variant: 'error' });
                }
            }
        };
        run();
        return () => {
            cancelled = true;
        };
    }, [token, loadTransactions, showSnackbar]);

    const onRefresh = useCallback(async () => {
        if (!token) return;
        setRefreshing(true);
        try {
            await runCatchUp().catch(() => undefined);
            await syncPending().catch(() => undefined);
            await loadTransactions();
            setLoadError(null);
        } catch (err: any) {
            const msg = friendlyErrorMessage(err, 'Failed to refresh expenses.');
            setLoadError(msg);
            showSnackbar(msg, { variant: 'error', actionLabel: 'Retry', onAction: () => void loadTransactions().catch(() => undefined) });
        } finally {
            setRefreshing(false);
        }
    }, [token, loadTransactions, showSnackbar]);

    const comparison = useMemo(
        () => compareMonths(transactions, selectedMonth.key, compareMonth.key),
        [transactions, selectedMonth.key, compareMonth.key],
    );

    const monthSpend = comparison.primary.totalSpent;

    const activeFilters = useMemo(
        () => ({ ...filters, monthKey: selectedMonth.key }),
        [filters, selectedMonth.key],
    );
    const filteredTransactions = useMemo(
        () => filterTransactions(transactions, activeFilters),
        [transactions, activeFilters],
    );
    const groupedTransactions = useMemo(
        () => groupTransactionsByDate(filteredTransactions),
        [filteredTransactions],
    );
    const extraFilters = activeFilterCount(filters) + (filters.range !== 'All' ? 1 : 0);

    const deltaAbs = Math.abs(comparison.delta).toLocaleString('en-IN');
    const heroDeltaText =
        comparison.delta === 0
            ? `Same as ${compareMonth.shortLabel}`
            : `${comparison.delta > 0 ? '↑' : '↓'} ₹${deltaAbs}${
                comparison.percentChange !== null ? ` (${Math.abs(comparison.percentChange)}%)` : ''
            } vs ${compareMonth.shortLabel}`;

    return (
        <ScrollView
            style={{ flex: 1, backgroundColor: theme.colors.background }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary} />}
        >
            <CustomHeader>
                <View style={styles.topRow}>
                    <View style={styles.titleBlock}>
                        <Text style={[styles.titleText, { color: theme.colors.onPrimary }]}>
                            Hi, {name}!
                        </Text>
                        <Text style={[styles.subtitleText, { color: theme.colors.onPrimary }]}>
                            Track Your Finance Goals
                        </Text>
                    </View>
                </View>

                <View style={styles.balanceSection}>
                    <Text style={[styles.balanceLabel, { color: theme.colors.onPrimary }]}>
                        {isCurrentMonth ? 'Spent this month' : `Spent in ${selectedMonth.fullLabel}`}
                    </Text>
                    <Text style={[styles.amountText, { color: theme.colors.onPrimary }]}>
                        ₹{monthSpend.toLocaleString('en-IN')}
                    </Text>
                    <View style={styles.heroDeltaPill}>
                        <Text style={[styles.heroDeltaText, { color: theme.colors.onPrimary }]}>
                            {heroDeltaText}
                        </Text>
                    </View>
                </View>
            </CustomHeader>

            <View style={styles.mainContent}>
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.monthStrip}
                >
                    {months.map((m) => {
                        const selected = m.key === selectedMonth.key;
                        return (
                            <Pressable
                                key={m.key}
                                onPress={() => handleSelectMonth(m.key)}
                                accessibilityRole="button"
                                accessibilityState={{ selected }}
                                style={[
                                    styles.monthChip,
                                    {
                                        backgroundColor: selected ? theme.colors.primary : theme.colors.surface,
                                        borderColor: selected ? theme.colors.primary : theme.colors.outline,
                                    },
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.monthChipText,
                                        { color: selected ? theme.colors.onPrimary : theme.colors.onSurface },
                                    ]}
                                >
                                    {m.label}
                                </Text>
                            </Pressable>
                        );
                    })}
                </ScrollView>

                <ReviewQueueCard />

                <View style={styles.txSectionHeader}>
                    <View style={styles.txTitleRow}>
                        <Text style={[styles.txTitle, { color: theme.colors.onSurface }]}>Transactions</Text>
                        <View style={[styles.countBadge, { backgroundColor: theme.colors.secondaryContainer }]}>
                            <Text style={[styles.countBadgeText, { color: theme.colors.onSecondaryContainer }]}>
                                {filteredTransactions.length}
                            </Text>
                        </View>
                    </View>

                    <View style={styles.txActions}>
                        {extraFilters > 0 && (
                            <Pressable
                                onPress={() => setFilters((f) => ({ ...DEFAULT_FILTERS, query: f.query }))}
                                accessibilityRole="button"
                                style={styles.clearBtn}
                            >
                                <Text style={{ color: theme.colors.primary, fontWeight: '600', fontSize: 13 }}>Clear</Text>
                            </Pressable>
                        )}
                        <Pressable
                            onPress={() => setShowFilters((s) => !s)}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: showFilters }}
                            style={[
                                styles.filterToggle,
                                {
                                    borderColor: extraFilters ? theme.colors.primary : theme.colors.outline,
                                    backgroundColor: theme.colors.surface,
                                },
                            ]}
                        >
                            <Icon
                                source="filter-variant"
                                size={17}
                                color={extraFilters ? theme.colors.primary : theme.colors.onSurface}
                            />
                            <Text
                                style={{
                                    color: extraFilters ? theme.colors.primary : theme.colors.onSurface,
                                    fontWeight: '600',
                                    fontSize: 13,
                                }}
                            >
                                {extraFilters ? `Filters (${extraFilters})` : 'Filters'}
                            </Text>
                        </Pressable>
                    </View>
                </View>

                <Searchbar
                    style={[styles.searchBar, { backgroundColor: theme.colors.surface }]}
                    inputStyle={styles.searchInput}
                    placeholder={`Search in ${selectedMonth.label}...`}
                    onChangeText={(v) => setFilter('query', v)}
                    value={filters.query}
                    icon="magnify"
                />

                {showFilters && (
                    <View style={[styles.filterPanel, { backgroundColor: theme.colors.surface }]}>
                        {isCurrentMonth && (
                            <>
                                <Text style={[styles.panelLabel, { color: theme.colors.onSurfaceVariant }]}>Period</Text>
                                <PillSegment
                                    value={filters.range}
                                    onChange={(v) => setFilter('range', v as DateRange)}
                                    options={[
                                        { value: 'All', label: 'Full Month' },
                                        { value: 'Today', label: 'Today' },
                                        { value: 'Week', label: 'Last 7d' },
                                    ]}
                                />
                            </>
                        )}

                        <Text style={[styles.panelLabel, { color: theme.colors.onSurfaceVariant }]}>Category</Text>
                        <View style={styles.chips}>
                            {CATEGORIES.map((c) => {
                                const selected = filters.category === c;
                                const colors = categoryColorsFor(c);
                                return (
                                    <Pressable
                                        key={c}
                                        onPress={() => setFilter('category', selected ? null : c)}
                                        accessibilityRole="button"
                                        accessibilityState={{ selected }}
                                        style={[
                                            styles.chip,
                                            {
                                                backgroundColor: selected ? colors.bg : 'transparent',
                                                borderColor: selected ? colors.fg : theme.colors.outline,
                                            },
                                        ]}
                                    >
                                        <Text
                                            style={{
                                                color: selected ? colors.fg : theme.colors.onSurface,
                                                fontWeight: selected ? '700' : '500',
                                                fontSize: 13,
                                            }}
                                        >
                                            {c}
                                        </Text>
                                    </Pressable>
                                );
                            })}
                        </View>

                        <Text style={[styles.panelLabel, { color: theme.colors.onSurfaceVariant }]}>Source</Text>
                        <PillSegment
                            value={filters.source}
                            onChange={(v) => setFilter('source', v as SourceFilter)}
                            options={[
                                { value: 'all', label: 'All' },
                                { value: 'manual', label: 'Added by me' },
                                { value: 'sms', label: 'From SMS' },
                            ]}
                        />

                        <Text style={[styles.panelLabel, { color: theme.colors.onSurfaceVariant }]}>Amount (₹)</Text>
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

                {loadError && transactions.length === 0 ? (
                    <ErrorStateView
                        title="Couldn't load transactions"
                        message={loadError}
                        onRetry={onRefresh}
                        retrying={refreshing}
                    />
                ) : groupedTransactions.length === 0 ? (
                    <CustomCard style={styles.emptyCard}>
                        <Text style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', fontSize: 14 }}>
                            {filters.query || extraFilters > 0
                                ? `No transactions match your filters in ${selectedMonth.label}.`
                                : `No transactions recorded in ${selectedMonth.fullLabel}.`}
                        </Text>
                    </CustomCard>
                ) : (
                    groupedTransactions.map((g) => (
                        <View key={g.key} style={styles.dateGroup}>
                            <Text style={[styles.dateText, { color: theme.colors.onSurfaceVariant }]}>{g.label}</Text>
                            <CustomCard style={styles.txGroupCard} contentStyle={{ paddingHorizontal: 14, paddingVertical: 6 }}>
                                {g.items.map((tx: any, idx: number) => {
                                    const isIncome = String(tx.entryType ?? '').toLowerCase() === 'income';
                                    return (
                                        <Pressable
                                            key={String(tx.id)}
                                            onPress={() => setEditing(tx)}
                                            accessibilityRole="button"
                                            accessibilityHint="Edit or delete this transaction"
                                            style={({ pressed }) => [
                                                styles.txRow,
                                                idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E5E7EB' },
                                                { opacity: pressed ? 0.6 : 1 },
                                            ]}
                                        >
                                            <CategoryIcon
                                                category={tx.category}
                                                entryType={tx.entryType}
                                                merchant={tx.name}
                                                size={22}
                                                bgColor={tx.iconBgColor}
                                            />
                                            <View style={styles.txInfo}>
                                                <Text style={[styles.txName, { color: theme.colors.onSurface }]} numberOfLines={1}>
                                                    {tx.name}
                                                </Text>
                                                <Text style={[styles.txMeta, { color: theme.colors.onSurfaceVariant }]} numberOfLines={1}>
                                                    {subtitleForTx(tx)}
                                                </Text>
                                            </View>
                                            <Text
                                                style={[
                                                    styles.txAmount,
                                                    { color: isIncome ? '#16A34A' : '#DC2626' },
                                                ]}
                                            >
                                                {isIncome ? '+' : '-'}₹{Number(tx.amount || 0).toLocaleString('en-IN')}
                                            </Text>
                                        </Pressable>
                                    );
                                })}
                            </CustomCard>
                        </View>
                    ))
                )}
            </View>

            <EditExpenseSheet
                expense={editing}
                onClose={() => setEditing(null)}
                onPastUpdated={() => {
                    if (token) {
                        reloadExpenses(token).catch((err) => {
                            showSnackbar(friendlyErrorMessage(err, 'Could not refresh updated transactions.'), { variant: 'error' });
                        });
                    }
                }}
            />
        </ScrollView>
    );
};

export default Home;

const styles = StyleSheet.create({
    topRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    titleBlock: {
        flex: 1,
    },
    titleText: {
        fontWeight: '700',
        fontSize: 16,
    },
    subtitleText: {
        marginTop: 4,
        opacity: 0.85,
        fontSize: 12,
    },
    balanceSection: {
        marginTop: 24,
    },
    balanceLabel: {
        opacity: 0.9,
        fontSize: 14,
    },
    amountText: {
        marginTop: 6,
        fontSize: 42,
        fontWeight: '800',
        letterSpacing: 0.4,
    },
    heroDeltaPill: {
        alignSelf: 'flex-start',
        marginTop: 10,
        paddingHorizontal: 12,
        paddingVertical: 5,
        borderRadius: 14,
        backgroundColor: 'rgba(255, 255, 255, 0.18)',
    },
    heroDeltaText: {
        fontSize: 12,
        fontWeight: '600',
    },
    mainContent: {
        padding: 16,
        paddingBottom: 110,
        gap: 12,
    },
    monthStrip: {
        gap: 8,
        paddingVertical: 2,
    },
    monthChip: {
        borderWidth: 1,
        borderRadius: 20,
        paddingHorizontal: 14,
        paddingVertical: 8,
    },
    monthChipText: {
        fontSize: 13,
        fontWeight: '600',
    },
    banner: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        padding: 12,
        borderRadius: 12,
        gap: 12,
    },
    bannerContent: {
        flex: 1,
        gap: 4,
    },
    bannerTitle: {
        fontWeight: '700',
        fontSize: 14,
        lineHeight: 20,
    },
    bannerMessage: {
        fontSize: 12,
        lineHeight: 18,
    },
    txSectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 8,
    },
    txTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    txTitle: {
        fontSize: 20,
        fontWeight: '700',
    },
    countBadge: {
        borderRadius: 12,
        paddingHorizontal: 8,
        paddingVertical: 2,
    },
    countBadgeText: {
        fontSize: 12,
        fontWeight: '700',
    },
    txActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    clearBtn: {
        paddingHorizontal: 4,
        paddingVertical: 6,
    },
    filterToggle: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderWidth: 1,
        borderRadius: 18,
        paddingHorizontal: 12,
        minHeight: 34,
    },
    searchBar: {
        borderRadius: 14,
        elevation: 0,
        height: 46,
    },
    searchInput: {
        minHeight: 0,
        fontSize: 14,
    },
    filterPanel: {
        borderRadius: 16,
        padding: 14,
        gap: 4,
    },
    panelLabel: {
        fontSize: 12,
        fontWeight: '600',
        marginTop: 8,
        marginBottom: 6,
    },
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    chip: {
        borderWidth: 1,
        borderRadius: 16,
        paddingHorizontal: 12,
        paddingVertical: 6,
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
        minHeight: 42,
        fontSize: 15,
    },
    emptyCard: {
        paddingVertical: 12,
    },
    dateGroup: {
        gap: 6,
    },
    dateText: {
        fontSize: 13,
        fontWeight: '600',
        marginLeft: 4,
    },
    txGroupCard: {
        elevation: 0,
        shadowOpacity: 0,
    },
    txRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        gap: 12,
    },
    txInfo: {
        flex: 1,
        gap: 2,
    },
    txName: {
        fontSize: 14,
        fontWeight: '600',
    },
    txMeta: {
        fontSize: 12,
    },
    txAmount: {
        fontSize: 14,
        fontWeight: '700',
    },
});
