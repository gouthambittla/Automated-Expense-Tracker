import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Text, useTheme } from 'react-native-paper';
import CustomCard from '@/src/styleComponents/CustomCard';
import { appColors } from '@/src/theme/GlobalTheme';
import type { MonthComparison, MonthOption } from '@/src/utils/monthAnalytics';

type Props = {
    selectedMonth: MonthOption;
    compareMonth: MonthOption;
    availableMonths: MonthOption[];
    comparison: MonthComparison;
    onSelectCompareMonth: (monthKey: string) => void;
};

/**
 * Side-by-side comparison of the active month against any other month in the 6-month window.
 */
export default function MonthComparisonCard({
    selectedMonth,
    compareMonth,
    availableMonths,
    comparison,
    onSelectCompareMonth,
}: Props) {
    const theme = useTheme();
    const [picking, setPicking] = useState(false);

    const { primary, compare, delta, percentChange } = comparison;
    const maxTotal = Math.max(primary.totalSpent, compare.totalSpent, 1);
    const primaryWidth = `${Math.round((primary.totalSpent / maxTotal) * 100)}%` as const;
    const compareWidth = `${Math.round((compare.totalSpent / maxTotal) * 100)}%` as const;

    const isLower = delta < 0;
    const isHigher = delta > 0;
    const badgeBg = isLower ? '#E8F7EE' : isHigher ? theme.colors.errorContainer : theme.colors.surfaceVariant;
    const badgeFg = isLower ? appColors.success : isHigher ? theme.colors.error : theme.colors.onSurfaceVariant;
    const absDelta = Math.abs(delta).toLocaleString('en-IN');

    let deltaLabel = `Same as ${compareMonth.shortLabel}`;
    if (isHigher) {
        deltaLabel =
            percentChange !== null
                ? `₹${absDelta} (${Math.abs(percentChange)}%) more than ${compareMonth.label}`
                : `₹${absDelta} more than ${compareMonth.label}`;
    } else if (isLower) {
        deltaLabel =
            percentChange !== null
                ? `₹${absDelta} (${Math.abs(percentChange)}%) less than ${compareMonth.label}`
                : `₹${absDelta} less than ${compareMonth.label}`;
    }

    const otherMonths = availableMonths.filter((m) => m.key !== selectedMonth.key);

    return (
        <CustomCard style={styles.card}>
            <View style={styles.headerRow}>
                <Text style={[styles.title, { color: theme.colors.onSurface }]}>Month Comparison</Text>
                <Pressable
                    onPress={() => setPicking((p) => !p)}
                    accessibilityRole="button"
                    accessibilityLabel="Change month to compare with"
                    style={[styles.comparePill, { borderColor: theme.colors.outline }]}
                >
                    <Text style={[styles.comparePillText, { color: theme.colors.primary }]}>
                        vs {compareMonth.label}
                    </Text>
                    <Icon source={picking ? 'chevron-up' : 'chevron-down'} size={16} color={theme.colors.primary} />
                </Pressable>
            </View>

            {picking && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pickerRow}>
                    {otherMonths.map((m) => {
                        const active = m.key === compareMonth.key;
                        return (
                            <Pressable
                                key={m.key}
                                onPress={() => {
                                    onSelectCompareMonth(m.key);
                                    setPicking(false);
                                }}
                                style={[
                                    styles.pickerChip,
                                    {
                                        backgroundColor: active ? theme.colors.primary : 'transparent',
                                        borderColor: active ? theme.colors.primary : theme.colors.outline,
                                    },
                                ]}
                            >
                                <Text style={{ color: active ? theme.colors.onPrimary : theme.colors.onSurface, fontSize: 12, fontWeight: '600' }}>
                                    {m.label}
                                </Text>
                            </Pressable>
                        );
                    })}
                </ScrollView>
            )}

            <View style={[styles.deltaBadge, { backgroundColor: badgeBg }]}>
                <Icon
                    source={isLower ? 'trending-down' : isHigher ? 'trending-up' : 'minus'}
                    size={16}
                    color={badgeFg}
                />
                <Text style={[styles.deltaText, { color: badgeFg }]}>{deltaLabel}</Text>
            </View>

            <View style={styles.barsBlock}>
                <BarRow
                    label={selectedMonth.label}
                    amount={primary.totalSpent}
                    width={primary.totalSpent > 0 ? primaryWidth : '0%'}
                    barColor={theme.colors.primary}
                    trackColor={theme.colors.surfaceVariant}
                    textColor={theme.colors.onSurface}
                    bold
                />
                <BarRow
                    label={compareMonth.label}
                    amount={compare.totalSpent}
                    width={compare.totalSpent > 0 ? compareWidth : '0%'}
                    barColor="#94A3B8"
                    trackColor={theme.colors.surfaceVariant}
                    textColor={theme.colors.onSurfaceVariant}
                />
            </View>

            <View style={[styles.statsRow, { borderTopColor: theme.colors.outlineVariant ?? '#EEF2F7' }]}>
                <View style={styles.statCell}>
                    <Text style={[styles.statLabel, { color: theme.colors.onSurfaceVariant }]}>Txns</Text>
                    <Text style={[styles.statValue, { color: theme.colors.onSurface }]}>
                        {primary.spendingCount} vs {compare.spendingCount}
                    </Text>
                </View>
                <View style={styles.statCell}>
                    <Text style={[styles.statLabel, { color: theme.colors.onSurfaceVariant }]}>Avg / day</Text>
                    <Text style={[styles.statValue, { color: theme.colors.onSurface }]}>
                        ₹{primary.dailyAverage.toLocaleString('en-IN')} vs ₹{compare.dailyAverage.toLocaleString('en-IN')}
                    </Text>
                </View>
                <View style={styles.statCell}>
                    <Text style={[styles.statLabel, { color: theme.colors.onSurfaceVariant }]}>Top</Text>
                    <Text style={[styles.statValue, { color: theme.colors.onSurface }]} numberOfLines={1}>
                        {primary.topCategory ? primary.topCategory.category : '—'}
                    </Text>
                </View>
            </View>
        </CustomCard>
    );
}

