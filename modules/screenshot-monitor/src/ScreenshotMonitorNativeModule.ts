import { NativeModule, requireNativeModule } from 'expo';

import type {
  ScreenshotAsset,
  ScreenshotMonitorEvents,
  ScreenshotMonitorStatus,
} from './ScreenshotMonitor.types';

declare class ScreenshotMonitorNativeModule extends NativeModule<ScreenshotMonitorEvents> {
  start(): Promise<void>;
  stop(): Promise<void>;
  startWatching?(title: string, text: string): Promise<void>;
  stopWatching?(): Promise<void>;
  showQuestion?(
    assetId: string,
    channelId: string,
    title: string,
    yes: string,
    no: string,
    rtl: boolean
  ): Promise<void>;
  dismissQuestion?(assetId: string): Promise<void>;
  getStatus(): Promise<ScreenshotMonitorStatus>;
  getRecentUnprocessedScreenshots(limit: number): Promise<ScreenshotAsset[]>;
  markProcessed(id: string): Promise<void>;
  resetProcessedState(): Promise<void>;
}

/**
 * Resolves the native module, or `null` when running somewhere it was never
 * linked (web, or a binary built before the module existed). Callers degrade
 * gracefully instead of crashing at import time.
 */
export function getNativeScreenshotMonitor(): ScreenshotMonitorNativeModule | null {
  try {
    return requireNativeModule<ScreenshotMonitorNativeModule>('ScreenshotMonitor');
  } catch {
    return null;
  }
}

export type { ScreenshotMonitorNativeModule };
