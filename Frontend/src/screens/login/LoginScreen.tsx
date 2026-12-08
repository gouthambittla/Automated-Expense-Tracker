import { useAuth } from '@/src/context/AuthContext';
import { useSnackbar } from '@/src/context/SnackbarContext';
import { friendlyErrorMessage } from '@/src/utils/errorMessage';
import { useNavigation } from '@react-navigation/native';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { AuthCardLayout, AuthField } from '../auth/AuthCardLayout';

export default function LoginScreen() {
    const { login } = useAuth();
    const { showSnackbar } = useSnackbar();
    const navigation = useNavigation();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
    const [submitting, setSubmitting] = useState(false);

    const handleLogin = async () => {
        const nextErrors: { email?: string; password?: string } = {};
        const trimmedEmail = email.trim();
        if (!trimmedEmail) nextErrors.email = 'Email is required.';
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) nextErrors.email = 'Enter a valid email address.';
        if (!password) nextErrors.password = 'Password is required.';

        if (Object.keys(nextErrors).length > 0) {
            setErrors(nextErrors);
            return;
        }

        setErrors({});
        try {
            setSubmitting(true);
            await login(trimmedEmail, password);
        } catch (error: any) {
            const msg = friendlyErrorMessage(error, 'Unable to log in. Please check your credentials.');
            setErrors({ form: msg });
            showSnackbar(msg, { variant: 'error' });
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <AuthCardLayout
            heading="Welcome back"
            subheading="Log in to view your automated expense analysis"
            formError={errors.form}
            footer={
                <Pressable onPress={() => navigation.navigate('Signup' as never)}>
                    <Text style={styles.footerText}>
                        Don&apos;t have an account? <Text style={styles.footerLink}>Sign up</Text>
                    </Text>
                </Pressable>
            }
        >
            <AuthField
                label="Email Address"
                icon="email-outline"
                placeholder="name@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                error={errors.email}
                onChangeText={(v) => {
                    setEmail(v);
                    if (errors.email || errors.form) setErrors((e) => ({ ...e, email: undefined, form: undefined }));
                }}
            />

            <AuthField
                label="Password"
                icon="lock-outline"
                placeholder="Enter your password"
                secure
                autoCapitalize="none"
                value={password}
                error={errors.password}
                rightLabel={
                    <Pressable
                        onPress={() => showSnackbar('Password reset is coming soon.', { variant: 'info' })}
                        hitSlop={6}
                    >
                        <Text style={styles.forgotLink}>Forgot password?</Text>
                    </Pressable>
                }
                onChangeText={(v) => {
                    setPassword(v);
                    if (errors.password || errors.form) setErrors((e) => ({ ...e, password: undefined, form: undefined }));
                }}
            />

            <Pressable
                style={({ pressed }) => [styles.primaryBtn, (submitting || pressed) && styles.primaryBtnPressed]}
                onPress={handleLogin}
                disabled={submitting}
                accessibilityRole="button"
            >
                {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                ) : (
                    <Text style={styles.primaryBtnText}>Log In</Text>
                )}
            </Pressable>
        </AuthCardLayout>
    );
}

const styles = StyleSheet.create({
    forgotLink: {
        fontSize: 13,
        fontWeight: '600',
        color: '#1976D2',
    },
    primaryBtn: {
        marginTop: 6,
        backgroundColor: '#1E7EEB',
        borderRadius: 12,
        minHeight: 50,
        alignItems: 'center',
        justifyContent: 'center',
    },
    primaryBtnPressed: {
        opacity: 0.85,
    },
    primaryBtnText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    footerText: {
        fontSize: 14,
        color: '#475569',
    },
    footerLink: {
        color: '#1976D2',
        fontWeight: '700',
    },
});
