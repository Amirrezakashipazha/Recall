import ScreenshotMonitor from '@modules/screenshot-monitor';
import * as Crypto from 'expo-crypto';

import { jobRepository, screenshotRepository } from '@/services/database';
import { log } from '@/services/logger';
import { notificationService } from '@/services/notifications/notificationService';
import { currentSettings, isPaused } from '@/store/settingsStore';
import type { ScreenshotAsset, ScreenshotJobStatus } from '@/types';

import { isRetryable, processJob, retryDelayMs } from './processingPipeline';
import { clearTrace, trace } from './trace';

const MAX_RETRIES = 4;
/** A long catch-up must not fill the notification shade; the rest wait in Inbox. */
const MAX_QUESTIONS_AT_ONCE = 3;
/** A job stuck in `processing` this long was orphaned by a process kill. */
const STALE_PROCESSING_MS = 5 * 60_000;

export type QueueEvent =
  | { type: 'enqueued'; assetId: string }
  | { type: 'progress'; assetId: string }
  | { type: 'settled'; assetId: string }
  | { type: 'idle' };

type Listener = (event: QueueEvent) => void;

/**
 * Durable, single-consumer processing queue.
 *
 * Persisted rather than in-memory: on Android the app is killed routinely, and
 * on iOS it is suspended without warning. A screenshot that was mid-analysis
 * when that happened must still be waiting when Recall comes back.
 */
class ScreenshotQueue {
  private listeners = new Set<Listener>();
  private draining: Promise<void> | null = null;
  private wakeRequested = false;
  private answering = new Map<string, Promise<void>>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Records a detected screenshot, then schedules its analysis or, when the
   * user wants to be asked first, asks.
   * Safe to call repeatedly for the same asset — the second call is a no-op.
   */
  async enqueue(asset: ScreenshotAsset, notify = true): Promise<boolean> {
    const now = Date.now();
    const ask = currentSettings().askBeforeAnalysing;

    const { record, created } = await screenshotRepository.insertIfAbsent({
      id: Crypto.randomUUID(),
      assetId: asset.id,
      uri: asset.uri,
      localUri: asset.localUri ?? null,
      fileName: asset.fileName ?? null,
      width: asset.width ?? null,
      height: asset.height ?? null,
      byteSize: asset.byteSize ?? null,
      createdAt: asset.createdAt,
      detectedAt: now,
      status: ask ? 'awaiting' : 'pending',
    });

    if (!created && record.status !== 'failed') {
      return false;
    }

    if (created && ask) {
      trace(asset.id, 'waiting for your answer');
      // The stored row now remembers it, so the detector need not report it again.
      await ScreenshotMonitor.markProcessed(asset.id);
      this.emit({ type: 'enqueued', assetId: asset.id });
      if (notify) {
        await notificationService
          .askToAnalyse(record)
          .catch((error) => log.warn('queue', 'could not ask about a screenshot', error));
      }
      return true;
    }

    const { created: jobCreated } = await jobRepository.enqueue({
      id: Crypto.randomUUID(),
      assetId: asset.id,
      uri: asset.uri,
      localUri: asset.localUri ?? null,
      createdAt: asset.createdAt,
    });

    if (jobCreated) {
      log.info('queue', `enqueued ${asset.id} (${asset.detectionSource})`);
      this.emit({ type: 'enqueued', assetId: asset.id });
    }

    void this.drain();
    return jobCreated;
  }

  async enqueueMany(assets: ScreenshotAsset[]): Promise<number> {
    let added = 0;
    for (const [index, asset] of assets.entries()) {
      // Oldest first, so the last few are the newest.
      const notify = index >= assets.length - MAX_QUESTIONS_AT_ONCE;
      if (await this.enqueue(asset, notify)) added++;
    }
    return added;
  }

  /**
   * The user's reply to "analyse this screenshot?". Resolves once the analysis
   * is done. One tap can arrive twice (listener and background task), and both
   * then wait for the same work.
   */
  answer(assetId: string, analyse: boolean): Promise<void> {
    const running = this.answering.get(assetId);
    if (running) return running;

    const work = this.applyAnswer(assetId, analyse).finally(() => this.answering.delete(assetId));
    this.answering.set(assetId, work);
    return work;
  }

  private async applyAnswer(assetId: string, analyse: boolean): Promise<void> {
    await notificationService.dismissQuestion(assetId).catch(() => undefined);

    const record = await screenshotRepository.findByAssetId(assetId);
    if (record?.status !== 'awaiting') return;

    if (analyse) {
      await this.rerun(assetId);
      await this.drain();
      return;
    }

    await screenshotRepository.remove(record.id);
    await clearTrace(assetId);
    this.emit({ type: 'settled', assetId });
  }

