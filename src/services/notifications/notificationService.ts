import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';

import { localizeTitle } from '@/localization/datetime';
import { translate } from '@/localization/i18n';
import { keyValueStore } from '@/services/database';
import { describeMoment } from '@/services/intent';
import { log } from '@/services/logger';
import { currentSettings } from '@/store/settingsStore';
import type { NotificationPriority, ScreenshotRecord } from '@/types';

// Android Expo Go throws as soon as expo-notifications is imported, so it is
// only loaded in a real build. In Expo Go notifications do nothing.
const expoGo = isRunningInExpoGo();
const Notifications = (expoGo ? null : require('expo-notifications')) as typeof import('expo-notifications');

const CHANNEL_ID = 'recall-attention';
const LAST_NOTIFIED_KEY = 'notifications.lastSentAt';
const DAILY_COUNT_KEY = 'notifications.dailyCount';

/** Recall interrupts rarely, and never twice in quick succession. */
const MIN_GAP_MS = 20 * 60_000;
const MAX_PER_DAY = 4;

Notifications?.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export interface NotificationDecision {
  priority: NotificationPriority;
  title: string;
  body: string;
}

export interface NotificationService {
  ensurePermission(): Promise<boolean>;
  hasPermission(): Promise<boolean>;
  /** Returns `true` when a notification was actually posted. */
  notifyIfWorthIt(record: ScreenshotRecord): Promise<boolean>;
  scheduleReminder(record: ScreenshotRecord, at: number): Promise<string | null>;
  cancel(identifier: string): Promise<void>;
}

class ExpoNotificationService implements NotificationService {
  private channelReady = false;

  async hasPermission(): Promise<boolean> {
    const settings = await Notifications.getPermissionsAsync();
    return settings.granted || settings.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  }

  async ensurePermission(): Promise<boolean> {
    if (await this.hasPermission()) {
      await this.ensureChannel();
      return true;
    }

    const request = await Notifications.requestPermissionsAsync();
    const granted =
      request.granted || request.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;

    if (granted) await this.ensureChannel();
    return granted;
  }

  async notifyIfWorthIt(record: ScreenshotRecord): Promise<boolean> {
    const decision = decideNotification(record);
    if (decision.priority === 'none' || decision.priority === 'low') return false;

    if (!(await this.hasPermission())) return false;
    if (!(await this.withinBudget())) {
      log.debug('notifications', `suppressed "${decision.title}" — budget exhausted`);
      return false;
    }

    await this.ensureChannel();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: decision.title,
        body: decision.body,
        data: { screenshotId: record.id },
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
      trigger: null,
    });

    await this.recordSend();
    return true;
  }

  async scheduleReminder(record: ScreenshotRecord, at: number): Promise<string | null> {
    if (!(await this.ensurePermission())) return null;

    const seconds = Math.max(1, Math.round((at - Date.now()) / 1000));

    const language = currentSettings().language;

    return Notifications.scheduleNotificationAsync({
      content: {
        title: record.title
          ? localizeTitle(record.title, language)
          : translate(language, 'notifications.reminderTitle'),
        body: record.summary ?? translate(language, 'notifications.reminderBody'),
        data: { screenshotId: record.id },
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds,
      },
    });
  }

  async cancel(identifier: string): Promise<void> {
    await Notifications.cancelScheduledNotificationAsync(identifier);
  }

  private async ensureChannel(): Promise<void> {
    if (this.channelReady || Platform.OS !== 'android') return;

    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: translate(currentSettings().language, 'home.needsAttention'),
      importance: Notifications.AndroidImportance.DEFAULT,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
      vibrationPattern: [0, 120],
      lightColor: '#6950E5',
    });
    this.channelReady = true;
  }

  private async withinBudget(): Promise<boolean> {
    const now = Date.now();
    const lastSentAt = await keyValueStore.get<number>(LAST_NOTIFIED_KEY, 0);
    if (now - lastSentAt < MIN_GAP_MS) return false;

    const today = new Date().toDateString();
    const daily = await keyValueStore.get<{ day: string; count: number }>(DAILY_COUNT_KEY, {
      day: today,
      count: 0,
    });

    return daily.day !== today || daily.count < MAX_PER_DAY;
  }

  private async recordSend(): Promise<void> {
    const today = new Date().toDateString();
    const daily = await keyValueStore.get<{ day: string; count: number }>(DAILY_COUNT_KEY, {
      day: today,
      count: 0,
    });

    await keyValueStore.set(LAST_NOTIFIED_KEY, Date.now());
    await keyValueStore.set(DAILY_COUNT_KEY, {
      day: today,
      count: daily.day === today ? daily.count + 1 : 1,
    });
  }
}

/**
 * Turns a stored screenshot into notification copy.
 *
 * "Saved Sony WH-1000XM6 to Shopping" is not worth an interruption; "Flight
 * tomorrow at 8:35 AM" is. The priority carries that judgement.
 */
export function decideNotification(record: ScreenshotRecord): NotificationDecision {
  const language = currentSettings().language;
  const title = record.title
    ? localizeTitle(record.title, language)
    : translate(language, 'screenshotRow.newScreenshot');
  const analysis = record.analysis;

  if (!analysis || !record.needsAttention) {
    return { priority: 'none', title, body: record.summary ?? '' };
  }

  const dueAt = analysis.suggestedActions.find((action) => action.dueAt)?.dueAt;
  const due = dueAt ? Date.parse(dueAt) : NaN;

  if (Number.isFinite(due)) {
    const untilDue = due - Date.now();
    const when = describeMoment(due, language);

    if (untilDue <= 48 * 3_600_000) {
      return { priority: 'high', title: `${title} — ${when}`, body: record.summary ?? '' };
    }
    return { priority: 'medium', title, body: `${when}. ${record.summary ?? ''}`.trim() };
  }

  if (analysis.likelyIntent === 'reply_later' || analysis.likelyIntent === 'follow_up') {
    return {
      priority: 'medium',
      title,
      body: translate(language, 'notifications.replyBody'),
    };
  }

  return { priority: 'low', title, body: record.summary ?? '' };
}

const silentNotificationService: NotificationService = {
  // Nothing to ask for, so the settings switch still works.
  ensurePermission: async () => true,
  hasPermission: async () => false,
  notifyIfWorthIt: async () => false,
  scheduleReminder: async () => null,
  cancel: async () => {},
};

export const notificationService: NotificationService = expoGo
  ? silentNotificationService
  : new ExpoNotificationService();
