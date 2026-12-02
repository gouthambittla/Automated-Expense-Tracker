import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useState } from 'react';
import { ActivityIndicator, Linking, PermissionsAndroid, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Icon, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { importHistory, LAST_SCAN_KEY, SETUP_DONE_KEY } from '@/src/sms/catchUp';
import { syncPending } from '@/src/sms/sync';

const DISCLOSURE =
    'This app reads SMS from SBI and ICICI to record your spending automatically. Other messages (OTPs, chats, offers) are checked on your phone and immediately discarded; they are never stored or uploaded. Only bank transaction messages are saved and synced to your account.';

const IMPORT_DAYS = 90;

type Step = 'intro' | 'import' | 'importing' | 'denied';

type Props = { onDone: () => void };

/** Shown once after login on Android: prominent disclosure, SMS permission, optional 90-day import. */
export default function SmsSetup({ onDone }: Props) {
    const theme = useTheme();
    const [step, setStep] = useState<Step>('intro');

    const finish = async (scanFrom: number | null) => {
        if (scanFrom !== null) await AsyncStorage.setItem(LAST_SCAN_KEY, String(scanFrom));
        await AsyncStorage.setItem(SETUP_DONE_KEY, '1');
        onDone();
    };

    const requestAccess = async () => {
        const result = await PermissionsAndroid.requestMultiple([
            PermissionsAndroid.PERMISSIONS.RECEIVE_SMS,
            PermissionsAndroid.PERMISSIONS.READ_SMS,
        ]);
        const granted = Object.values(result).every((r) => r === PermissionsAndroid.RESULTS.GRANTED);
        setStep(granted ? 'import' : 'denied');
    };

    const runImport = async () => {
        setStep('importing');
        try {
            await importHistory(IMPORT_DAYS); // sets the scan point itself
            await syncPending();
        } finally {
            await finish(null);
        }
    };

    const primary = { backgroundColor: theme.colors.primary };
    const primaryText = { color: theme.colors.onPrimary };
    const secondary = { borderColor: theme.colors.outline };
    const secondaryText = { color: theme.colors.onSurface };

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <ScrollView contentContainerStyle={styles.content}>
                <View style={[styles.iconWrap, { backgroundColor: theme.colors.primaryContainer }]}>
                    <Icon source="message-text-outline" size={36} color={theme.colors.onPrimaryContainer} />
                </View>
                <Text style={[styles.title, { color: theme.colors.onSurface }]}>Record spending from bank SMS</Text>
                <Text style={[styles.body, { color: theme.colors.onSurfaceVariant }]}>{DISCLOSURE}</Text>

                {step === 'intro' && (
                    <>
                        <TouchableOpacity style={[styles.button, primary]} onPress={requestAccess}>
                            <Text style={[styles.buttonText, primaryText]}>Allow SMS access</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.button, styles.outline, secondary]} onPress={() => finish(Date.now())}>
                            <Text style={[styles.buttonText, secondaryText]}>Not now</Text>
                        </TouchableOpacity>
                    </>
                )}

                {step === 'import' && (
                    <>
                        <Text style={[styles.body, { color: theme.colors.onSurface }]}>
                            Import bank SMS from the last {IMPORT_DAYS} days? New messages are recorded from now on either way.
                        </Text>
                        <TouchableOpacity style={[styles.button, primary]} onPress={runImport}>
                            <Text style={[styles.buttonText, primaryText]}>Import last {IMPORT_DAYS} days</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.button, styles.outline, secondary]} onPress={() => finish(Date.now())}>
                            <Text style={[styles.buttonText, secondaryText]}>Skip</Text>
                        </TouchableOpacity>
                    </>
                )}

                {step === 'importing' && (
                    <View style={styles.progress}>
                        <ActivityIndicator size="large" color={theme.colors.primary} />
                        <Text style={[styles.body, { color: theme.colors.onSurfaceVariant }]}>Reading your bank SMS…</Text>
                    </View>
                )}

                {step === 'denied' && (
                    <>
                        <Text style={[styles.body, { color: theme.colors.onSurface }]}>
                            Without SMS access the app can&apos;t record bank transactions automatically. You can still add
                            expenses by hand, or allow SMS access for this app in Settings.
                        </Text>
                        <TouchableOpacity style={[styles.button, primary]} onPress={() => Linking.openSettings()}>
                            <Text style={[styles.buttonText, primaryText]}>Open settings</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.button, styles.outline, secondary]} onPress={() => finish(Date.now())}>
                            <Text style={[styles.buttonText, secondaryText]}>Not now</Text>
                        </TouchableOpacity>
                    </>
                )}
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' },
    iconWrap: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
    title: { fontSize: 24, fontWeight: '700', textAlign: 'center' },
    body: { fontSize: 16, lineHeight: 23 },
    button: { borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
    outline: { borderWidth: 1 },
    buttonText: { fontSize: 17, fontWeight: '600' },
    progress: { alignItems: 'center', gap: 12, paddingVertical: 12 },
});
