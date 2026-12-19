import './fontPatch'; // first: the design font for every style
import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from './auth';
import { AppProvider } from './AppContext';
import LoginScreen from './screens/LoginScreen';
import HomeScreen from './screens/HomeScreen';
import TimelineScreen from './screens/TimelineScreen';
import CreateScreen from './screens/CreateScreen';
import FamilyScreen from './screens/FamilyScreen';
import MyLifeScreen from './screens/MyLifeScreen';
import ProfileScreen from './screens/ProfileScreen';
import { colors, isDark } from './theme';
import GlassTabBar, { BlurScreen } from './GlassTabBar';
import { navRef } from './nav';

const Tab = createBottomTabNavigator();

// Tab name -> Ionicons name (the outline version is used when the tab is not open)
const TABS = {
  Home: 'home',
  Timeline: 'calendar',
  Create: 'add',
  MyLife: 'grid',
  Family: 'people',
};
const LABELS = { MyLife: 'My Life' };
// Screens without a tab button. Profile opens from your photo on Home and My Life.
const HIDDEN = ['Profile'];

const navTheme = { ...DefaultTheme, dark: isDark, colors: { ...DefaultTheme.colors, background: colors.paper, card: colors.surface, text: colors.ink, border: colors.line, primary: colors.pink } };

function Tabs() {
  return (
    <NavigationContainer theme={navTheme} ref={navRef}>
      {/* Each tab's screen sits inside a blur target so the glass bar can blur it on Android. */}
      <Tab.Navigator
        tabBar={(props) => <GlassTabBar {...props} icons={TABS} labels={LABELS} hidden={HIDDEN} />}
        screenOptions={{ headerShown: false }}
        backBehavior="history"
        screenLayout={({ children, route }) => <BlurScreen name={route.name}>{children}</BlurScreen>}
      >
        <Tab.Screen name="Home" component={HomeScreen} />
        <Tab.Screen name="Timeline" component={TimelineScreen} />
        <Tab.Screen name="Create" component={CreateScreen} />
        <Tab.Screen name="MyLife" component={MyLifeScreen} />
        <Tab.Screen name="Family" component={FamilyScreen} />
        <Tab.Screen name="Profile" component={ProfileScreen} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

function Root() {
  const { user, ready } = useAuth();
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper }}>
        <ActivityIndicator color={colors.pink} />
      </View>
    );
  }
  if (!user) return <LoginScreen />;
  // key={user.uid} restarts the app state when a different person signs in
  return (
    <AppProvider key={user.uid}>
      <Tabs />
    </AppProvider>
  );
}

export default function Main() {
  return (
    <SafeAreaProvider>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AuthProvider>
        <Root />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
