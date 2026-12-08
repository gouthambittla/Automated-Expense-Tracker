import { CustomHeader } from '@/src/header/CustomHeader'
import CustomCard from '@/src/styleComponents/CustomCard'
import PillSegment from '@/src/styleComponents/PillSegment'
import { useExpenses, useGetUser } from '@/src/store/useStore'
import { compareMonths, getRecentMonths } from '@/src/utils/monthAnalytics'
import { isSpendingEntry } from '@/src/utils/spending'
import { Ionicons } from '@expo/vector-icons'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import dayjs from 'dayjs'
import React, { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTheme } from 'react-native-paper'
import MonthComparisonCard from './components/MonthComparisonCard'
import SpendingBreakdownChart from './components/SpendingBreakdownChart'
import SpendingCard from './components/SpendingCard'
import WeeklyTrendChart from './components/WeeklyTrendChart'

const getExpenseAmount = (expense: any) => {
    const rawAmount = expense.amount ?? expense.value ?? expense.total ?? 0

    if (typeof rawAmount === 'number') {
        return Number.isFinite(rawAmount) ? rawAmount : 0
    }

    if (typeof rawAmount === 'string') {
        const normalizedAmount = rawAmount.replace(/[^\d.-]/g, '')
        const parsedAmount = Number(normalizedAmount)
        return Number.isFinite(parsedAmount) ? parsedAmount : 0
    }

    return 0
}

const getExpenseDate = (expense: any) => expense.date ?? expense.payment_date ?? expense.created_at ?? expense.updated_at

