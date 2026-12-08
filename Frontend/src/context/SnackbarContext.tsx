import React, { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Icon, Snackbar, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type SnackbarVariant = 'info' | 'success' | 'error';

export type ShowSnackbarOptions = {
    variant?: SnackbarVariant;
    duration?: number;
    actionLabel?: string;
    onAction?: () => void;
};

type SnackbarState = {
    visible: boolean;
    message: string;
    variant: SnackbarVariant;
    duration: number;
    actionLabel?: string;
    onAction?: () => void;
};

type SnackbarContextValue = {
    showSnackbar: (message: string, options?: ShowSnackbarOptions) => void;
    hideSnackbar: () => void;
};

const NOOP_CONTEXT: SnackbarContextValue = {
    showSnackbar: () => undefined,
    hideSnackbar: () => undefined,
};

const SnackbarContext = createContext<SnackbarContextValue>(NOOP_CONTEXT);

const INITIAL_STATE: SnackbarState = {
    visible: false,
    message: '',
    variant: 'info',
    duration: 3500,
};

export function SnackbarProvider({ children }: { children: ReactNode }) {
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const [state, setState] = useState<SnackbarState>(INITIAL_STATE);

    const hideSnackbar = useCallback(() => {
        setState((prev) => ({ ...prev, visible: false }));
    }, []);

    const showSnackbar = useCallback((message: string, options?: ShowSnackbarOptions) => {
        setState({
            visible: true,
            message,
            variant: options?.variant ?? 'info',
            duration: options?.duration ?? (options?.variant === 'error' ? 4500 : 3200),
            actionLabel: options?.actionLabel,
            onAction: options?.onAction,
        });
    }, []);

    const value = useMemo(() => ({ showSnackbar, hideSnackbar }), [showSnackbar, hideSnackbar]);

    const palette =
        state.variant === 'error'
            ? { bg: '#B91C1C', fg: '#FFFFFF', icon: 'alert-circle-outline' }
            : state.variant === 'success'
                ? { bg: '#15803D', fg: '#FFFFFF', icon: 'check-circle-outline' }
                : { bg: theme.colors.inverseSurface, fg: theme.colors.inverseOnSurface, icon: 'information-outline' };

    return (
        <SnackbarContext.Provider value={value}>
            <View style={styles.root}>
                {children}
                <Snackbar
                    visible={state.visible}
                    onDismiss={hideSnackbar}
                    duration={state.duration}
                    wrapperStyle={[styles.wrapper, { bottom: Math.max(16, insets.bottom + 8) }]}
                    style={[styles.snackbar, { backgroundColor: palette.bg }]}
                    action={
                        state.actionLabel
                            ? {
                                  label: state.actionLabel,
                                  textColor: palette.fg,
                                  onPress: () => {
                                      const cb = state.onAction;
                                      hideSnackbar();
                                      cb?.();
                                  },
                              }
                            : undefined
                    }
                >
                    <View style={styles.row}>
                        <Icon source={palette.icon} size={18} color={palette.fg} />
                        <Text style={[styles.text, { color: palette.fg }]} numberOfLines={3}>
                            {state.message}
                        </Text>
                    </View>
                </Snackbar>
            </View>
        </SnackbarContext.Provider>
    );
}

export const useSnackbar = () => useContext(SnackbarContext);

const styles = StyleSheet.create({
    root: {
        flex: 1,
    },
    wrapper: {
        zIndex: 999,
    },
    snackbar: {
        borderRadius: 14,
        marginHorizontal: 12,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    text: {
        flex: 1,
        fontSize: 14,
        fontWeight: '500',
        lineHeight: 20,
    },
});
