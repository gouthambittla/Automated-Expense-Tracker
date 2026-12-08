import React, { useEffect } from 'react';
import { AppState } from 'react-native';
import { Provider as PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { lightTheme } from '../theme/GlobalTheme';
import RootNavigator from './navigation/RootNavigator';
import { AuthProvider } from '../context/AuthContext';
import { SnackbarProvider } from '../context/SnackbarContext';
import { runCatchUp } from '../sms/catchUp';
import { syncPending } from '../sms/sync';
import AppErrorBoundary from '../styleComponents/AppErrorBoundary';

/** Picks up SMS that arrived while the app wasn't running, then syncs. Never throws. */
const catchUpAndSync = async () => {
    try {
        await runCatchUp();
        await syncPending();
    } catch {
        // Retried on the next launch or focus.
    }
};

export default function App() {
    useEffect(() => {
        catchUpAndSync();
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active') catchUpAndSync();
        });
        return () => sub.remove();
    }, []);

    return (
        <SafeAreaProvider>
            <PaperProvider theme={lightTheme}>
                <AppErrorBoundary>
                    <SnackbarProvider>
                        <AuthProvider>
                            <RootNavigator />
                        </AuthProvider>
                    </SnackbarProvider>
                </AppErrorBoundary>
            </PaperProvider>
        </SafeAreaProvider>
    );
}
