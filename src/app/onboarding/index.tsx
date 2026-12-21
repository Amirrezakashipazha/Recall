import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { log } from '@/services/logger';
import { notificationService } from '@/services/notifications/notificationService';
import {
  canRequestPhotoAccess,
  isUsablePermission,
  mediaPermissions,
  screenshotMonitorService,
} from '@/services/screenshots';
import { useSettingsStore } from '@/store/settingsStore';

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, isRTL } = useTranslation();

  const EXAMPLES: [string, string][] = [
    [t('onboarding.example1From'), t('onboarding.example1To')],
    [t('onboarding.example2From'), t('onboarding.example2To')],
    [t('onboarding.example3From'), t('onboarding.example3To')],
    [t('onboarding.example4From'), t('onboarding.example4To')],
  ];

  const [page, setPage] = useState(0);
  const [permissionBlocked, setPermissionBlocked] = useState(false);

  const update = useSettingsStore((state) => state.update);

  // The next page comes from the side the reader is heading to.
  const enter = isRTL ? SlideInLeft : SlideInRight;
  const exit = isRTL ? SlideOutRight : SlideOutLeft;

  const requestAccess = async () => {
    if (!canRequestPhotoAccess) {
      log.warn('onboarding', 'photo access is unavailable in Expo Go, continuing without it');
      setPage(4);
      return;
    }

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
    setPage(4);
  };

  const finish = async () => {
    await update({ onboardingCompleted: true });
    router.replace('/');
  };

  return (
    <View className="flex-1 bg-paper dark:bg-night" style={{ paddingTop: insets.top }}>
      <View className="flex-1 overflow-hidden">
        <Animated.View
          key={page}
          entering={page > 0 ? enter : undefined}
          exiting={exit}
          style={StyleSheet.absoluteFill}>
          {page === 0 ? (
            <Page>
              <Text variant="display">{t('onboarding.page1Title')}</Text>
              <Text variant="body" tone="secondary" className="mt-4">
                {t('onboarding.page1Body')}
              </Text>
            </Page>
          ) : null}

          {page === 1 ? (
            <Page>
              <Text variant="title">{t('onboarding.page2Title')}</Text>

              <View className="mt-8 gap-3">
                {[t('onboarding.step1'), t('onboarding.step2'), t('onboarding.step3')].map((step, index) => (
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
                ))}
              </View>

              <View className="mt-10 gap-2.5">
                {EXAMPLES.map(([from, to]) => (
                  <View key={from} className="flex-row items-center gap-3">
                    <Text variant="callout" tone="secondary" className="w-24">
                      {from}
                    </Text>
                    <Text variant="callout" tone="tertiary">
                      {isRTL ? '←' : '→'}
                    </Text>
                    <Text variant="callout">{to}</Text>
                  </View>
                ))}
              </View>
            </Page>
          ) : null}

          {page === 2 ? (
            <Page>
              <Text variant="display">{t('onboarding.page3Title')}</Text>
              <Text variant="body" tone="secondary" className="mt-5">
                {t('onboarding.page3Body1')}
              </Text>
              <Text variant="body" tone="secondary" className="mt-2">
                {t('onboarding.page3Body2')}
              </Text>
            </Page>
          ) : null}

          {page === 3 ? (
            <Page>
              <Text variant="title">{t('onboarding.page4Title')}</Text>
              <Text variant="body" tone="secondary" className="mt-5">
                {t('onboarding.page4Body')}
              </Text>
              <Text variant="footnote" tone="tertiary" className="mt-4">
                {t('onboarding.page4Detail')}
              </Text>

              {permissionBlocked ? (
                <Animated.View entering={FadeIn} className="mt-8">
                  <Text variant="footnote" tone="warn">
                    {t('onboarding.permissionBlocked')}
                  </Text>
                  <Touchable
                    onPress={() => void mediaPermissions.openSettings()}
                    className="mt-3 self-start">
                    <Text variant="footnote" tone="accent">
                      {t('onboarding.openDeviceSettings')}
                    </Text>
                  </Touchable>
                </Animated.View>
              ) : null}
            </Page>
          ) : null}

          {page === 4 ? (
            <Page>
              <Text variant="display">{t('onboarding.page5Title')}</Text>
              <Text variant="body" tone="secondary" className="mt-5">
                {t('onboarding.page5Body1')}
              </Text>
              <Text variant="body" tone="secondary">
                {t('onboarding.page5Body2')}
              </Text>
            </Page>
          ) : null}
        </Animated.View>
      </View>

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
          <Button label={t('onboarding.continue')} onPress={() => setPage(page + 1)} />
        ) : page === 3 ? (
          <Button label={t('onboarding.enableRecall')} onPress={() => void requestAccess()} />
        ) : (
          <Button label={t('onboarding.start')} onPress={() => void finish()} />
        )}
      </View>
    </View>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <View className="flex-1 justify-center px-8">
      {children}
    </View>
  );
}
