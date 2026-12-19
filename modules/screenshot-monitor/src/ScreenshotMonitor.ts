import type {
  ScreenshotAsset,
  ScreenshotMonitorEventName,
  ScreenshotMonitorEvents,
  ScreenshotMonitorModule,
  ScreenshotMonitorStatus,
  Subscription,
} from './ScreenshotMonitor.types';
import {
  getNativeScreenshotMonitor,
  type ScreenshotMonitorNativeModule,
} from './ScreenshotMonitorNativeModule';

const NOOP_SUBSCRIPTION: Subscription = { remove() {} };

/**
 * Thin facade over the native module.
 *
 * Its only job is to make the module safe to import anywhere (web, a stale
 * dev-client binary) while keeping the call sites free of null checks.
 */
class ScreenshotMonitorFacade implements ScreenshotMonitorModule {
  private resolved = false;
  private native: ScreenshotMonitorNativeModule | null = null;

  private get module(): ScreenshotMonitorNativeModule | null {
    if (!this.resolved) {
      this.native = getNativeScreenshotMonitor();
      this.resolved = true;
    }
    return this.native;
  }

  get isAvailable(): boolean {
    return this.module !== null;
  }

  async start(): Promise<void> {
    await this.module?.start();
  }

  async stop(): Promise<void> {
    await this.module?.stop();
  }

  // Optional calls: iOS and binaries built earlier do not have these.
  async startWatching(title: string, text: string): Promise<void> {
    await this.module?.startWatching?.(title, text);
  }

  async stopWatching(): Promise<void> {
    await this.module?.stopWatching?.();
  }

  async getStatus(): Promise<ScreenshotMonitorStatus> {
    // Without the native module there is no execution path that can discover
    // screenshots on its own, which is exactly what `background_restricted`
    // communicates to the UI.
    return (await this.module?.getStatus()) ?? 'background_restricted';
  }

  async getRecentUnprocessedScreenshots(limit = 40): Promise<ScreenshotAsset[]> {
    return (await this.module?.getRecentUnprocessedScreenshots(limit)) ?? [];
  }

  async markProcessed(id: string): Promise<void> {
    await this.module?.markProcessed(id);
  }

  async resetProcessedState(): Promise<void> {
    await this.module?.resetProcessedState();
  }

  addListener<E extends ScreenshotMonitorEventName>(
    event: E,
    listener: ScreenshotMonitorEvents[E]
  ): Subscription {
    const native = this.module;
    if (!native) return NOOP_SUBSCRIPTION;
    return native.addListener(event, listener);
  }
}

const ScreenshotMonitor: ScreenshotMonitorModule = new ScreenshotMonitorFacade();

export default ScreenshotMonitor;
