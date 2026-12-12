import '@/global.css';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { UndoToast } from '@/components/undo-toast';
import { Colors } from '@/constants/theme';
import { useThemeName } from '@/hooks/use-theme';
import { bootstrapRecall } from '@/services/bootstrap';
import { log } from '@/services/logger';
import { useSettingsStore } from '@/store/settingsStore';

SplashScreen.preventAutoHideAsync();

function navigationTheme(scheme: 'light' | 'dark') {
  const palette = Colors[scheme];
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;

  return {
    ...base,
    colors: {
      ...base.colors,
      background: palette.background,
      card: palette.background,
      text: palette.text,
      border: palette.hairline,
      primary: palette.accent,
    },
  };
}

export default function RootLayout() {
  const scheme = useThemeName();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    bootstrapRecall()
      .catch((error) => log.error('bootstrap', 'failed to start Recall', error))
      .finally(() => setReady(true));
  }, []);

  useOnboardingGate(ready);

  if (!ready) return null;

  // The splash is hidden only once something is on screen behind it.
  return (
    <GestureHandlerRootView
      style={{ flex: 1 }}
      onLayout={() => {
        log.info('bootstrap', 'first screen laid out, hiding splash');
        void SplashScreen.hideAsync();
      }}>
      <SafeAreaProvider>
        <ThemeProvider value={navigationTheme(scheme)}>
          <StatusBar style="auto" />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="onboarding/index" options={{ gestureEnabled: false }} />
            <Stack.Screen
              name="screenshot/[id]"
              options={{ presentation: 'card', headerShown: false }}
            />
            <Stack.Screen name="collection/[category]" options={{ headerShown: false }} />
          </Stack>
          <UndoToast />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Sends first-time users to onboarding, and keeps everyone else out of it.
 *
 * Recall cannot do anything at all until photo access is granted, so this is a
 * gate rather than a suggestion. Web has no photo-library concept at all (see
 * mediaPermissions.web.ts) — the intro and permission ask would have nothing
 * to grant, so web skips straight past the gate.
 */
function useOnboardingGate(ready: boolean) {
  const router = useRouter();
  const segments = useSegments();
  const hydrated = useSettingsStore((state) => state.hydrated);
  const completed = useSettingsStore((state) => state.onboardingCompleted);

  useEffect(() => {
    if (!ready || !hydrated) return;
    if (Platform.OS === 'web') return;

    const inOnboarding = segments[0] === 'onboarding';

    if (!completed && !inOnboarding) {
      router.replace('/onboarding');
    } else if (completed && inOnboarding) {
      router.replace('/');
    }
  }, [completed, hydrated, ready, router, segments]);
}
