import React, { useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    View,
} from 'react-native';
import { IconButton, useTheme } from 'react-native-paper';
import { useAuth } from '@/src/context/AuthContext';
import { useSnackbar } from '@/src/context/SnackbarContext';
import { applyCategoryRuleRequest, deleteExpenseRequest, updateExpenseRequest } from '@/src/services/expenseAPI';
import { useRemoveExpense, useUpdateExpenseItem } from '@/src/store/useStore';
import PillSegment from '@/src/styleComponents/PillSegment';
import { categoryColorsFor } from '@/src/theme/categoryColors';
import { friendlyErrorMessage } from '@/src/utils/errorMessage';
import {
    buildExpensePatch,
    CATEGORIES,
    formFromStoreItem,
    payeeOf,
    validateExpenseForm,
    type EntryType,
    type ExpenseForm,
} from '@/src/utils/expenseForm';
import { mapExpenseToStoreItem } from '@/src/utils/mapExpense';

const TYPE_OPTIONS: { value: EntryType; label: string }[] = [
    { value: 'expense', label: 'Expense' },
    { value: 'paid_to_person', label: 'To a person' },
    { value: 'income', label: 'Income' },
];

type Props = {
    /** Store item being edited; null hides the sheet. */
    expense: any | null;
    onClose: () => void;
    /** Called after past expenses were recategorized, so the list can reload. */
    onPastUpdated?: () => void;
};

/** Bottom sheet to edit or delete one expense, with "always use this category for <payee>". */
export default function EditExpenseSheet({ expense, onClose, onPastUpdated }: Props) {
    if (!expense) return null;
    // Keyed by id: opening another expense starts from fresh form state.
    return <SheetBody key={String(expense.id)} expense={expense} onClose={onClose} onPastUpdated={onPastUpdated} />;
}

