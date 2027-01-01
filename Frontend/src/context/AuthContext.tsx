import React, { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { endAccountSession, restoreAccount, startAccountSession, type User } from '../services/accountSession';
import { loginRequest, signupRequest, type AuthResponse } from '../services/authApi';
import { onSessionExpired } from '../services/session';

type AuthContextType = {
    user: User | null;
    /** Set while logged in. Requests use the saved session instead, because this one can be out of date. */
    token: string | null;
    loading: boolean;
    login: (email: string, password: string) => Promise<void>;
    signup: (name: string, email: string, password: string) => Promise<void>;
    logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const [user, setUser] = useState<User | null>(null);
    const [token, setToken] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);


    useEffect(() => {
        const loadAuth = async () => {
            try {
                const account = await restoreAccount();
                if (account) {
                    setToken(account.token);
                    setUser(account.user);
                }
            } catch (error) {
                console.log('Failed to load auth data', error);
            } finally {
                setLoading(false);
            }
        };

        loadAuth();

        // Back to the login screen. Unsynced SMS items stay for when this user logs in again.
        return onSessionExpired(() => {
            setToken(null);
            setUser(null);
        });
    }, []);

    const startSession = async (data: AuthResponse, newUser: User) => {
        await startAccountSession(data, newUser);
        setToken(data.token);
        setUser(newUser);
    };

    const login = async (email: string, password: string) => {
        const data = await loginRequest({ email, password });
        await startSession(data, data.user || { email });
    };

    const signup = async (name: string, email: string, password: string) => {
        const data = await signupRequest({ name, email, password });
        await startSession(data, data.user || { name, email });
    };

    const logout = async () => {
        setToken(null);
        setUser(null);
        await endAccountSession();
    };

    const value = useMemo(
        () => ({
            user,
            token,
            loading,
            login,
            signup,
            logout,
        }),
        [user, token, loading]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error('useAuth must be used within AuthProvider');
    }

    return context;
};