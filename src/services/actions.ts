import { Linking, Platform } from 'react-native';

import { translate } from '@/localization/i18n';
import { screenshotRepository } from '@/services/database';
import { log } from '@/services/logger';
import { notificationService } from '@/services/notifications/notificationService';
import type { Language, ScreenshotRecord, SuggestedAction } from '@/types';

export interface ActionResult {
  /** Short confirmation to show the user, or `null` when nothing happened. */
  message: string | null;
  resolvedAttention: boolean;
}

/**
 * Runs a suggested action.
 *
 * Everything here either resolves the screenshot's claim on the user's
 * attention or hands off to the OS. Nothing opens a form.
 */
export async function runSuggestedAction(
  record: ScreenshotRecord,
  action: SuggestedAction,
  language: Language = 'en'
): Promise<ActionResult> {
  switch (action.type) {
    case 'reminder':
    case 'calendar': {
      const at = action.dueAt ? Date.parse(action.dueAt) : NaN;
      // Nudge shortly before the moment itself, not at it.
      const fireAt = Number.isFinite(at) ? at - 60 * 60_000 : Date.now() + 4 * 3_600_000;

      if (fireAt <= Date.now()) {
        await resolve(record.id);
        return { message: translate(language, 'actions.alreadyPassed'), resolvedAttention: true };
      }

      const id = await notificationService.scheduleReminder(record, fireAt);
      await resolve(record.id);

      return {
        message: id
          ? translate(language, 'actions.reminderSet')
          : translate(language, 'actions.notificationsRequired'),
        resolvedAttention: true,
      };
    }

    case 'map': {
      const query = encodeURIComponent(action.query ?? record.title ?? '');
      const url =
        Platform.OS === 'ios'
          ? `http://maps.apple.com/?q=${query}`
          : `geo:0,0?q=${query}`;

      await openExternal(url);
      await resolve(record.id);
      return { message: null, resolvedAttention: true };
    }

    case 'open_url': {
      const url = action.url ?? record.analysis?.entities.urls?.[0];
      if (!url) return { message: translate(language, 'actions.noLink'), resolvedAttention: false };

      await openExternal(url);
      await resolve(record.id);
      return { message: null, resolvedAttention: true };
    }

    case 'reply': {
      // "Remind me tonight" — the reply itself happens in the other app.
      const tonight = new Date();
      tonight.setHours(20, 0, 0, 0);
      const fireAt = tonight.getTime() > Date.now() ? tonight.getTime() : Date.now() + 3_600_000;

      await notificationService.scheduleReminder(record, fireAt);
      await resolve(record.id);
      return { message: translate(language, 'actions.remindTonight'), resolvedAttention: true };
    }

    case 'archive': {
      await screenshotRepository.update(record.id, {
        archivedAt: Date.now(),
        needsAttention: false,
        attentionResolvedAt: Date.now(),
      });
      return { message: translate(language, 'actions.filed'), resolvedAttention: true };
    }

    case 'wishlist':
    case 'price_watch':
    case 'read_later':
    case 'note':
    default: {
      // These are already true — the screenshot is saved and categorised. The
      // action just acknowledges it so it stops asking for attention.
      await resolve(record.id);
      return { message: translate(language, 'actions.saved'), resolvedAttention: true };
    }
  }
}

async function resolve(id: string): Promise<void> {
  await screenshotRepository.update(id, {
    needsAttention: false,
    attentionResolvedAt: Date.now(),
  });
}

async function openExternal(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch (error) {
    log.warn('actions', `could not open ${url}`, error);
  }
}