const Analytics = () => {
    const theme = useTheme()
    const user = useGetUser()
    const [selectedFilter, setSelectedFilter] = useState('Month')
    const allExpenses = useExpenses()

    const months = useMemo(() => getRecentMonths(6), [])
    const currentMonthKey = months[0].key
    const [selectedMonthKey, setSelectedMonthKey] = useState<string>(currentMonthKey)
    const [compareMonthKey, setCompareMonthKey] = useState<string>(months[1].key)

    const selectedMonthIndex = Math.max(0, months.findIndex((m) => m.key === selectedMonthKey))
    const selectedMonth = months[selectedMonthIndex] ?? months[0]
    const compareMonth =
        months.find((m) => m.key === compareMonthKey && m.key !== selectedMonth.key) ??
        months[selectedMonthIndex + 1] ??
        months[0]
    const isCurrentMonth = selectedMonth.key === currentMonthKey

    const handleSelectMonth = (monthKey: string) => {
        setSelectedMonthKey(monthKey)
        if (monthKey === compareMonthKey) {
            const idx = months.findIndex((m) => m.key === monthKey)
            const fallback = months[idx + 1] ?? months[0]
            if (fallback) setCompareMonthKey(fallback.key)
        }
    }

    const filteredExpenses = useMemo(() => {
        const now = dayjs()
        return allExpenses.filter((expense: any) => {
            if (!isSpendingEntry(expense)) return false

            const expenseDateValue = getExpenseDate(expense)
            if (!expenseDateValue) return false

            const expenseDate = dayjs(expenseDateValue)
            if (!expenseDate.isValid()) return false

            switch (selectedFilter) {
                case 'Today':
                    return expenseDate.isSame(now, 'day')
                case 'Week':
                    return expenseDate.isSame(now, 'week')
                case 'Month':
                    return expenseDate.format('YYYY-MM') === selectedMonth.key
                default:
                    return true
            }
        })
    }, [allExpenses, selectedFilter, selectedMonth.key])

    const totalSpent = useMemo(
        () => filteredExpenses.reduce((sum: number, expense: any) => sum + getExpenseAmount(expense), 0),
        [filteredExpenses],
    )

    const todaySum = useMemo(() => {
        const now = dayjs()
        return allExpenses.reduce((sum: number, expense: any) => {
            if (!isSpendingEntry(expense)) return sum
            const rawDate = getExpenseDate(expense)
            if (!rawDate) return sum
            const d = dayjs(rawDate)
            if (!d.isValid() || !d.isSame(now, 'day')) return sum
            return sum + getExpenseAmount(expense)
        }, 0)
    }, [allExpenses])

    const monthComparison = useMemo(
        () => compareMonths(allExpenses, selectedMonth.key, compareMonth.key),
        [allExpenses, selectedMonth.key, compareMonth.key],
    )

    const activeMonthSpend = monthComparison.primary.totalSpent
    const monthlyBudget = Number(user?.monthly_budget ?? user?.monthlyBudget ?? 0) || 0
    const dailyBudget = Number(user?.daily_budget ?? user?.dailyBudget ?? 0) || 0
    const isMonthlyThresholdExceeded = monthlyBudget > 0 && activeMonthSpend > monthlyBudget
    const isDailyThresholdExceeded = isCurrentMonth && dailyBudget > 0 && todaySum > dailyBudget

    const previousSpent = useMemo(() => {
        if (selectedFilter === 'Month') return monthComparison.compare.totalSpent
        const now = dayjs()
        const unit = selectedFilter === 'Today' ? 'day' : 'week'
        const prev = now.subtract(1, unit)
        return allExpenses.reduce((sum: number, expense: any) => {
            if (!isSpendingEntry(expense)) return sum
            const rawDate = getExpenseDate(expense)
            if (!rawDate) return sum
            const d = dayjs(rawDate)
            if (!d.isValid() || !d.isSame(prev, unit)) return sum
            return sum + getExpenseAmount(expense)
        }, 0)
    }, [allExpenses, selectedFilter, monthComparison.compare.totalSpent])

    const delta = totalSpent - previousSpent
    const pct = previousSpent > 0 ? Math.abs(Math.round((delta / previousSpent) * 100)) : null
    const periodLabel =
        selectedFilter === 'Today'
            ? 'yesterday'
            : selectedFilter === 'Week'
                ? 'last week'
                : compareMonth.label
    const isUp = delta > 0
    const isDown = delta < 0

    return (
        <ScrollView style={{ flex: 1, backgroundColor: theme.colors.background }}>
            <CustomHeader>
                <View style={styles.headerContent}>
                    <Text style={[styles.headerText, { color: theme.colors.onPrimary }]}>
                        Analytics
                    </Text>
                    <View style={styles.filterSection}>
                        <PillSegment
                            value={selectedFilter}
                            onChange={setSelectedFilter}
                            options={[
                                { value: 'Today', label: 'Today' },
                                { value: 'Week', label: 'Week' },
                                { value: 'Month', label: 'Month' },
                            ]}
                        />
                    </View>
                </View>
            </CustomHeader>

            <View style={styles.mainContent}>
                {selectedFilter === 'Month' && (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.monthStrip}
                    >
                        {months.map((m) => {
                            const selected = m.key === selectedMonth.key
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
                            )
                        })}
                    </ScrollView>
                )}

                <CustomCard>
                    <View>
                        <Text style={[styles.cardTitle, { color: theme.colors.onSurfaceVariant }]}>
                            {selectedFilter === 'Month' ? `Total Spent (${selectedMonth.fullLabel})` : `Total Spent ${selectedFilter}`}
                        </Text>
                        <View style={styles.amountRow}>
                            <Text style={[styles.amount, { color: theme.colors.onSurface }]}>
                                ₹{totalSpent.toLocaleString('en-IN')}
                            </Text>
                            {pct !== null && (
                                <View
                                    style={[
                                        styles.percentageBadge,
                                        { backgroundColor: isUp ? theme.colors.error : isDown ? '#16A34A' : theme.colors.surfaceVariant },
                                    ]}
                                >
                                    <Ionicons
                                        name={isUp ? 'trending-up' : isDown ? 'trending-down' : 'remove'}
                                        size={14}
                                        color={isUp || isDown ? '#FFFFFF' : theme.colors.onSurfaceVariant}
                                    />
                                    <Text style={[styles.percentageText, { color: isUp || isDown ? '#FFFFFF' : theme.colors.onSurfaceVariant }]}>
                                        {pct}%
                                    </Text>
                                </View>
                            )}
                        </View>
                        <Text style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}>
                            {previousSpent === 0
                                ? `No spending recorded in ${periodLabel}`
                                : delta === 0
                                    ? `Same as ${periodLabel}`
                                    : `${isUp ? 'More' : 'Less'} than ${periodLabel} (₹${previousSpent.toLocaleString('en-IN')})`}
                        </Text>
                    </View>
                </CustomCard>

                {isMonthlyThresholdExceeded && (
                    <View style={[styles.banner, { backgroundColor: theme.colors.errorContainer }]} accessibilityRole="alert">
                        <MaterialCommunityIcons name="alert-circle" size={24} color={theme.colors.error} style={{ marginTop: 2 }} />
                        <View style={styles.bannerContent}>
                            <Text style={[styles.bannerTitle, { color: theme.colors.error }]}>Limit Exceeded!</Text>
                            <Text style={[styles.bannerMessage, { color: theme.colors.onErrorContainer }]}>
                                {selectedMonth.label} spending exceeded your monthly limit by ₹{(activeMonthSpend - monthlyBudget).toLocaleString('en-IN')}.
                            </Text>
                        </View>
                    </View>
                )}

                <View style={styles.budgetStack}>
                    {isCurrentMonth && (
                        <SpendingCard
                            title="Daily Spending"
                            spent={todaySum}
                            budget={dailyBudget}
                            type="daily"
                            isExceeded={isDailyThresholdExceeded}
                        />
                    )}
                    <SpendingCard
                        title={isCurrentMonth ? 'Monthly Spending' : `${selectedMonth.shortLabel} Spending`}
                        spent={activeMonthSpend}
                        budget={monthlyBudget}
                        type="monthly"
                        isExceeded={isMonthlyThresholdExceeded}
                    />
                </View>

                <WeeklyTrendChart
                    transactions={allExpenses}
                    monthKey={selectedFilter === 'Month' ? selectedMonth.key : null}
                />

                <MonthComparisonCard
                    selectedMonth={selectedMonth}
                    compareMonth={compareMonth}
                    availableMonths={months}
                    comparison={monthComparison}
                    onSelectCompareMonth={setCompareMonthKey}
                />

                <CustomCard style={styles.breakdownCard}>
                    <Text style={[styles.breakdownTitle, { color: theme.colors.onSurface }]}>
                        {selectedFilter === 'Month' ? `Spending Breakdown (${selectedMonth.shortLabel})` : 'Spending Breakdown'}
                    </Text>
                    <SpendingBreakdownChart expenses={filteredExpenses} />
                </CustomCard>
            </View>
        </ScrollView>
    )
}

export default Analytics

const styles = StyleSheet.create({
    headerContent: {
        width: '100%',
    },
    headerText: {
        fontSize: 28,
        fontWeight: '700',
        marginBottom: 20,
    },
    filterSection: {
        marginTop: 8,
    },
    mainContent: {
        padding: 16,
        marginBottom: 90,
        gap: 12,
    },
    monthStrip: {
        gap: 8,
        paddingBottom: 4,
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
    cardTitle: {
        fontSize: 15,
        fontWeight: '400',
        marginBottom: 12,
    },
    budgetStack: {
        gap: 12,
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
    breakdownCard: {
        marginTop: 4,
    },
    breakdownTitle: {
        fontSize: 16,
        fontWeight: '600',
        marginBottom: 16,
    },
    amountRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 8,
    },
    amount: {
        fontSize: 36,
        fontWeight: '700',
        letterSpacing: -0.5,
    },
    percentageBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 12,
        gap: 4,
    },
    percentageText: {
        fontSize: 13,
        fontWeight: '600',
    },
    subtitle: {
        fontSize: 14,
        fontWeight: '400',
    },
})
