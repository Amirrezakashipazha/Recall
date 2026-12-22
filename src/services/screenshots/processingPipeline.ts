import ScreenshotMonitor from '@modules/screenshot-monitor';

import { claimAutoReminder, shouldTellAboutLimit } from '@/services/billing';
import { analyzeScreenshot, PermanentAIError, TransientAIError } from '@/services/ai';
import { screenshotRepository } from '@/services/database';
import { resolveAttention } from '@/services/intent';
import { log } from '@/services/logger';
import { notificationService } from '@/services/notifications/notificationService';
import { heuristicPrivacyScanner } from '@/services/privacy/privacyScanner';
import { currentSettings } from '@/store/settingsStore';
import type { ScreenshotJob, ScreenshotRecord } from '@/types';

import { prepareForAnalysis, resolveLocalUri } from './imagePreparation';
import { trace } from './trace';

export type ProcessOutcome =
  | { kind: 'analyzed'; record: ScreenshotRecord; notified: boolean }
  | { kind: 'withheld'; record: ScreenshotRecord }
  | { kind: 'duplicate'; ofRecordId: string };

/**
 * Everything that happens between "a screenshot exists" and "it is organised".
 *
 * Order matters: the privacy check runs before any bytes leave the device, and
 * the duplicate check runs before the model is paid for work already done.
 */
export async function processJob(job: ScreenshotJob): Promise<ProcessOutcome> {
  const settings = currentSettings();

  const record = await screenshotRepository.findByAssetId(job.assetId);
  if (!record) {
    throw new PermanentAIError(`No screenshot row for asset ${job.assetId}`);
  }

  const step = (message: string) => trace(job.assetId, message);
  step(`started, attempt ${job.retries + 1}`);
  await screenshotRepository.update(record.id, { status: 'processing' });

  const localUri = await resolveLocalUri(job.assetId, job.localUri ?? job.uri);

  step(`image file: ${localUri}`);

  // 1. Privacy pre-check — the last point at which nothing has been uploaded.
  const privacy = await heuristicPrivacyScanner.scan({
    assetId: job.assetId,
    fileName: record.fileName,
    localUri,
    width: record.width,
    height: record.height,
  });

  if (settings.sensitiveContentProtection && privacy.verdict === 'sensitive') {
    step('kept private: looks sensitive, not analysed');
    log.info('pipeline', `withheld ${job.assetId}: ${privacy.kinds.join(', ')}`);

    await screenshotRepository.update(record.id, {
      status: 'withheld',
      privacy: 'sensitive',
      privacyReason: privacy.reason ?? null,
      needsAttention: false,
      localUri,
    });
    await ScreenshotMonitor.markProcessed(job.assetId);

    const withheld = await screenshotRepository.findById(record.id);
    return { kind: 'withheld', record: withheld ?? record };
  }

  // 2. Compress once — the same bytes are hashed, analysed and kept as a thumb.
  const prepared = await prepareForAnalysis(localUri);

  step(`resized to ${prepared.width}×${prepared.height}`);

  // 3. Duplicate protection. Platform asset ids already de-dupe re-detection;
  //    the content hash catches the same image saved twice under new ids.
  const existing = await screenshotRepository.findByContentHash(prepared.contentHash);
  if (existing && existing.id !== record.id) {
    step('duplicate of another screenshot, removed');
    log.info('pipeline', `duplicate of ${existing.id}, dropping ${job.assetId}`);
    await screenshotRepository.remove(record.id);
    await ScreenshotMonitor.markProcessed(job.assetId);
    return { kind: 'duplicate', ofRecordId: existing.id };
  }

  await screenshotRepository.update(record.id, {
    contentHash: prepared.contentHash,
    localUri: prepared.uri,
    privacy: privacy.verdict,
    privacyReason: privacy.reason ?? null,
  });

  // 4. Analysis — online through Metis where that is available, on the phone
  //    otherwise. Only a screenshot the privacy check cleared gets this far,
  //    which is what makes it safe for the online route to upload it.
  const analysis = await analyzeScreenshot(prepared.uri, {
    assetId: job.assetId,
    base64: prepared.base64,
    mimeType: prepared.mimeType,
    capturedAt: record.createdAt,
    width: prepared.width,
    height: prepared.height,
    fileName: record.fileName,
    language: settings.language,
    onStep: step,
  });

  // 5. Persist, then decide whether the user needs to know.
  const attention = resolveAttention(analysis, record.createdAt);

  await screenshotRepository.update(record.id, {
    status: 'analyzed',
    analysis,
    needsAttention: attention.needsAttention,
    attentionResolvedAt: attention.needsAttention ? null : Date.now(),
  });

  await ScreenshotMonitor.markProcessed(job.assetId);
  step(`done: ${analysis.category}`);

  const analyzed = (await screenshotRepository.findById(record.id)) ?? record;

  let notified = false;
  if (settings.notifications) {
    notified = await notificationService.notifyIfWorthIt(analyzed).catch((error) => {
      log.warn('pipeline', 'notification failed', error);
      return false;
    });
  }

  // Schedule a reminder ahead of the detected date/time, so it fires near the
  // event without the user opening the app or tapping anything.
  if (settings.notifications) {
    await scheduleAutoReminder(analyzed).catch((error) =>
      log.warn('pipeline', 'auto reminder failed', error)
    );
  }

  log.info(
    'pipeline',
    `analyzed ${job.assetId} → ${analysis.category}/${analysis.likelyIntent ?? 'unknown'}`
  );

  return { kind: 'analyzed', record: analyzed, notified };
}

export function isRetryable(error: unknown): boolean {
  if (error instanceof TransientAIError) return true;
  if (error instanceof PermanentAIError) return false;
  // Unknown failures are usually I/O — worth one more try.
  return true;
}

export function retryDelayMs(error: unknown, attempt: number): number {
  if (error instanceof TransientAIError && error.retryAfterMs) return error.retryAfterMs;
  // 30s, 2m, 8m, 32m — long enough to outlast a tunnel or a flaky network.
  return Math.min(30_000 * 4 ** attempt, 30 * 60_000);
}

/** Lead time before the event: 1 hour, or 10 minutes when the event is sooner than that. */
async function scheduleAutoReminder(record: ScreenshotRecord): Promise<void> {
  const dueAt = record.analysis?.suggestedActions.find((a) => a.dueAt)?.dueAt;
  const due = dueAt ? Date.parse(dueAt) : NaN;
  if (!Number.isFinite(due) || due <= Date.now()) return;

  const hour = 60 * 60_000;
  const fireAt = due - Date.now() > hour + 5 * 60_000 ? due - hour : due - 10 * 60_000;
  if (fireAt <= Date.now()) return;

  if (!(await notificationService.hasPermission())) return;
  if (!(await claimAutoReminder(record.id))) {
    // Silence would read as "I will be reminded".
    if (await shouldTellAboutLimit()) await notificationService.notifyReminderLimit();
    return;
  }
  await notificationService.scheduleReminder(record, fireAt);
}
