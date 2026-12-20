import { formatClock, formatMonthDay, formatWeekday } from '@/localization/datetime';
import { translate } from '@/localization/i18n';
import type { Language, NotificationPriority, ScreenshotAnalysis, SuggestedAction } from '@/types';

export interface AttentionVerdict {
  /** Surfaces the screenshot in "Needs attention" on Home and in the Inbox. */
  needsAttention: boolean;
  priority: NotificationPriority;
  /** Epoch ms the screenshot points at, when it points at a moment in time. */
  dueAt?: number;
  /** Short reason shown under the card, e.g. "Tomorrow · 8:35 AM". */
  detail?: string;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Intents that mean "the user still owes this screenshot something". */
const ACTIONABLE_INTENTS = new Set([
  'reply_later',
  'follow_up',
  'attend_event',
  'catch_flight',
  'do_task',
  'book_table',
]);

/**
 * Decides whether a screenshot needs the user, and how loudly.
 *
 * Recall is only useful if it stays quiet. The bar for a notification is
 * "time-bound and easy to miss", not "successfully organised".
 */
export function resolveAttention(
  analysis: ScreenshotAnalysis,
  capturedAt: number,
  language: Language = 'en'
): AttentionVerdict {
  const moment = earliestMoment(analysis, capturedAt);
  const dueAt = moment?.at;
  const intent = analysis.likelyIntent ?? '';
  const actionable = ACTIONABLE_INTENTS.has(intent);

  if (moment && dueAt) {
    // A day without a time lasts until it ends, and is not shown as 00:00.
    const untilDue = dueAt + (moment.day ? DAY : 0) - Date.now();
    const detail = moment.day ? describeDay(moment.day, language) : describeMoment(dueAt, language);

    // Already passed — nothing to chase.
    if (untilDue < -HOUR) {
      return { needsAttention: false, priority: 'none', dueAt, detail };
    }

    if (untilDue <= 2 * DAY) {
      return { needsAttention: true, priority: 'high', dueAt, detail };
    }
    if (untilDue <= 7 * DAY) {
      return { needsAttention: true, priority: 'medium', dueAt, detail };
    }
    return { needsAttention: actionable, priority: 'low', dueAt, detail };
  }

  if (intent === 'reply_later' || intent === 'follow_up') {
    const who = analysis.entities.people?.[0];
    return {
      needsAttention: true,
      priority: 'medium',
      detail: who
        ? translate(language, 'intent.waitingOnPerson', { who })
        : translate(language, 'intent.waitingOnReply'),
    };
  }

  if (actionable) {
    return { needsAttention: true, priority: 'low' };
  }

  return { needsAttention: false, priority: 'none' };
}

/** A point in time, or a whole day when no time was found for it. */
interface Moment {
  at: number;
  day?: string;
}

/** Earliest concrete moment referenced by the analysis, if any. */
function earliestMoment(analysis: ScreenshotAnalysis, capturedAt: number): Moment | undefined {
  const candidates: Moment[] = [];

  for (const action of analysis.suggestedActions) {
    const parsed = parseIso(action.dueAt);
    if (parsed) candidates.push({ at: parsed });
  }

  const times = analysis.entities.times ?? [];
  for (const date of analysis.entities.dates ?? []) {
    const parsed = parseIso(times.length ? `${date}T${padTime(times[0])}:00` : date);
    if (parsed) candidates.push({ at: parsed, day: !times.length && isBareDate(date) ? date : undefined });
  }

  // Anything before the screenshot was taken is a reference, not an appointment.
  const future = candidates.filter(({ at }) => at >= capturedAt - DAY);
  return future.sort((a, b) => a.at - b.at)[0];
}

function isBareDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function parseIso(value?: string): number | undefined {
  if (!value) return undefined;
  // A bare date is a day here, not midnight in London.
  const parsed = Date.parse(isBareDate(value) ? `${value}T00:00:00` : value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function padTime(time: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return '09:00';
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function describeMoment(timestamp: number, language: Language = 'en'): string {
  const now = new Date();
  const target = new Date(timestamp);

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayOffset = Math.floor((timestamp - startOfToday) / DAY);

  const time = formatClock(target, language);

  if (dayOffset === 0) return translate(language, 'intent.today', { time });
  if (dayOffset === 1) return translate(language, 'intent.tomorrow', { time });
  if (dayOffset > 1 && dayOffset < 7) {
    return translate(language, 'intent.weekday', { weekday: formatWeekday(target, language), time });
  }

  return translate(language, 'intent.monthDay', { monthDay: formatMonthDay(target, language), time });
}

/** A day without a time: "Today", "Wednesday", "July 23". */
export function describeDay(date: string, language: Language = 'en'): string {
  const timestamp = isBareDate(date) ? parseIso(date) : undefined;
  if (timestamp === undefined) return date;

  const target = new Date(timestamp);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayOffset = Math.round((timestamp - startOfToday) / DAY);

  if (dayOffset === 0) return translate(language, 'intent.todayOnly');
  if (dayOffset === 1) return translate(language, 'intent.tomorrowOnly');
  if (dayOffset > 1 && dayOffset < 7) return formatWeekday(target, language);
  return formatMonthDay(target, language);
}

/** Primary action to show on an attention card. */
export function primaryAction(analysis: ScreenshotAnalysis): SuggestedAction | undefined {
  return analysis.suggestedActions[0];
}
