import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, useTheme } from 'react-native-paper';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { captureStore } from '@/src/sms/captureStore';

/** "N SMS need review" card on Home. Hidden when nothing is waiting. */
export default function ReviewQueueCard() {
    const theme = useTheme();
    const navigation = useNavigation();
    const [count, setCount] = useState(0);

    // Re-count whenever Home comes back into view (e.g. after reviewing).
    useFocusEffect(
        useCallback(() => {
            let active = true;
            captureStore
                .counts()
                .then((c) => active && setCount(c.needsReview))
                .catch(() => undefined);
            return () => {
                active = false;
            };
        }, []),
    );

    if (count === 0) return null;

    return (
        <Pressable
            onPress={() => navigation.navigate('SmsReview' as never)}
            accessibilityRole="button"
            accessibilityLabel={`${count} bank SMS need review`}
            style={({ pressed }) => [
                styles.card,
                { backgroundColor: theme.colors.secondaryContainer, opacity: pressed ? 0.85 : 1 },
            ]}
        >
            <View style={[styles.badge, { backgroundColor: theme.colors.primary }]}>
                <Text style={[styles.badgeText, { color: theme.colors.onPrimary }]}>{count}</Text>
            </View>
            <View style={styles.textBlock}>
                <Text style={[styles.title, { color: theme.colors.onSecondaryContainer }]}>
                    {count === 1 ? '1 SMS needs review' : `${count} SMS need review`}
                </Text>
                <Text style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}>
                    Check these before they&apos;re added to your spending
                </Text>
            </View>
            <Icon source="chevron-right" size={24} color={theme.colors.onSecondaryContainer} />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 16,
        borderRadius: 14,
        marginBottom: 16,
        minHeight: 64,
    },
    badge: {
        minWidth: 32,
        height: 32,
        borderRadius: 16,
        paddingHorizontal: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    badgeText: { fontSize: 15, fontWeight: '700' },
    textBlock: { flex: 1 },
    title: { fontSize: 16, fontWeight: '600' },
    subtitle: { fontSize: 13, marginTop: 2 },
});
