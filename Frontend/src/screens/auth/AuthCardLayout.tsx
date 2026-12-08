import React, { useState, type ReactNode } from 'react';
import {
    Image,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    type KeyboardTypeOptions,
} from 'react-native';
import { Icon } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

const APP_LOGO = require('@/assets/images/app-logo.png');

type AuthCardLayoutProps = {
    heading: string;
    subheading: string;
    formError?: string;
    children: ReactNode;
    footer: ReactNode;
};

/** Shared clean AutoTally AI auth card shell used by Login and Signup. */
export function AuthCardLayout({ heading, subheading, formError, children, footer }: AuthCardLayoutProps) {
    return (
        <SafeAreaView style={styles.safe}>
            <KeyboardAvoidingView
                style={styles.flex}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <ScrollView
                    contentContainerStyle={styles.scroll}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    <View style={styles.content}>
                        <View style={styles.brandBlock}>
                            <View style={styles.logoTile}>
                                <Image source={APP_LOGO} style={styles.logoImage} resizeMode="contain" />
                            </View>
                            <View style={styles.brandRow}>
                                <Text style={styles.brandName}>AutoTally</Text>
                                <View style={styles.aiBadge}>
                                    <Text style={styles.aiBadgeText}>AI</Text>
                                </View>
                            </View>
                            <Text style={styles.tagline}>Automated message-to-expense tracker</Text>
                        </View>

                        <View style={styles.headingBlock}>
                            <Text style={styles.heading}>{heading}</Text>
                            <Text style={styles.subheading}>{subheading}</Text>
                        </View>

                        {formError ? (
                            <View style={styles.errorBanner} accessibilityRole="alert">
                                <Icon source="alert-circle-outline" size={18} color="#B91C1C" />
                                <Text style={styles.errorBannerText}>{formError}</Text>
                            </View>
                        ) : null}

                        <View style={styles.formFields}>{children}</View>

                        <View style={styles.footer}>{footer}</View>
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

type AuthFieldProps = {
    label: string;
    icon: string;
    value: string;
    onChangeText: (value: string) => void;
    placeholder: string;
    error?: string;
    secure?: boolean;
    keyboardType?: KeyboardTypeOptions;
    autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
    rightLabel?: ReactNode;
};

/** Labeled rounded input with leading icon, optional trailing label, and password visibility toggle. */
export function AuthField({
    label,
    icon,
    value,
    onChangeText,
    placeholder,
    error,
    secure = false,
    keyboardType = 'default',
    autoCapitalize = 'sentences',
    rightLabel,
}: AuthFieldProps) {
    const [hidden, setHidden] = useState(secure);

    return (
        <View style={styles.field}>
            <View style={styles.labelRow}>
                <Text style={styles.label}>{label}</Text>
                {rightLabel}
            </View>
            <View style={[styles.inputWrap, error ? styles.inputWrapError : null]}>
                <Icon source={icon} size={20} color="#64748B" />
                <TextInput
                    style={styles.input}
                    value={value}
                    onChangeText={onChangeText}
                    placeholder={placeholder}
                    placeholderTextColor="#94A3B8"
                    secureTextEntry={secure && hidden}
                    keyboardType={keyboardType}
                    autoCapitalize={autoCapitalize}
                />
                {secure && (
                    <Pressable
                        onPress={() => setHidden((h) => !h)}
                        accessibilityRole="button"
                        accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
                        hitSlop={8}
                    >
                        <Icon source={hidden ? 'eye-off-outline' : 'eye-outline'} size={20} color="#64748B" />
                    </Pressable>
                )}
            </View>
            {error ? <Text style={styles.fieldError}>{error}</Text> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: '#FFFFFF',
    },
    flex: {
        flex: 1,
    },
    scroll: {
        flexGrow: 1,
        justifyContent: 'center',
        paddingHorizontal: 24,
        paddingVertical: 24,
    },
    content: {
        width: '100%',
    },
    brandBlock: {
        alignItems: 'center',
    },
    logoTile: {
        width: 96,
        height: 96,
        borderRadius: 24,
        backgroundColor: '#E8F2FC',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    logoImage: {
        width: 82,
        height: 82,
    },
    brandRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    brandName: {
        fontSize: 28,
        fontWeight: '800',
        color: '#0F172A',
        letterSpacing: -0.4,
    },
    aiBadge: {
        backgroundColor: '#1976D2',
        borderRadius: 7,
        paddingHorizontal: 8,
        paddingVertical: 3,
    },
    aiBadgeText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '800',
        letterSpacing: 0.4,
    },
    tagline: {
        marginTop: 4,
        fontSize: 13,
        color: '#64748B',
        textAlign: 'center',
    },
    headingBlock: {
        alignItems: 'center',
        marginTop: 24,
        marginBottom: 20,
    },
    heading: {
        fontSize: 22,
        fontWeight: '700',
        color: '#0F172A',
    },
    subheading: {
        marginTop: 4,
        fontSize: 13,
        color: '#64748B',
        textAlign: 'center',
    },
    errorBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: '#FEE2E2',
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        marginBottom: 14,
    },
    errorBannerText: {
        flex: 1,
        fontSize: 13,
        fontWeight: '500',
        color: '#991B1B',
    },
    formFields: {
        gap: 14,
    },
    field: {
        gap: 6,
    },
    labelRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    label: {
        fontSize: 13,
        fontWeight: '600',
        color: '#1E293B',
    },
    inputWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderWidth: 1,
        borderColor: '#CBD5E1',
        backgroundColor: '#F8FAFC',
        borderRadius: 12,
        paddingHorizontal: 14,
        minHeight: 48,
    },
    inputWrapError: {
        borderColor: '#DC2626',
        backgroundColor: '#FEF2F2',
    },
    input: {
        flex: 1,
        fontSize: 15,
        color: '#0F172A',
        paddingVertical: 10,
    },
    fieldError: {
        fontSize: 12,
        color: '#DC2626',
        marginLeft: 2,
    },
    footer: {
        marginTop: 22,
        alignItems: 'center',
    },
});
