import { useAuth } from '@/src/context/AuthContext';
import { useSnackbar } from '@/src/context/SnackbarContext';
import { friendlyErrorMessage } from '@/src/utils/errorMessage';
import { useNavigation } from '@react-navigation/native';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { AuthCardLayout, AuthField } from '../auth/AuthCardLayout';

export default function SignupScreen() {
    const { signup } = useAuth();
    const { showSnackbar } = useSnackbar();
    const navigation = useNavigation();

    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string; form?: string }>({});
    const [submitting, setSubmitting] = useState(false);

    const handleSignup = async () => {
        const nextErrors: { name?: string; email?: string; password?: string } = {};
        const trimmedName = name.trim();
        const trimmedEmail = email.trim();

        if (!trimmedName) nextErrors.name = 'Name is required.';
        if (!trimmedEmail) nextErrors.email = 'Email is required.';
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) nextErrors.email = 'Enter a valid email address.';
        if (!password) nextErrors.password = 'Password is required.';
        else if (password.length < 6) nextErrors.password = 'Password must be at least 6 characters.';

        if (Object.keys(nextErrors).length > 0) {
            setErrors(nextErrors);
            return;
        }

        setErrors({});
        try {
            setSubmitting(true);
            await signup(trimmedName, trimmedEmail, password);
        } catch (error: any) {
            const msg = friendlyErrorMessage(error, 'Unable to create account. Please try again.');
            setErrors({ form: msg });
            showSnackbar(msg, { variant: 'error' });
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <AuthCardLayout
            heading="Create your account"
            subheading="Sign up to start automated expense tracking"
            formError={errors.form}
            footer={
                <Pressable onPress={() => navigation.navigate('Login' as never)}>
                    <Text style={styles.footerText}>
                        Already have an account? <Text style={styles.footerLink}>Log in</Text>
                    </Text>
                </Pressable>
            }
        >
            <AuthField
                label="Full Name"
                icon="account-outline"
                placeholder="Your name"
                value={name}
                error={errors.name}
                onChangeText={(v) => {
                    setName(v);
                    if (errors.name || errors.form) setErrors((e) => ({ ...e, name: undefined, form: undefined }));
                }}
            />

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
                placeholder="At least 6 characters"
                secure
                autoCapitalize="none"
                value={password}
                error={errors.password}
                onChangeText={(v) => {
                    setPassword(v);
                    if (errors.password || errors.form) setErrors((e) => ({ ...e, password: undefined, form: undefined }));
                }}
            />

            <Pressable
                style={({ pressed }) => [styles.primaryBtn, (submitting || pressed) && styles.primaryBtnPressed]}
                onPress={handleSignup}
                disabled={submitting}
                accessibilityRole="button"
            >
                {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                ) : (
                    <Text style={styles.primaryBtnText}>Sign Up</Text>
                )}
            </Pressable>
        </AuthCardLayout>
    );
}

const styles = StyleSheet.create({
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
