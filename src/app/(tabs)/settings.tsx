import { useCallback, useEffect, useState } from 'react';
import { Alert, Switch, View } from 'react-native';

import { Screen, SectionHeader, Separator } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { useTheme } from '@/hooks/use-theme';
import { localizeNumber } from '@/localization/datetime';
import { LANGUAGES, LANGUAGE_META } from '@/localization/languages';
import { cloudAnalysisAllowance, type CloudAllowance } from '@/services/billing';
import { hasCloudAnalysis } from '@/services/config';
import { resetDatabase } from '@/services/database';
import {
  isUsablePermission,
  mediaPermissions,
  screenshotMonitorService,
  screenshotQueue,
  type MediaPermissionStatus,
} from '@/services/screenshots';
import { notificationService } from '@/services/notifications/notificationService';
import ScreenshotMonitor from '@modules/screenshot-monitor';
import { useLibraryStore } from '@/store/libraryStore';
import { describePause, useSettingsStore, type PauseOption } from '@/store/settingsStore';

export default function SettingsScreen() {
  const settings = useSettingsStore();
  const refresh = useLibraryStore((state) => state.refresh);
  const { t, language } = useTranslation();

  const [permission, setPermission] = useState<MediaPermissionStatus>('undetermined');
  const [allowance, setAllowance] = useState<CloudAllowance | null>(null);

  const loadPermission = useCallback(async () => {
    setPermission(await mediaPermissions.getStatus());
  }, []);

  useEffect(() => {
    void loadPermission();
  }, [loadPermission]);

  useEffect(() => {
    if (!hasCloudAnalysis) return;
    // Re-read whenever the switch moves: turning it back on should not show a
    // count from before the screen was last opened.
    void cloudAnalysisAllowance().then(setAllowance, () => setAllowance(null));
  }, [settings.cloudAnalysis]);

  const pauseLabel = describePause(settings.pause, language);

  return (
    <Screen>
      <View className="px-5 pb-1 pt-4">
        <Text variant="title">{t('settings.title')}</Text>
      </View>

      <SectionHeader title={t('settings.sectionRecall')} />
      <Group>
        <SwitchRow
          label={t('settings.automaticDetection')}
          detail={t('settings.automaticDetectionDetail')}
          value={settings.automaticDetection}
          onChange={async (value) => {
            await settings.update({ automaticDetection: value });
            if (value) await screenshotMonitorService.start();
            else await screenshotMonitorService.stop();
          }}
        />
        <Separator className="ms-5" />
        <SwitchRow
          label={t('settings.notifications')}
          detail={t('settings.notificationsDetail')}
          value={settings.notifications}
          onChange={async (value) => {
            if (value) {
              const granted = await notificationService.ensurePermission();
              if (!granted) {
                Alert.alert(t('settings.notificationsOffTitle'), t('settings.notificationsOffBody'));
                return;
              }
            }
            await settings.update({ notifications: value });
          }}
        />
        <Separator className="ms-5" />
        <SwitchRow
          label={t('settings.sensitiveProtection')}
          detail={t('settings.sensitiveProtectionDetail')}
          value={settings.sensitiveContentProtection}
          onChange={(value) => settings.update({ sensitiveContentProtection: value })}
        />
      </Group>

      <SectionHeader title={t('settings.sectionNewScreenshots')} />
      <Group>
        <ChoiceRow
          label={t('settings.analyseAlways')}
          detail={t('settings.analyseAlwaysDetail')}
          selected={!settings.askBeforeAnalysing}
          onSelect={() => void settings.update({ askBeforeAnalysing: false })}
        />
        <Separator className="ms-5" />
        <ChoiceRow
          label={t('settings.analyseAsk')}
          detail={t('settings.analyseAskDetail')}
          selected={settings.askBeforeAnalysing}
          onSelect={() => void settings.update({ askBeforeAnalysing: true })}
        />
      </Group>

      <SectionHeader title={t('settings.language')} />
      <Group>
        {LANGUAGES.map((code, index) => (
          <View key={code}>
            {index > 0 ? <Separator className="ms-5" /> : null}
            <ChoiceRow
              label={LANGUAGE_META[code].nativeLabel}
              selected={code === language}
              onSelect={() => void settings.setLanguage(code)}
            />
          </View>
        ))}
      </Group>

      <SectionHeader title={pauseLabel ? t('settings.sectionPaused') : t('settings.sectionPause')} />
      <Group>
        {pauseLabel ? (
          <ActionRow
            label={t('settings.resume')}
            detail={pauseLabel}
            onPress={async () => {
              await settings.resume();
              await screenshotMonitorService.start();
            }}
          />
        ) : (
          <ActionRow
            label={t('settings.pause')}
            detail={t('settings.pauseDetail')}
            onPress={() => promptPause(t, settings.pauseFor)}
          />
        )}
      </Group>

      <SectionHeader title={t('settings.sectionAccess')} />
      <Group>
        <ActionRow
          label={t('settings.photoLibrary')}
          detail={describePermission(t, permission)}
          onPress={async () => {
            if (permission === 'undetermined' || permission === 'denied') {
              const next = await mediaPermissions.request();
              setPermission(next);
              if (isUsablePermission(next)) await screenshotMonitorService.start();
              return;
            }
            await mediaPermissions.openSettings();
          }}
        />
        <Separator className="ms-5" />
        <InfoRow
          label={t('settings.detector')}
          detail={
            ScreenshotMonitor.isAvailable
              ? t('settings.detectorLinked', { status: screenshotMonitorService.getStatus() })
              : t('settings.detectorNotLinked')
          }
        />
        <Separator className="ms-5" />
        <InfoRow
          label={t('settings.analyzer')}
          detail={t(
            hasCloudAnalysis && settings.cloudAnalysis
              ? 'settings.analyzerOnline'
              : 'settings.analyzerLocalOnly'
          )}
        />
      </Group>

      <SectionHeader title={t('settings.sectionAnalysis')} />
      <Group>
        <SwitchRow
          label={t('settings.cloudAnalysis')}
          detail={
            hasCloudAnalysis
              ? t('settings.cloudAnalysisDetail')
              : t('settings.cloudAnalysisUnavailable')
          }
          value={hasCloudAnalysis && settings.cloudAnalysis}
          onChange={(value) => settings.update({ cloudAnalysis: value })}
          disabled={!hasCloudAnalysis}
        />
        {hasCloudAnalysis && settings.cloudAnalysis && allowance ? (
          <>
            <Separator className="ms-5" />
            <InfoRow
              label={t('settings.cloudAnalysis')}
              detail={
                allowance.total <= 0
                  ? t('settings.cloudRemainingFree')
                  : allowance.remaining > 0
                    ? t('settings.cloudRemaining', {
                        remaining: localizeNumber(allowance.remaining, language),
                        total: localizeNumber(allowance.total, language),
                      })
                    : t('settings.cloudRemainingNone')
              }
            />
          </>
        ) : null}
      </Group>

      <SectionHeader title={t('settings.sectionSync')} />
      <Group>
        <SwitchRow
          label={t('settings.cloudSync')}
          detail={t('settings.cloudSyncDetail')}
          value={settings.cloudSync}
          onChange={(value) => settings.update({ cloudSync: value })}
        />
      </Group>

      <SectionHeader title={t('settings.sectionMaintenance')} />
      <Group>
        <ActionRow
          label={t('settings.retryFailed')}
          detail={t('settings.retryFailedDetail')}
          onPress={async () => {
            const count = await screenshotQueue.retryFailed();
            Alert.alert(
              count ? t('settings.queued') : t('settings.nothingToRetry'),
              count ? t('settings.queuedBody', { count }) : undefined
            );
          }}
        />
        <Separator className="ms-5" />
        <ActionRow
          label={t('settings.reset')}
          detail={t('settings.resetDetail')}
          destructive
          onPress={() =>
            Alert.alert(t('settings.resetPromptTitle'), t('settings.resetPromptBody'), [
              { text: t('common.cancel'), style: 'cancel' },
              {
                text: t('settings.resetConfirm'),
                style: 'destructive',
                onPress: async () => {
                  await resetDatabase();
                  await ScreenshotMonitor.resetProcessedState();
                  await refresh();
                },
              },
            ])
          }
        />
      </Group>

      <View className="px-5 pb-6 pt-8">
        <Text variant="footnote" tone="tertiary">
          {t('app.tagline')}
        </Text>
      </View>
    </Screen>
  );
}