  /**
   * Works the queue until it is empty. Concurrent callers join the run in
   * progress instead of starting a second consumer.
   */
  drain(): Promise<void> {
    if (this.draining) {
      this.wakeRequested = true;
      return this.draining;
    }

    this.draining = this.run().finally(() => {
      this.draining = null;
      if (this.wakeRequested) {
        this.wakeRequested = false;
        void this.drain();
      }
    });

    return this.draining;
  }

  async counts(): Promise<Record<ScreenshotJobStatus, number>> {
    return jobRepository.countByStatus();
  }

  /** Runs one screenshot again from the start, whatever state its job is in. */
  async rerun(assetId: string): Promise<void> {
    const record = await screenshotRepository.findByAssetId(assetId);
    if (!record) return;

    await jobRepository.removeByAssetId(assetId);
    await jobRepository.enqueue({
      id: Crypto.randomUUID(),
      assetId,
      uri: record.uri,
      localUri: record.localUri ?? null,
      createdAt: record.createdAt,
    });
    await screenshotRepository.update(record.id, { status: 'pending' });
    trace(
      assetId,
      isPaused() || !currentSettings().automaticDetection
        ? 'queued, but Recall is paused or automatic detection is off'
        : 'queued again'
    );
    this.emit({ type: 'enqueued', assetId });
    void this.drain();
  }

  /** Puts every failed job back in line — used by "Retry failed" in Settings. */
  async retryFailed(): Promise<number> {
    const failed = await jobRepository.listFailed(100);
    for (const job of failed) {
      await jobRepository.update(job.id, {
        status: 'pending',
        retries: 0,
        nextAttemptAt: 0,
        lastError: null,
      });
      const record = await screenshotRepository.findByAssetId(job.assetId);
      if (record) await screenshotRepository.update(record.id, { status: 'pending' });
    }
    if (failed.length) void this.drain();
    return failed.length;
  }

  private async run(): Promise<void> {
    if (isPaused() || !currentSettings().automaticDetection) {
      log.debug('queue', 'skipping drain — Recall is paused');
      return;
    }

    await jobRepository.requeueStale(Date.now() - STALE_PROCESSING_MS);

    for (;;) {
      const job = await jobRepository.claimNext(Date.now());
      if (!job) break;

      try {
        const outcome = await processJob(job);

        await jobRepository.update(job.id, { status: 'completed', lastError: null });
        this.emit({ type: 'settled', assetId: job.assetId });

        if (outcome.kind === 'duplicate') {
          log.debug('queue', `${job.assetId} deduplicated`);
        }
      } catch (error) {
        await this.handleFailure(job.id, job.assetId, job.retries, error);
      }

      this.emit({ type: 'progress', assetId: job.assetId });
    }

    await jobRepository.purgeCompleted(Date.now() - 7 * 86_400_000);
    this.emit({ type: 'idle' });
  }

  private async handleFailure(
    jobId: string,
    assetId: string,
    retries: number,
    error: unknown
  ): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    const canRetry = isRetryable(error) && retries < MAX_RETRIES;

    log.warn('queue', `${assetId} failed (attempt ${retries + 1}): ${message}`);
    trace(assetId, `FAILED: ${message}`);
    trace(
      assetId,
      canRetry ? `will retry in ${Math.round(retryDelayMs(error, retries) / 1000)}s` : 'giving up'
    );

    if (canRetry) {
      const delay = retryDelayMs(error, retries);
      await jobRepository.update(jobId, {
        status: 'pending',
        retries: retries + 1,
        lastError: message,
        nextAttemptAt: Date.now() + delay,
      });
      const waiting = await screenshotRepository.findByAssetId(assetId);
      if (waiting) await screenshotRepository.update(waiting.id, { status: 'pending' });
      // Nothing else would wake the queue when the backoff expires while the app stays open.
      setTimeout(() => void this.drain(), delay + 250);
      return;
    }

    await jobRepository.update(jobId, {
      status: 'failed',
      retries: retries + 1,
      lastError: message,
    });

    const record = await screenshotRepository.findByAssetId(assetId);
    if (record) {
      // The screenshot itself is never lost — only its analysis failed.
      await screenshotRepository.update(record.id, { status: 'failed' });
    }
    this.emit({ type: 'settled', assetId });
  }

  private emit(event: QueueEvent): void {
    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        log.warn('queue', 'listener threw', error);
      }
    });
  }
}

export const screenshotQueue = new ScreenshotQueue();
