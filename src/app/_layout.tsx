import 'react-native-gesture-handler';

import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';
import { ActiveWorkoutProvider } from '@/context/ActiveWorkoutContext';
import { ServerConnectionProvider, useServerConnection } from '@/context/ServerConnectionContext';
import { leaveSettings } from '@/lib/settingsNavigation';

export default function RootLayout() {
  return (
    <ServerConnectionProvider>
      <AppNavigator />
    </ServerConnectionProvider>
  );
}

function SettingsBackButton() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      accessibilityHint="Return to LiftFlow"
      onPress={() => leaveSettings(router)}
      hitSlop={4}
      style={({ pressed }) => [styles.settingsBackButton, pressed && styles.backPressed]}
    >
      <Ionicons name="chevron-back" size={23} color={colors.primary} />
      <Text style={styles.backLabel}>Back</Text>
    </Pressable>
  );
}

function AppNavigator() {
  const { ready, session } = useServerConnection();
  if (!ready) {
    return (
      <View style={styles.loading}>
        <StatusBar style="light" />
        <ActivityIndicator color={colors.primary} size="large" />
        <Text style={styles.loadingText}>Opening LiftFlow…</Text>
      </View>
    );
  }

  return (
    <ActiveWorkoutProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.background },
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }}
      >
        <Stack.Protected guard={!session}>
          <Stack.Screen name="connect" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={Boolean(session)}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="settings"
            options={{
              title: 'Settings',
              presentation: 'card',
              headerBackVisible: false,
              headerLeft: () => <SettingsBackButton />,
            }}
          />
          <Stack.Screen
            name="active-workout"
            options={{
              headerShown: false,
              presentation: 'fullScreenModal',
              gestureEnabled: true,
            }}
          />
        </Stack.Protected>
      </Stack>
    </ActiveWorkoutProvider>
  );
}

const styles = StyleSheet.create({
  settingsBackButton: {
    minHeight: 44,
    minWidth: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingRight: 6,
  },
  backLabel: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '600',
  },
  backPressed: { opacity: 0.65 },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    backgroundColor: colors.background,
  },
  loadingText: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
});