function promptPause(
  t: ReturnType<typeof useTranslation>['t'],
  pauseFor: (option: PauseOption) => Promise<void>
) {
  Alert.alert(t('settings.pausePromptTitle'), t('settings.pausePromptBody'), [
    { text: t('settings.pauseHour'), onPress: () => void pauseAndStop(pauseFor, 'hour') },
    { text: t('settings.pauseTomorrow'), onPress: () => void pauseAndStop(pauseFor, 'tomorrow') },
    { text: t('settings.pauseIndefinite'), onPress: () => void pauseAndStop(pauseFor, 'indefinite') },
    { text: t('common.cancel'), style: 'cancel' },
  ]);
}

async function pauseAndStop(
  pauseFor: (option: PauseOption) => Promise<void>,
  option: PauseOption
): Promise<void> {
  await pauseFor(option);
  await screenshotMonitorService.stop();
}

function describePermission(
  t: ReturnType<typeof useTranslation>['t'],
  status: MediaPermissionStatus
): string {
  switch (status) {
    case 'granted':
      return t('settings.permissionGranted');
    case 'limited':
      return t('settings.permissionLimited');
    case 'denied':
      return t('settings.permissionDenied');
    case 'blocked':
      return t('settings.permissionBlocked');
    default:
      return t('settings.permissionUndetermined');
  }
}

