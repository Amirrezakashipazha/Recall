import { useCallback, useEffect, useState } from 'react';
import { Alert, Switch, View } from 'react-native';

import { Screen, SectionHeader, Separator } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/hooks/use-theme';
import { getAIService } from '@/services/ai';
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

  const [permission, setPermission] = useState<MediaPermissionStatus>('undetermined');

  const loadPermission = useCallback(async () => {
    setPermission(await mediaPermissions.getStatus());
  }, []);

  useEffect(() => {
    void loadPermission();
  }, [loadPermission]);

  const pauseLabel = describePause(settings.pause);

  return (
    <Screen>
      <View className="px-5 pb-1 pt-4">
        <Text variant="title">Settings</Text>
      </View>

      <SectionHeader title="Recall" />
      <Group>
        <SwitchRow
          label="Automatic screenshot detection"
          detail="Finds new screenshots without you doing anything."
          value={settings.automaticDetection}
          onChange={async (value) => {
            await settings.update({ automaticDetection: value });
            if (value) await screenshotMonitorService.start();
            else await screenshotMonitorService.stop();
          }}
        />
        <Separator className="ml-5" />
        <SwitchRow
          label="Notifications"
          detail="Only for time-sensitive things, at most a few a day."
          value={settings.notifications}
          onChange={async (value) => {
            if (value) {
              const granted = await notificationService.ensurePermission();
              if (!granted) {
                Alert.alert(
                  'Notifications are off',
                  'Turn them on for Recall in your device settings.'
                );
                return;
              }
            }
            await settings.update({ notifications: value });
          }}
        />
        <Separator className="ml-5" />
        <SwitchRow
          label="Sensitive content protection"
          detail="Screenshots that look like passwords, codes or documents stay on this device."
          value={settings.sensitiveContentProtection}
          onChange={(value) => settings.update({ sensitiveContentProtection: value })}
        />
      </Group>

      <SectionHeader title={pauseLabel ? 'Paused' : 'Pause Recall'} />
      <Group>
        {pauseLabel ? (
          <ActionRow
            label="Resume Recall"
            detail={pauseLabel}
            onPress={async () => {
              await settings.resume();
              await screenshotMonitorService.start();
            }}
          />
        ) : (
          <ActionRow
            label="Pause Recall"
            detail="Stop discovering new screenshots for a while."
            onPress={() => promptPause(settings.pauseFor)}
          />
        )}
      </Group>

      <SectionHeader title="Access" />
      <Group>
        <ActionRow
          label="Photo library"
          detail={describePermission(permission)}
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
        <Separator className="ml-5" />
        <InfoRow
          label="Screenshot detector"
          detail={
            ScreenshotMonitor.isAvailable
              ? `Native module linked · ${screenshotMonitorService.getStatus()}`
              : 'Not linked — build a development client'
          }
        />
        <Separator className="ml-5" />
        <InfoRow
          label="Analyzer"
          detail={
            getAIService().name === 'vision'
              ? 'AI Vision API'
              : 'Mock analyzer — no screenshots leave this device'
          }
        />
      </Group>

      <SectionHeader title="Sync" />
      <Group>
        <SwitchRow
          label="Back up to Supabase"
          detail="Uploads titles and analysis only. Screenshots never leave the device."
          value={settings.cloudSync}
          onChange={(value) => settings.update({ cloudSync: value })}
        />
      </Group>

      <SectionHeader title="Maintenance" />
      <Group>
        <ActionRow
          label="Retry failed analyses"
          detail="Put everything that failed back in the queue."
          onPress={async () => {
            const count = await screenshotQueue.retryFailed();
            Alert.alert(
              count ? 'Queued' : 'Nothing to retry',
              count ? `${count} screenshot${count === 1 ? '' : 's'} queued again.` : undefined
            );
          }}
        />
        <Separator className="ml-5" />
        <ActionRow
          label="Reset Recall"
          detail="Clears everything Recall has organised. Your screenshots are untouched."
          destructive
          onPress={() =>
            Alert.alert(
              'Reset Recall?',
              'Everything Recall has organised will be deleted. Your photo library is not affected.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Reset',
                  style: 'destructive',
                  onPress: async () => {
                    await resetDatabase();
                    await ScreenshotMonitor.resetProcessedState();
                    await refresh();
                  },
                },
              ]
            )
          }
        />
      </Group>

      <View className="px-5 pb-6 pt-8">
        <Text variant="footnote" tone="tertiary">
          Take the screenshot. Recall handles the rest.
        </Text>
      </View>
    </Screen>
  );
}

function promptPause(pauseFor: (option: PauseOption) => Promise<void>) {
  Alert.alert('Pause Recall', 'Recall will stop discovering new screenshots.', [
    { text: '1 hour', onPress: () => void pauseAndStop(pauseFor, 'hour') },
    { text: 'Until tomorrow', onPress: () => void pauseAndStop(pauseFor, 'tomorrow') },
    { text: 'Until I turn it back on', onPress: () => void pauseAndStop(pauseFor, 'indefinite') },
    { text: 'Cancel', style: 'cancel' },
  ]);
}

async function pauseAndStop(
  pauseFor: (option: PauseOption) => Promise<void>,
  option: PauseOption
): Promise<void> {
  await pauseFor(option);
  await screenshotMonitorService.stop();
}

function describePermission(status: MediaPermissionStatus): string {
  switch (status) {
    case 'granted':
      return 'Full access — Recall can find new screenshots';
    case 'limited':
      return 'Limited access — automatic discovery will not work';
    case 'denied':
      return 'Not granted yet';
    case 'blocked':
      return 'Blocked — change it in device settings';
    default:
      return 'Not requested yet';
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
}: {
  label: string;
  detail: string;
  value: boolean;
  onChange: (value: boolean) => void | Promise<void>;
}) {
  const theme = useTheme();

  return (
    <View className="flex-row items-center gap-4 px-5 py-4">
      <View className="flex-1">
        <Text variant="body">{label}</Text>
        <Text variant="footnote" tone="tertiary" className="mt-1">
          {detail}
        </Text>
      </View>
      <Switch
        value={value}
        onValueChange={(next) => void onChange(next)}
        trackColor={{ true: theme.accent, false: theme.hairline }}
      />
    </View>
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
