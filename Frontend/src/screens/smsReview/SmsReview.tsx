import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { IconButton, Icon, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { CapturedItem } from '@/src/sms/captureStore';
import {
    dismissItem,
    listNeedsReview,
    reviewReasonText,
    saveReviewedItem,
    validateReviewEdits,
    type ReviewEntryType,
    type ReviewForm,
} from '@/src/sms/review';
import PillSegment from '@/src/styleComponents/PillSegment';
import CustomCard from '@/src/styleComponents/CustomCard';
import ErrorStateView from '@/src/styleComponents/ErrorStateView';
import { useSnackbar } from '@/src/context/SnackbarContext';
import { categoryColorsFor } from '@/src/theme/categoryColors';
import { friendlyErrorMessage } from '@/src/utils/errorMessage';

const CATEGORIES = ['Food', 'Transport', 'Shopping', 'Bills', 'Entertainment', 'Other'];

const TYPE_OPTIONS: { value: ReviewEntryType; label: string }[] = [
    { value: 'expense', label: 'Expense' },
    { value: 'paid_to_person', label: 'To a person' },
    { value: 'income', label: 'Income' },
];

const toForm = (item: CapturedItem): ReviewForm => ({
    amount: item.draft.amount != null ? String(item.draft.amount) : '',
    title: item.draft.paidTo || item.draft.title || '',
    entryType: (['expense', 'income', 'paid_to_person'].includes(item.draft.entryType)
        ? item.draft.entryType
        : 'expense') as ReviewEntryType,
    category: item.draft.category ?? 'Other',
    paymentDate: item.draft.paymentDate,
});

/** One captured SMS: the original text, why it needs review, and an editable draft. */
function ReviewItem({ item, onDone }: { item: CapturedItem; onDone: (ref: string, message: string, variant?: 'info' | 'success' | 'error') => void }) {
    const theme = useTheme();
    const { showSnackbar } = useSnackbar();
    const [form, setForm] = useState<ReviewForm>(() => toForm(item));
    const [errors, setErrors] = useState<Partial<Record<keyof ReviewForm, string>>>({});
    const [busy, setBusy] = useState(false);
    const [showSms, setShowSms] = useState(false);

    const set = <K extends keyof ReviewForm>(key: K, value: ReviewForm[K]) => setForm((f) => ({ ...f, [key]: value }));

    const save = async () => {
        const res = validateReviewEdits(form);
        if (!res.ok) {
            setErrors(res.errors);
            return;
        }
        setErrors({});
        setBusy(true);
        try {
            const sync = await saveReviewedItem(item.ref, res.value);
            onDone(item.ref, sync?.synced ? 'Saved' : 'Saved on this phone, will upload when online', 'success');
        } catch (err) {
            showSnackbar(friendlyErrorMessage(err, 'Could not save reviewed SMS.'), { variant: 'error' });
        } finally {
            setBusy(false);
        }
    };

    const dismiss = async () => {
        setBusy(true);
        try {
            await dismissItem(item.ref);
            onDone(item.ref, 'Dismissed', 'info');
        } catch (err) {
            showSnackbar(friendlyErrorMessage(err, 'Could not dismiss SMS.'), { variant: 'error' });
        } finally {
            setBusy(false);
        }
    };

    const reasons = item.parsed?.reviewReasons ?? [];
    const inputStyle = [styles.input, { borderColor: theme.colors.outline, color: theme.colors.onSurface }];
    const label = [styles.label, { color: theme.colors.onSurfaceVariant }];
    const errorText = [styles.error, { color: theme.colors.error }];

    return (
        <CustomCard style={styles.card}>
            {reasons.map((r) => (
                <View key={r} style={[styles.reason, { backgroundColor: theme.colors.errorContainer }]}>
                    <Icon source="alert-circle-outline" size={18} color={theme.colors.onErrorContainer} />
                    <Text style={[styles.reasonText, { color: theme.colors.onErrorContainer }]}>{reviewReasonText(r)}</Text>
                </View>
            ))}

            <Pressable onPress={() => setShowSms((s) => !s)} accessibilityRole="button" style={styles.smsToggle}>
                <Text style={{ color: theme.colors.primary, fontWeight: '600' }}>
                    {showSms ? 'Hide original SMS' : 'Show original SMS'}
                </Text>
            </Pressable>
            {showSms && (
                <Text style={[styles.sms, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }]}>
                    {item.draft.sourceText}
                </Text>
            )}

            <Text style={label}>Type</Text>
            <PillSegment value={form.entryType} options={TYPE_OPTIONS} onChange={(v) => set('entryType', v)} />

            <Text style={label}>Amount (₹)</Text>
            <TextInput
                style={inputStyle}
                value={form.amount}
                onChangeText={(v) => set('amount', v)}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={theme.colors.onSurfaceVariant}
                accessibilityLabel="Amount"
            />
            {errors.amount && <Text style={errorText}>{errors.amount}</Text>}

            <Text style={label}>{form.entryType === 'paid_to_person' ? 'Paid to' : 'Title'}</Text>
            <TextInput
                style={inputStyle}
                value={form.title}
                onChangeText={(v) => set('title', v)}
                placeholder={form.entryType === 'paid_to_person' ? 'Name' : 'e.g. Paid to SWIGGY'}
                placeholderTextColor={theme.colors.onSurfaceVariant}
                accessibilityLabel="Title"
            />
            {errors.title && <Text style={errorText}>{errors.title}</Text>}

            {form.entryType === 'expense' && (
                <>
                    <Text style={label}>Category</Text>
                    <View style={styles.chips}>
                        {CATEGORIES.map((c) => {
                            const selected = form.category === c;
                            const colors = categoryColorsFor(c);
                            return (
                                <Pressable
                                    key={c}
                                    onPress={() => set('category', c)}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected }}
                                    style={[
                                        styles.chip,
                                        { backgroundColor: selected ? colors.bg : 'transparent', borderColor: selected ? colors.fg : theme.colors.outline },
                                    ]}
                                >
                                    <Text style={{ color: selected ? colors.fg : theme.colors.onSurface, fontWeight: selected ? '700' : '500' }}>{c}</Text>
                                </Pressable>
                            );
                        })}
                    </View>
                </>
            )}

            <Text style={label}>Date</Text>
            <TextInput
                style={inputStyle}
                value={form.paymentDate}
                onChangeText={(v) => set('paymentDate', v)}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={theme.colors.onSurfaceVariant}
                accessibilityLabel="Date"
            />
            {errors.paymentDate && <Text style={errorText}>{errors.paymentDate}</Text>}

            <View style={styles.actions}>
                <Pressable
                    onPress={dismiss}
                    disabled={busy}
                    accessibilityRole="button"
                    style={[styles.button, styles.secondary, { borderColor: theme.colors.outline }]}
                >
                    <Text style={{ color: theme.colors.onSurface, fontWeight: '600' }}>Not an expense</Text>
                </Pressable>
                <Pressable
                    onPress={save}
                    disabled={busy}
                    accessibilityRole="button"
                    style={[styles.button, { backgroundColor: theme.colors.primary }]}
                >
                    {busy ? (
                        <ActivityIndicator color={theme.colors.onPrimary} />
                    ) : (
                        <Text style={{ color: theme.colors.onPrimary, fontWeight: '600' }}>Save</Text>
                    )}
                </Pressable>
            </View>
        </CustomCard>
    );
}

