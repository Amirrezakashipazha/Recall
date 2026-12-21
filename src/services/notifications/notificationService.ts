import ScreenshotMonitor from '@modules/screenshot-monitor';
import { isRunningInExpoGo } from 'expo';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { formatClock, localizeTitle } from '@/localization/datetime';
import { translate } from '@/localization/i18n';
import { isRTLLanguage } from '@/localization/languages';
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
/** Separate, because only a high-importance channel pops up with its buttons. */
const ASK_CHANNEL_ID = 'recall-ask';
// expo-notifications does not allow `-` or `:` in a category id.
const ASK_CATEGORY = 'askToAnalyse';
const ASK_PREFIX = 'ask-';
const ACTION_YES = 'analyse';
const ACTION_NO = 'skip';
const ANSWER_TASK = 'recall-answer';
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
  /** Says that no more free automatic reminders are left this month. */
  notifyReminderLimit(): Promise<void>;
  cancel(identifier: string): Promise<void>;
  /** Asks whether to analyse a new screenshot, with the answers as buttons. */
  askToAnalyse(record: ScreenshotRecord): Promise<void>;
  dismissQuestion(assetId: string): Promise<void>;
  /** Call while the bundle loads: a button can start the app with no screen. */
  listenForAnswers(handler: AnswerHandler): void;
}

type AnswerHandler = (assetId: string, analyse: boolean) => Promise<void>;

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

  async notifyReminderLimit(): Promise<void> {
    const { language } = currentSettings();
    await this.ensureChannel();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: translate(language, 'notifications.limitTitle'),
        body: translate(language, 'notifications.limitBody'),
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
      trigger: null,
    });
  }

  async cancel(identifier: string): Promise<void> {
    await Notifications.cancelScheduledNotificationAsync(identifier);
  }

  async askToAnalyse(record: ScreenshotRecord): Promise<void> {
    const { language, notifications } = currentSettings();
    if (!notifications || !(await this.hasPermission())) return;

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ASK_CHANNEL_ID, {
        name: translate(language, 'ask.channel'),
        importance: Notifications.AndroidImportance.HIGH,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
      });
    }
    // Android hides ordinary buttons until the notification is expanded.
    const shown = await ScreenshotMonitor.showQuestion({
      assetId: record.assetId,
      channelId: ASK_CHANNEL_ID,
      title: translate(language, 'ask.title'),
      yes: translate(language, 'ask.yes'),
      no: translate(language, 'ask.no'),
      rtl: isRTLLanguage(language),
    });
    if (shown) return;

    await Notifications.setNotificationCategoryAsync(ASK_CATEGORY, [
      {
        identifier: ACTION_YES,
        buttonTitle: translate(language, 'ask.yes'),
        options: { opensAppToForeground: false },
      },
      {
        identifier: ACTION_NO,
        buttonTitle: translate(language, 'ask.no'),
        options: { opensAppToForeground: false },
      },
    ]);

    await Notifications.scheduleNotificationAsync({
      identifier: ASK_PREFIX + record.assetId,
      content: {
        title: translate(language, 'ask.title'),
        body: translate(language, 'ask.body', {
          time: formatClock(new Date(record.createdAt), language),
        }),
        categoryIdentifier: ASK_CATEGORY,
      },
      trigger: Platform.OS === 'android' ? { channelId: ASK_CHANNEL_ID } : null,
    });
  }

  async dismissQuestion(assetId: string): Promise<void> {
    await ScreenshotMonitor.dismissQuestion(assetId);
    await Notifications.dismissNotificationAsync(ASK_PREFIX + assetId);
  }

  listenForAnswers(handler: AnswerHandler): void {
    if (Platform.OS === 'web') return;

    const handle = async (response: {
      actionIdentifier: string;
      notification: { request: { identifier: string } };
    }): Promise<void> => {
      const { actionIdentifier: action } = response;
      const { identifier } = response.notification.request;
      // Tapping the notification itself only opens Recall, which asks again there.
      if (!identifier.startsWith(ASK_PREFIX)) return;
      if (action !== ACTION_YES && action !== ACTION_NO) return;
      await handler(identifier.slice(ASK_PREFIX.length), action === ACTION_YES);
    };

    Notifications.addNotificationResponseReceivedListener((response) => void handle(response));

    if (Platform.OS !== 'android') return;
    // Android reports a button pressed while the app is closed only to a task.
    TaskManager.defineTask<import('expo-notifications').NotificationTaskPayload>(
      ANSWER_TASK,
      async ({ data }) => {
        if (data && 'actionIdentifier' in data) await handle(data);
      }
    );
    Notifications.registerTaskAsync(ANSWER_TASK).catch((error) =>
      log.warn('notifications', 'could not register the answer task', error)
    );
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
  notifyReminderLimit: async () => {},
  cancel: async () => {},
  askToAnalyse: async () => {},
  dismissQuestion: async () => {},
  listenForAnswers: () => {},
};

export const notificationService: NotificationService = expoGo
  ? silentNotificationService
  : new ExpoNotificationService();
