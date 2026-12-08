import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Icon, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Analytics from '@/src/screens/analytics/Analytics';
import Home from '@/src/screens/home/Home';
import Profile from '@/src/screens/profile/Profile';

const Tab = createBottomTabNavigator();

const TabNavigator = () => {
    const insets = useSafeAreaInsets();
    const theme = useTheme();
    const navigation = useNavigation();

    return (
        <View style={styles.root}>
            <Tab.Navigator
                screenOptions={({ route }) => ({
                    headerShown: false,

                    tabBarShowLabel: true,
                    tabBarActiveTintColor: theme.colors.primary,
                    tabBarInactiveTintColor: theme.colors.onSurfaceVariant,

                    tabBarLabelStyle: styles.label,

                    tabBarStyle: [
                        styles.tabBar,
                        {
                            backgroundColor: theme.colors.surface,
                            borderColor: theme.colors.outline,
                            bottom: 0,
                            height: 64 + insets.bottom,
                            paddingBottom: insets.bottom,
                        },
                    ],

                    tabBarIcon: ({ color }) => {
                        const size = 22;

                        if (route.name === 'Home') return <Icon source="home" size={size} color={color} />;
                        if (route.name === 'Analytics') return <Icon source="chart-bar" size={size} color={color} />;
                        if (route.name === 'Profile') return <Icon source="account" size={size} color={color} />;

                        return null;
                    },
                })}
            >
                <Tab.Screen name="Home" component={Home} />
                <Tab.Screen name="Analytics" component={Analytics} />
                <Tab.Screen name="Profile" component={Profile} />
            </Tab.Navigator>

            <TouchableOpacity
                activeOpacity={0.9}
                accessibilityRole="button"
                accessibilityLabel="Add expense"
                onPress={() => navigation.navigate('AddExpense' as never)}
                style={[
                    styles.fab,
                    {
                        backgroundColor: theme.colors.primary,
                        bottom: 78 + insets.bottom,
                    },
                ]}
            >
                <Icon source="plus" size={26} color={theme.colors.onPrimary} />
            </TouchableOpacity>
        </View>
    );
};

export default TabNavigator;

const styles = StyleSheet.create({
    root: {
        flex: 1,
    },
    tabBar: {
        position: 'absolute',
        left: 16,
        right: 16,
        borderRadius: 26,
        borderWidth: 1,
        borderTopWidth: 0,
        shadowOpacity: 0.10,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 10 },
        elevation: 10,
    },
    label: {
        fontSize: 12,
        marginTop: 2,
        fontWeight: '600',
    },
    fab: {
        position: 'absolute',
        right: 22,
        width: 56,
        height: 56,
        borderRadius: 28,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.2,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
        elevation: 12,
    },
});
