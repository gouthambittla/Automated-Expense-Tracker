import Analytics from '@/src/screens/analytics/Analytics';
import AddExpense from '@/src/screens/addExpense/AddExpense';
import Home from '@/src/screens/home/Home';
import Profile from '@/src/screens/profile/Profile';
import Transcations from '@/src/screens/transcations/Transcations';
import LoginScreen from '@/src/screens/login/LoginScreen';
import SignupScreen from '@/src/screens/signup/SignupScreen';
import { useAuth } from '@/src/context/AuthContext';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { isSmsListenerAvailable } from '@/modules/sms-listener';
import SmsSetup from '@/src/screens/smsSetup/SmsSetup';
import SmsReview from '@/src/screens/smsReview/SmsReview';
import { SETUP_DONE_KEY } from '@/src/sms/catchUp';
import { useTheme } from 'react-native-paper';
import { LayoutWrapper } from './LayoutWrapper';
import TabNavigator from './TabNavigator';
import { getUserInfoRequest } from '@/src/services/authApi';
import { useSetUser } from '@/src/store/useStore';

const Stack = createNativeStackNavigator();

export default function RootNavigator() {
    const { user, loading, token } = useAuth();
    const theme = useTheme();
    const setUser = useSetUser();
    // null = still checking whether the one-time SMS setup should show.
    const [needsSmsSetup, setNeedsSmsSetup] = useState<boolean | null>(null);
    console.log(token)

    useEffect(() => {
        const loadUser = async () => {
            if (!token) return;
            try {
                const data = await getUserInfoRequest(token);
                const u = data?.user || null;
                setUser(u);
            } catch (err) {
                console.log('Failed to fetch user info', err);
            }
        };

        loadUser();
    }, [token, setUser]);

    useEffect(() => {
        if (!user) {
            setNeedsSmsSetup(null);
            return;
        }
        if (Platform.OS !== 'android' || !isSmsListenerAvailable()) {
            setNeedsSmsSetup(false);
            return;
        }
        AsyncStorage.getItem(SETUP_DONE_KEY)
            .then((done) => setNeedsSmsSetup(done === null))
            .catch(() => setNeedsSmsSetup(false));
    }, [user]);

    if (loading || (user && needsSmsSetup === null)) {
        return (
            <LayoutWrapper>
                <View style={styles.loader}>
                    <ActivityIndicator size="large" color={theme.colors.primary} />
                </View>
            </LayoutWrapper>
        );
    }

    return (
        <LayoutWrapper>
            <NavigationContainer>
                <Stack.Navigator screenOptions={{ headerShown: false }}>
                    {user ? (
                        <>
                            {needsSmsSetup && (
                                <Stack.Screen name='SmsSetup'>
                                    {() => <SmsSetup onDone={() => setNeedsSmsSetup(false)} />}
                                </Stack.Screen>
                            )}
                            <Stack.Screen
                                name='Tab'
                                component={TabNavigator}
                                options={{ animation: 'slide_from_bottom' }}
                            />
                            <Stack.Screen name='Home' component={Home} />
                            <Stack.Screen name='Analytics' component={Analytics} />
                            <Stack.Screen name='Transcations' component={Transcations} />
                            <Stack.Screen name='Profile' component={Profile} />
                            <Stack.Screen name='SmsReview' component={SmsReview} />
                            <Stack.Screen
                                name='AddExpense'
                                component={AddExpense}
                                options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }}
                            />
                        </>
                    ) : (
                        <>
                            <Stack.Screen name='Login' component={LoginScreen} />
                            <Stack.Screen name='Signup' component={SignupScreen} />
                        </>
                    )}
                </Stack.Navigator>
            </NavigationContainer>
        </LayoutWrapper>
    );
}

const styles = StyleSheet.create({
    loader: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
