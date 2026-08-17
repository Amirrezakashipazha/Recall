import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { log } from '@/services/logger';
import { notificationService } from '@/services/notifications/notificationService';
import { isUsablePermission, mediaPermissions, screenshotMonitorService } from '@/services/screenshots';
import { useSettingsStore } from '@/store/settingsStore';

const EXAMPLES: [string, string][] = [
  ['Sneakers', 'Shopping'],
  ['Restaurant', 'Places'],
  ['Message', 'Reply later'],
  ['Flight', 'Travel'],
];

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const scroller = useRef<ScrollView>(null);
  const [page, setPage] = useState(0);
  const [permissionBlocked, setPermissionBlocked] = useState(false);

  const update = useSettingsStore((state) => state.update);

  const goTo = (index: number) => {
    setPage(index);
    scroller.current?.scrollTo({ x: index * width, animated: true });
  };

  const requestAccess = async () => {
    const status = await mediaPermissions.request();

    if (!isUsablePermission(status)) {
      setPermissionBlocked(true);
      log.warn('onboarding', `photo access not granted: ${status}`);
      return;
    }

    setPermissionBlocked(false);
    // Notifications are optional — a decline here must not block onboarding.
    await notificationService.ensurePermission().catch(() => false);
    await screenshotMonitorService.start();
    goTo(4);
  };

  const finish = async () => {
    await update({ onboardingCompleted: true });
    router.replace('/');
  };

  return (
    <View className="flex-1 bg-paper dark:bg-night" style={{ paddingTop: insets.top }}>
      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}>
        <Page width={width}>
          <Text variant="display">Screenshot anything.</Text>
          <Text variant="body" tone="secondary" className="mt-4">
            Recall remembers what matters.
          </Text>
        </Page>

        <Page width={width}>
          <Text variant="title">One screenshot, three steps.</Text>

          <View className="mt-8 gap-3">
            {['You take a screenshot', 'Recall understands it', 'It gets organised'].map(
              (step, index) => (
                <Animated.View
                  key={step}
                  entering={FadeInDown.delay(index * 90)}
                  className="flex-row items-center gap-3">
                  <View className="h-6 w-6 items-center justify-center rounded-full border border-hairline dark:border-hairline-dark">
                    <Text variant="caption" tone="tertiary">
                      {index + 1}
                    </Text>
                  </View>
                  <Text variant="body">{step}</Text>
                </Animated.View>
              )
            )}
          </View>

          <View className="mt-10 gap-2.5">
            {EXAMPLES.map(([from, to]) => (
              <View key={from} className="flex-row items-center gap-3">
                <Text variant="callout" tone="secondary" className="w-24">
                  {from}
                </Text>
                <Text variant="callout" tone="tertiary">
                  →
                </Text>
                <Text variant="callout">{to}</Text>
              </View>
            ))}
          </View>
        </Page>

        <Page width={width}>
          <Text variant="display">No uploads.{'\n'}No organising.</Text>
          <Text variant="body" tone="secondary" className="mt-5">
            Take screenshots exactly like you already do.
          </Text>
          <Text variant="body" tone="secondary" className="mt-2">
            Recall handles everything else.
          </Text>
        </Page>

        <Page width={width}>
          <Text variant="title">One permission.</Text>
          <Text variant="body" tone="secondary" className="mt-5">
            Recall needs access to detect new screenshots and organise them automatically.
          </Text>
          <Text variant="footnote" tone="tertiary" className="mt-4">
            It only ever reads screenshots — and anything that looks sensitive never leaves your
            device.
          </Text>

          {permissionBlocked ? (
            <Animated.View entering={FadeIn} className="mt-8">
              <Text variant="footnote" tone="warn">
                Recall was not granted full photo access. Automatic discovery can’t work without it.
              </Text>
              <Touchable
                onPress={() => void mediaPermissions.openSettings()}
                className="mt-3 self-start">
                <Text variant="footnote" tone="accent">
                  Open device settings
                </Text>
              </Touchable>
            </Animated.View>
          ) : null}
        </Page>

        <Page width={width}>
          <Text variant="display">You’re all set.</Text>
          <Text variant="body" tone="secondary" className="mt-5">
            Just take screenshots.
          </Text>
          <Text variant="body" tone="secondary">
            Recall handles the rest.
          </Text>
        </Page>
      </ScrollView>

      <View className="px-8" style={{ paddingBottom: insets.bottom + 24 }}>
        <View className="mb-6 flex-row justify-center gap-1.5">
          {[0, 1, 2, 3, 4].map((index) => (
            <View
              key={index}
              className={`h-1.5 rounded-full ${
                index === page
                  ? 'w-5 bg-ink dark:bg-white'
                  : 'w-1.5 bg-hairline dark:bg-hairline-dark'
              }`}
            />
          ))}
        </View>

        {page < 3 ? (
          <Button label="Continue" onPress={() => goTo(page + 1)} />
        ) : page === 3 ? (
          <Button label="Enable Recall" onPress={() => void requestAccess()} />
        ) : (
          <Button label="Start using Recall" onPress={() => void finish()} />
        )}
      </View>
    </View>
  );
}

function Page({ width, children }: { width: number; children: React.ReactNode }) {
  return (
    <View style={{ width }} className="flex-1 justify-center px-8">
      {children}
    </View>
  );
}
