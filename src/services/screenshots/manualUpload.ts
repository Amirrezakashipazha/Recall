import * as Crypto from 'expo-crypto';

import { getAIService } from '@/services/ai';
import { screenshotRepository } from '@/services/database';
import { resolveAttention } from '@/services/intent';
import { log } from '@/services/logger';
import { notificationService } from '@/services/notifications/notificationService';
import { heuristicPrivacyScanner } from '@/services/privacy/privacyScanner';
import { currentSettings } from '@/store/settingsStore';
import type { ScreenshotRecord } from '@/types';

import { captureTimeOf } from './captureTime';
import { prepareForAnalysis } from './imagePreparation';
import { trace } from './trace';

export type ManualUploadOutcome =
  | { kind: 'analyzed'; record: ScreenshotRecord }
  | { kind: 'withheld'; record: ScreenshotRecord }
  | { kind: 'duplicate'; record: ScreenshotRecord }
  | { kind: 'failed'; record: ScreenshotRecord; error: unknown };

/**
 * Analyzes a photo the user picked themselves, rather than one the OS reported.
 *
 * This is the only entry point into analysis that isn't fed by
 * `screenshotQueue` — there is no platform asset id and nothing for
 * `ScreenshotMonitor` to mark processed, since the image never went through
 * the OS screenshot flow. It exists because web has no photo-library concept
 * at all (see mediaPermissions.web.ts), so a manual picker is the only way
 * anything gets analyzed there; on Android/iOS it's a fallback for images the
 * automatic detector missed.
 */
export async function analyzeManualUpload(
  sourceUri: string,
  fileName?: string | null,
  exif?: Record<string, unknown> | null
): Promise<ManualUploadOutcome> {
  const settings = currentSettings();
  const now = Date.now();
  const assetId = `manual:${Crypto.randomUUID()}`;
  trace(assetId, 'image picked, preparing it');

  const { record } = await screenshotRepository.insertIfAbsent({
    id: Crypto.randomUUID(),
    assetId,
    uri: sourceUri,
    localUri: sourceUri,
    fileName: fileName ?? null,
    createdAt: captureTimeOf(fileName, exif, now) ?? now,
    detectedAt: now,
  });

  try {
    await screenshotRepository.update(record.id, { status: 'processing' });

    const privacy = await heuristicPrivacyScanner.scan({
      assetId,
      fileName: record.fileName,
      localUri: sourceUri,
    });

    if (settings.sensitiveContentProtection && privacy.verdict === 'sensitive') {
      log.info('manual-upload', `withheld ${assetId}: ${privacy.kinds.join(', ')}`);

      await screenshotRepository.update(record.id, {
        status: 'withheld',
        privacy: 'sensitive',
        privacyReason: privacy.reason ?? null,
        needsAttention: false,
        localUri: sourceUri,
      });

      const withheld = await screenshotRepository.findById(record.id);
      return { kind: 'withheld', record: withheld ?? record };
    }

    const prepared = await prepareForAnalysis(sourceUri);

    const existing = await screenshotRepository.findByContentHash(prepared.contentHash);
    if (existing && existing.id !== record.id) {
      log.info('manual-upload', `duplicate of ${existing.id}, dropping ${assetId}`);
      await screenshotRepository.remove(record.id);
      return { kind: 'duplicate', record: existing };
    }

    await screenshotRepository.update(record.id, {
      contentHash: prepared.contentHash,
      localUri: prepared.uri,
      privacy: privacy.verdict,
      privacyReason: privacy.reason ?? null,
    });

    const analysis = await getAIService().analyze(prepared.uri, {
      assetId,
      base64: prepared.base64,
      mimeType: prepared.mimeType,
      capturedAt: record.createdAt,
      width: prepared.width,
      height: prepared.height,
      fileName: record.fileName,
      language: settings.language,
      onStep: (message) => trace(assetId, message),
    });

    const attention = resolveAttention(analysis, record.createdAt);

    await screenshotRepository.update(record.id, {
      status: 'analyzed',
      analysis,
      needsAttention: attention.needsAttention,
      attentionResolvedAt: attention.needsAttention ? null : Date.now(),
    });

    const analyzed = (await screenshotRepository.findById(record.id)) ?? record;

    if (settings.notifications) {
      await notificationService.notifyIfWorthIt(analyzed).catch((error) => {
        log.warn('manual-upload', 'notification failed', error);
      });
    }

    log.info('manual-upload', `analyzed ${assetId} → ${analysis.category}`);

    return { kind: 'analyzed', record: analyzed };
  } catch (error) {
    log.warn('manual-upload', `failed ${assetId}`, error);
    trace(assetId, `FAILED: ${error instanceof Error ? error.message : String(error)}`);
    await screenshotRepository.update(record.id, { status: 'failed' });
    const failed = (await screenshotRepository.findById(record.id)) ?? record;
    return { kind: 'failed', record: failed, error };
  }
}
