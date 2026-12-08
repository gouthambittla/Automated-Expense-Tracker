import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, useTheme } from 'react-native-paper';

type Props = {
    title?: string;
    message: string;
    icon?: string;
    onRetry?: () => void;
    retrying?: boolean;
    retryLabel?: string;
};

/** Full-card or full-screen error state with icon, message, and retry action. */
export default function ErrorStateView({
    title = 'Something went wrong',
    message,
    icon = 'wifi-off',
    onRetry,
    retrying = false,
    retryLabel = 'Try Again',
}: Props) {
    const theme = useTheme();

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
            <View style={[styles.iconCircle, { backgroundColor: theme.colors.errorContainer }]}>
                <Icon source={icon} size={30} color={theme.colors.error} />
            </View>
            <Text style={[styles.title, { color: theme.colors.onSurface }]}>{title}</Text>
            <Text style={[styles.message, { color: theme.colors.onSurfaceVariant }]}>{message}</Text>
            {onRetry && (
                <Pressable
                    onPress={onRetry}
                    disabled={retrying}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                        styles.retryBtn,
                        { backgroundColor: theme.colors.primary, opacity: pressed || retrying ? 0.75 : 1 },
                    ]}
                >
                    {retrying ? (
                        <ActivityIndicator size="small" color={theme.colors.onPrimary} />
                    ) : (
                        <>
                            <Icon source="refresh" size={18} color={theme.colors.onPrimary} />
                            <Text style={[styles.retryText, { color: theme.colors.onPrimary }]}>{retryLabel}</Text>
                        </>
                    )}
                </Pressable>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        borderRadius: 18,
        padding: 24,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
    },
    iconCircle: {
        width: 58,
        height: 58,
        borderRadius: 29,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 4,
    },
    title: {
        fontSize: 17,
        fontWeight: '700',
        textAlign: 'center',
    },
    message: {
        fontSize: 14,
        lineHeight: 20,
        textAlign: 'center',
    },
    retryBtn: {
        marginTop: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 20,
        paddingVertical: 11,
        borderRadius: 24,
        minHeight: 44,
    },
    retryText: {
        fontSize: 14,
        fontWeight: '600',
    },
});