/** Captured bank SMS the parser wasn't sure about: confirm, fix or dismiss each one. */
export default function SmsReview() {
    const theme = useTheme();
    const navigation = useNavigation();
    const { showSnackbar } = useSnackbar();
    const [items, setItems] = useState<CapturedItem[] | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);

    const load = useCallback(() => {
        listNeedsReview()
            .then((data) => {
                setLoadError(null);
                setItems(data);
            })
            .catch((err) => {
                setItems([]);
                setLoadError(friendlyErrorMessage(err, 'Could not load SMS review queue.'));
            });
    }, []);

    useEffect(load, [load]);

    const onDone = (ref: string, message: string, variant: 'info' | 'success' | 'error' = 'info') => {
        setItems((list) => (list ?? []).filter((i) => i.ref !== ref));
        showSnackbar(message, { variant });
    };

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <View style={styles.header}>
                <IconButton icon="arrow-left" onPress={() => navigation.goBack()} accessibilityLabel="Back" />
                <Text style={[styles.headerTitle, { color: theme.colors.onSurface }]}>Review SMS</Text>
            </View>

            {items === null ? (
                <ActivityIndicator style={styles.center} size="large" color={theme.colors.primary} />
            ) : loadError ? (
                <View style={styles.center}>
                    <ErrorStateView
                        title="Couldn't load review queue"
                        message={loadError}
                        icon="alert-circle-outline"
                        onRetry={load}
                    />
                </View>
            ) : items.length === 0 ? (
                <View style={styles.center}>
                    <Icon source="check-circle-outline" size={48} color={theme.colors.primary} />
                    <Text style={[styles.emptyTitle, { color: theme.colors.onSurface }]}>All caught up</Text>
                    <Text style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center' }}>
                        Bank SMS that need a check will show up here.
                    </Text>
                </View>
            ) : (
                <FlatList
                    data={items}
                    keyExtractor={(i) => i.ref}
                    renderItem={({ item }) => <ReviewItem item={item} onDone={onDone} />}
                    contentContainerStyle={styles.list}
                    keyboardShouldPersistTaps="handled"
                />
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerTitle: { fontSize: 20, fontWeight: '600' },
    list: { padding: 16, paddingBottom: 48, gap: 16 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32 },
    emptyTitle: { fontSize: 18, fontWeight: '600' },
    card: { marginBottom: 0 },
    reason: { flexDirection: 'row', gap: 8, padding: 10, borderRadius: 10, marginBottom: 8, alignItems: 'flex-start' },
    reasonText: { flex: 1, fontSize: 13 },
    smsToggle: { paddingVertical: 8, minHeight: 44, justifyContent: 'center' },
    sms: { padding: 12, borderRadius: 10, fontSize: 13, marginBottom: 8 },
    label: { fontSize: 13, fontWeight: '600', marginTop: 12, marginBottom: 6 },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 48 },
    error: { fontSize: 12, marginTop: 4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, minHeight: 36, justifyContent: 'center' },
    actions: { flexDirection: 'row', gap: 12, marginTop: 20 },
    button: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    secondary: { borderWidth: 1 },
    toast: { position: 'absolute', bottom: 32, alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
});
