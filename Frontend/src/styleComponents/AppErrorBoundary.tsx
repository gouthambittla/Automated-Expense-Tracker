import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StyleSheet, View } from 'react-native';
import ErrorStateView from './ErrorStateView';

type State = { hasError: boolean; message: string };

/** Catches unexpected render errors so the user gets a recovery screen instead of a crash. */
export default class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
    state: State = { hasError: false, message: '' };

    static getDerivedStateFromError(error: Error): State {
        return {
            hasError: true,
            message: error?.message || 'An unexpected error occurred while rendering this screen.',
        };
    }

    handleReset = () => {
        this.setState({ hasError: false, message: '' });
    };

    render() {
        if (this.state.hasError) {
            return (
                <SafeAreaView style={styles.safe}>
                    <View style={styles.center}>
                        <ErrorStateView
                            title="Oops, AutoTally ran into a problem"
                            message={this.state.message}
                            icon="alert-circle-outline"
                            onRetry={this.handleReset}
                            retryLabel="Reload Screen"
                        />
                    </View>
                </SafeAreaView>
            );
        }
        return this.props.children;
    }
}

const styles = StyleSheet.create({
    safe: { flex: 1, backgroundColor: '#F5F7FA' },
    center: { flex: 1, justifyContent: 'center', padding: 20 },
});