function Group({ children }: { children: React.ReactNode }) {
  return (
    <View className="mx-5 overflow-hidden rounded-card border border-hairline bg-paper-raised dark:border-hairline-dark dark:bg-night-raised">
      {children}
    </View>
  );
}

function SwitchRow({
  label,
  detail,
  value,
  onChange,
  disabled,
}: {
  label: string;
  detail: string;
  value: boolean;
  onChange: (value: boolean) => void | Promise<void>;
  disabled?: boolean;
}) {
  const theme = useTheme();

  return (
    <View className="flex-row items-center gap-4 px-5 py-4">
      <View className="flex-1">
        <Text variant="body" tone={disabled ? 'tertiary' : undefined}>
          {label}
        </Text>
        <Text variant="footnote" tone="tertiary" className="mt-1">
          {detail}
        </Text>
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={(next) => void onChange(next)}
        trackColor={{ true: theme.accent, false: theme.hairline }}
      />
    </View>
  );
}

function ChoiceRow({
  label,
  detail,
  selected,
  onSelect,
}: {
  label: string;
  detail?: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <Touchable onPress={onSelect} className="flex-row items-center gap-4 px-5 py-4">
      <View className="flex-1">
        <Text variant="body">{label}</Text>
        {detail ? (
          <Text variant="footnote" tone="tertiary" className="mt-1">
            {detail}
          </Text>
        ) : null}
      </View>
      {selected ? (
        <Text variant="callout" tone="accent" className="font-medium">
          ✓
        </Text>
      ) : null}
    </Touchable>
  );
}

function ActionRow({
  label,
  detail,
  onPress,
  destructive,
}: {
  label: string;
  detail: string;
  onPress: () => void;
  destructive?: boolean;
}) {
  return (
    <Touchable onPress={onPress} className="px-5 py-4">
      <Text variant="body" tone={destructive ? 'warn' : 'accent'}>
        {label}
      </Text>
      <Text variant="footnote" tone="tertiary" className="mt-1">
        {detail}
      </Text>
    </Touchable>
  );
}

function InfoRow({ label, detail }: { label: string; detail: string }) {
  return (
    <View className="px-5 py-4">
      <Text variant="body">{label}</Text>
      <Text variant="footnote" tone="tertiary" className="mt-1">
        {detail}
      </Text>
    </View>
  );
}