function SheetBody({ expense, onClose, onPastUpdated }: Props & { expense: any }) {
    const theme = useTheme();
    const { token } = useAuth();
    const { showSnackbar } = useSnackbar();
    const updateItem = useUpdateExpenseItem();
    const removeItem = useRemoveExpense();

    const [form, setForm] = useState<ExpenseForm>(() => formFromStoreItem(expense));
    const [remember, setRemember] = useState(true);
    const [errors, setErrors] = useState<Partial<Record<keyof ExpenseForm, string>>>({});
    const [busy, setBusy] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);

    const set = <K extends keyof ExpenseForm>(key: K, value: ExpenseForm[K]) => setForm((f) => ({ ...f, [key]: value }));
    const payee = payeeOf({ paidTo: expense.paidTo, title: form.title });
    const categoryChanged = form.entryType === 'expense' && form.category !== (expense.category || 'Other');

    const save = async () => {
        const res = validateExpenseForm(form);
        if (!res.ok) {
            setErrors(res.errors);
            return;
        }
        setErrors({});
        const patch = buildExpensePatch(expense, res.value, remember && !!payee);
        if (Object.keys(patch).length === 0) {
            onClose();
            return;
        }
        setBusy(true);
        try {
            const data = await updateExpenseRequest(token!, String(expense.id), patch);
            updateItem(mapExpenseToStoreItem(data.expense));
            onClose();
            if (data.rule && data.pastMatches > 0) {
                const { key, category } = data.rule;
                const count = data.pastMatches;
                showSnackbar(`Saved. Apply ${category} to ${count} past ${count === 1 ? 'expense' : 'expenses'}?`, {
                    variant: 'success',
                    duration: 6000,
                    actionLabel: 'Apply',
                    onAction: async () => {
                        try {
                            await applyCategoryRuleRequest(token!, key, category);
                            onPastUpdated?.();
                            showSnackbar(`Updated ${count} past ${count === 1 ? 'expense' : 'expenses'}`, { variant: 'success' });
                        } catch (e: any) {
                            showSnackbar(friendlyErrorMessage(e, 'Could not update past expenses.'), { variant: 'error' });
                        }
                    },
                });
            } else {
                showSnackbar('Transaction updated', { variant: 'success' });
            }
        } catch (e: any) {
            showSnackbar(friendlyErrorMessage(e, 'Could not save changes.'), { variant: 'error' });
        } finally {
            setBusy(false);
        }
    };

    const performDelete = async () => {
        setBusy(true);
        try {
            await deleteExpenseRequest(token!, String(expense.id));
            removeItem(String(expense.id));
            onClose();
            showSnackbar('Transaction deleted', { variant: 'info' });
        } catch (e: any) {
            showSnackbar(friendlyErrorMessage(e, 'Could not delete transaction.'), { variant: 'error' });
        } finally {
            setBusy(false);
            setConfirmingDelete(false);
        }
    };

    const inputStyle = [styles.input, { borderColor: theme.colors.outline, color: theme.colors.onSurface }];
    const label = [styles.label, { color: theme.colors.onSurfaceVariant }];
    const errorText = [styles.error, { color: theme.colors.error }];

    return (
        <Modal visible transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetWrap}>
                <View style={[styles.sheet, { backgroundColor: theme.colors.surface }]}>
                    <View style={styles.header}>
                        <Text style={[styles.headerTitle, { color: theme.colors.onSurface }]}>Edit expense</Text>
                        <IconButton icon="close" onPress={onClose} accessibilityLabel="Close" />
                    </View>

                    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
                        <Text style={label}>Type</Text>
                        <PillSegment value={form.entryType} options={TYPE_OPTIONS} onChange={(v) => set('entryType', v)} />

                        <Text style={label}>Amount (₹)</Text>
                        <TextInput
                            style={inputStyle}
                            value={form.amount}
                            onChangeText={(v) => set('amount', v)}
                            keyboardType="decimal-pad"
                            accessibilityLabel="Amount"
                        />
                        {errors.amount && <Text style={errorText}>{errors.amount}</Text>}

                        <Text style={label}>{form.entryType === 'paid_to_person' ? 'Paid to' : 'Title'}</Text>
                        <TextInput style={inputStyle} value={form.title} onChangeText={(v) => set('title', v)} accessibilityLabel="Title" />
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
                                                    {
                                                        backgroundColor: selected ? colors.bg : 'transparent',
                                                        borderColor: selected ? colors.fg : theme.colors.outline,
                                                    },
                                                ]}
                                            >
                                                <Text style={{ color: selected ? colors.fg : theme.colors.onSurface, fontWeight: selected ? '700' : '500' }}>
                                                    {c}
                                                </Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>
                                {categoryChanged && payee && (
                                    <View style={styles.rememberRow}>
                                        <Text style={[styles.rememberText, { color: theme.colors.onSurface }]}>
                                            Always use {form.category} for {payee}
                                        </Text>
                                        <Switch value={remember} onValueChange={setRemember} accessibilityLabel={`Always use ${form.category} for ${payee}`} />
                                    </View>
                                )}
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

                        {confirmingDelete ? (
                            <View style={[styles.confirmBox, { backgroundColor: theme.colors.errorContainer }]}>
                                <Text style={[styles.confirmText, { color: theme.colors.onErrorContainer }]}>
                                    Delete this transaction? This cannot be undone.
                                </Text>
                                <View style={styles.actions}>
                                    <Pressable
                                        onPress={() => setConfirmingDelete(false)}
                                        disabled={busy}
                                        accessibilityRole="button"
                                        style={[styles.button, styles.outlined, { borderColor: theme.colors.outline }]}
                                    >
                                        <Text style={{ color: theme.colors.onSurface, fontWeight: '600' }}>Cancel</Text>
                                    </Pressable>
                                    <Pressable
                                        onPress={performDelete}
                                        disabled={busy}
                                        accessibilityRole="button"
                                        style={[styles.button, { backgroundColor: theme.colors.error }]}
                                    >
                                        {busy ? (
                                            <ActivityIndicator color={theme.colors.onError} />
                                        ) : (
                                            <Text style={{ color: theme.colors.onError, fontWeight: '600' }}>Confirm Delete</Text>
                                        )}
                                    </Pressable>
                                </View>
                            </View>
                        ) : (
                            <View style={styles.actions}>
                                <Pressable
                                    onPress={() => setConfirmingDelete(true)}
                                    disabled={busy}
                                    accessibilityRole="button"
                                    style={[styles.button, styles.outlined, { borderColor: theme.colors.error }]}
                                >
                                    <Text style={{ color: theme.colors.error, fontWeight: '600' }}>Delete</Text>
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
                        )}
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.35)' },
    sheetWrap: { flex: 1, justifyContent: 'flex-end' },
    sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '90%' },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingTop: 8 },
    headerTitle: { fontSize: 18, fontWeight: '600' },
    body: { paddingHorizontal: 20, paddingBottom: 32 },
    label: { fontSize: 13, fontWeight: '600', marginTop: 12, marginBottom: 6 },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 48 },
    error: { fontSize: 12, marginTop: 4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, minHeight: 36, justifyContent: 'center' },
    rememberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, minHeight: 44, gap: 12 },
    rememberText: { flex: 1, fontSize: 14 },
    confirmBox: { borderRadius: 14, padding: 14, marginTop: 20, gap: 12 },
    confirmText: { fontSize: 14, fontWeight: '600' },
    actions: { flexDirection: 'row', gap: 12, marginTop: 16 },
    button: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    outlined: { borderWidth: 1 },
});