function BarRow({
    label,
    amount,
    width,
    barColor,
    trackColor,
    textColor,
    bold = false,
}: {
    label: string;
    amount: number;
    width: `${number}%`;
    barColor: string;
    trackColor: string;
    textColor: string;
    bold?: boolean;
}) {
    return (
        <View style={styles.barRow}>
            <View style={styles.barMeta}>
                <Text style={[styles.barLabel, { color: textColor, fontWeight: bold ? '700' : '500' }]}>{label}</Text>
                <Text style={[styles.barAmount, { color: textColor, fontWeight: bold ? '700' : '500' }]}>
                    ₹{amount.toLocaleString('en-IN')}
                </Text>
            </View>
            <View style={[styles.track, { backgroundColor: trackColor }]}>
                <View style={[styles.fill, { width, backgroundColor: barColor }]} />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        marginTop: 16,
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 10,
    },
    title: {
        fontSize: 16,
        fontWeight: '700',
    },
    comparePill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        borderWidth: 1,
        borderRadius: 16,
        paddingHorizontal: 10,
        paddingVertical: 5,
    },
    comparePillText: {
        fontSize: 12,
        fontWeight: '600',
    },
    pickerRow: {
        gap: 8,
        paddingBottom: 10,
    },
    pickerChip: {
        borderWidth: 1,
        borderRadius: 14,
        paddingHorizontal: 10,
        paddingVertical: 6,
    },
    deltaBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 10,
        marginBottom: 12,
    },
    deltaText: {
        fontSize: 12,
        fontWeight: '600',
        flex: 1,
    },
    barsBlock: {
        gap: 10,
    },
    barRow: {
        gap: 4,
    },
    barMeta: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    barLabel: {
        fontSize: 13,
    },
    barAmount: {
        fontSize: 13,
    },
    track: {
        height: 8,
        borderRadius: 4,
        overflow: 'hidden',
    },
    fill: {
        height: '100%',
        borderRadius: 4,
    },
    statsRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: 14,
        paddingTop: 12,
        borderTopWidth: 1,
        gap: 8,
    },
    statCell: {
        flex: 1,
        gap: 2,
    },
    statLabel: {
        fontSize: 11,
        fontWeight: '500',
    },
    statValue: {
        fontSize: 12,
        fontWeight: '700',
    },
});
