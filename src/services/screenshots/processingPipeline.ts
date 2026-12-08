import ScreenshotMonitor from '@modules/screenshot-monitor';

import { getAIService, PermanentAIError, TransientAIError } from '@/services/ai';
import { recognizeScreenshot } from '@/services/ai/datevision/ocr';
import { screenshotRepository } from '@/services/database';
import { resolveAttention } from '@/services/intent';
import { log } from '@/services/logger';
import { notificationService } from '@/services/notifications/notificationService';
import { heuristicPrivacyScanner } from '@/services/privacy/privacyScanner';
import { currentSettings } from '@/store/settingsStore';
import type { ScreenshotJob, ScreenshotRecord } from '@/types';

import { prepareForAnalysis, resolveLocalUri } from './imagePreparation';

export type ProcessOutcome =
  | { kind: 'analyzed'; record: ScreenshotRecord; notified: boolean }
  | { kind: 'withheld'; record: ScreenshotRecord }
  | { kind: 'duplicate'; ofRecordId: string };

/**
 * Everything that happens between "a screenshot exists" and "it is organised".
 *
 * Order matters: the privacy check reads the screenshot's own text (locally)
 * before anything is stored or analysed, and the duplicate check runs before
 * the analyzer is paid for work already done.
 */
export async function processJob(job: ScreenshotJob): Promise<ProcessOutcome> {
  const settings = currentSettings();

  const record = await screenshotRepository.findByAssetId(job.assetId);
  if (!record) {
    throw new PermanentAIError(`No screenshot row for asset ${job.assetId}`);
  }

  await screenshotRepository.update(record.id, { status: 'processing' });

  const localUri = await resolveLocalUri(job.assetId, job.localUri ?? job.uri);

  // 1. Read the screenshot's own text, on device, before anything else.
  //    The same pass feeds the privacy scanner and the analyzer, so the pixels
  //    are only OCR'd once.
  const ocrPage = await recognizeScreenshot(localUri).catch((error: unknown) => {
    // OCR is the analyzer's job too; a failure here must not withhold analysis.
    log.warn('pipeline', 'on-device OCR failed before the privacy scan', error);
    return null;
  });

  // 2. Privacy pre-check — entirely local; nothing has left the device and
  //    nothing ever will.
  const privacy = await heuristicPrivacyScanner.scan({
    assetId: job.assetId,
    fileName: record.fileName,
    localUri,
    width: record.width,
    height: record.height,
    extractedText: ocrPage?.lines.map((line) => line.text).join('\n') ?? null,
  });

  if (settings.sensitiveContentProtection && privacy.verdict === 'sensitive') {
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

  // 3. Compress once — the same bytes are hashed, analysed and kept as a thumb.
  const prepared = await prepareForAnalysis(localUri);

  // 4. Duplicate protection. Platform asset ids already de-dupe re-detection;
  //    the content hash catches the same image saved twice under new ids.
  const existing = await screenshotRepository.findByContentHash(prepared.contentHash);
  if (existing && existing.id !== record.id) {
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

  // 5. Analysis — on-device DateVision, no network.
  const analysis = await getAIService().analyze(prepared.uri, {
    assetId: job.assetId,
    base64: prepared.base64,
    mimeType: prepared.mimeType,
    capturedAt: record.createdAt,
    width: prepared.width,
    height: prepared.height,
    fileName: record.fileName,
    language: settings.language,
    // The analyser reads the original pixels; the compressed copy is for storage.
    originalUri: localUri,
    ocrPage: ocrPage ?? undefined,
  });

  // 6. Persist, then decide whether the user needs to know.
  const attention = resolveAttention(analysis, record.createdAt);

  await screenshotRepository.update(record.id, {
    status: 'analyzed',
    analysis,
    needsAttention: attention.needsAttention,
    attentionResolvedAt: attention.needsAttention ? null : Date.now(),
  });

  await ScreenshotMonitor.markProcessed(job.assetId);

  const analyzed = (await screenshotRepository.findById(record.id)) ?? record;

  let notified = false;
  if (settings.notifications) {
    notified = await notificationService.notifyIfWorthIt(analyzed).catch((error) => {
      log.warn('pipeline', 'notification failed', error);
      return false;
    });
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
