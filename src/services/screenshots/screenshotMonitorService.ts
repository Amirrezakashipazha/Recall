import ScreenshotMonitor, {
  type ScreenshotAsset,
  type ScreenshotMonitorStatus,
  type Subscription,
} from '@modules/screenshot-monitor';
import { isRunningInExpoGo } from 'expo';
import { AppState, type AppStateStatus } from 'react-native';

import { translate } from '@/localization/i18n';
import { log } from '@/services/logger';
import { currentSettings, isPaused } from '@/store/settingsStore';

import { isUsablePermission, mediaPermissions } from './mediaPermissions';
import { screenshotQueue } from './screenshotQueue';

type StatusListener = (status: ScreenshotMonitorStatus) => void;

/**
 * Bridges the native detector to the processing queue.
 *
 * Two discovery paths feed the same queue, because neither is sufficient alone:
 * realtime events while Recall is running, and a catch-up sweep every time the
 * app becomes active — which on iOS is the only moment the OS reliably gives us.
 */
class ScreenshotMonitorService {
  private detectionSubscription: Subscription | null = null;
  private statusSubscription: Subscription | null = null;
  private appStateSubscription: { remove(): void } | null = null;
  private statusListeners = new Set<StatusListener>();

  private status: ScreenshotMonitorStatus = 'paused';
  private started = false;

  get isNativeAvailable(): boolean {
    return ScreenshotMonitor.isAvailable;
  }

  getStatus(): ScreenshotMonitorStatus {
    return this.status;
  }

  onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  /**
   * Starts monitoring if the user has granted access and has not paused Recall.
   * Idempotent — safe to call on every launch and after every settings change.
   */
  async start(): Promise<ScreenshotMonitorStatus> {
    const settings = currentSettings();

    // Attached before any early return: a pause that expires while Recall is
    // closed is noticed on the next foreground, and that needs a live listener.
    this.attachAppStateListener();

    if (!settings.automaticDetection || isPaused(settings)) {
      await this.stop();
      return this.setStatus('paused');
    }

    // Expo Go has no detector and no photo access. Neither can be fixed from
    // inside the app, so stay idle instead of showing a permission warning.
    if (isRunningInExpoGo()) return this.setStatus('paused');

    const permission = await mediaPermissions.getStatus();
    if (!isUsablePermission(permission)) {
      return this.setStatus('permission_required');
    }

    if (!ScreenshotMonitor.isAvailable) {
      log.warn(
        'monitor',
        'native screenshot-monitor is not linked — run `npx expo run:android` / `run:ios` to build a development client'
      );
      return this.setStatus('background_restricted');
    }

    this.attachListeners();
    await ScreenshotMonitor.start();
    this.started = true;
    await ScreenshotMonitor.startWatching(
      translate(settings.language, 'watching.title'),
      translate(settings.language, 'watching.body')
    ).catch((error) => log.warn('monitor', 'could not start background watching', error));

    const status = await ScreenshotMonitor.getStatus();
    this.setStatus(status);

    // Anything captured while Recall was closed lands here.
    await this.catchUp();

    return status;
  }

  async stop(): Promise<void> {
    if (this.started) {
      await ScreenshotMonitor.stop().catch(() => undefined);
      this.started = false;
    }
    this.detachListeners();
    // A timed pause keeps watching, so detection is still there when it ends.
    const { automaticDetection, pause } = currentSettings();
    if (!automaticDetection || (pause && pause.until === null)) {
      await ScreenshotMonitor.stopWatching().catch(() => undefined);
    }
    this.setStatus('paused');
  }

  /**
   * Asks the native side what it has seen that Recall has not processed, and
   * queues it. This is the "app was killed" recovery path.
   */
  async catchUp(): Promise<number> {
    if (!ScreenshotMonitor.isAvailable) return 0;
    if (isPaused() || !currentSettings().automaticDetection) return 0;

    try {
      const pending = await ScreenshotMonitor.getRecentUnprocessedScreenshots(40);
      if (!pending.length) return 0;

      const added = await screenshotQueue.enqueueMany(pending);
      log.info('monitor', `catch-up found ${pending.length}, queued ${added}`);
      return added;
    } catch (error) {
      log.warn('monitor', 'catch-up failed', error);
      return 0;
    }
  }

  async refreshStatus(): Promise<ScreenshotMonitorStatus> {
    if (!ScreenshotMonitor.isAvailable) return this.setStatus('background_restricted');
    return this.setStatus(await ScreenshotMonitor.getStatus());
  }

  private attachListeners(): void {
    if (!this.detectionSubscription) {
      this.detectionSubscription = ScreenshotMonitor.addListener(
        'onScreenshotDetected',
        (asset: ScreenshotAsset) => {
          log.info('monitor', `detected ${asset.id} via ${asset.detectionSource}`);
          void screenshotQueue.enqueue(asset);
        }
      );
    }

    if (!this.statusSubscription) {
      this.statusSubscription = ScreenshotMonitor.addListener('onStatusChanged', ({ status }) => {
        this.setStatus(status);
      });
    }

    this.attachAppStateListener();
  }

  private attachAppStateListener(): void {
    if (this.appStateSubscription) return;
    this.appStateSubscription = AppState.addEventListener('change', this.handleAppStateChange);
  }

  /** Leaves the app-state listener in place — see {@link handleAppStateChange}. */
  private detachListeners(): void {
    this.detectionSubscription?.remove();
    this.detectionSubscription = null;
    this.statusSubscription?.remove();
    this.statusSubscription = null;
  }

  private handleAppStateChange = (state: AppStateStatus): void => {
    if (state !== 'active') return;

    void (async () => {
      const settings = currentSettings();

      // A "pause for 1 hour" expires while the app is closed — coming back to
      // the foreground is when Recall notices and picks up where it left off.
      if (!this.started && settings.automaticDetection && !isPaused(settings)) {
        await this.start();
        return;
      }

      await this.refreshStatus();
      await this.catchUp();
      await screenshotQueue.drain();
    })();
  };

  private setStatus(status: ScreenshotMonitorStatus): ScreenshotMonitorStatus {
    if (this.status !== status) {
      this.status = status;
      this.statusListeners.forEach((listener) => listener(status));
      log.debug('monitor', `status → ${status}`);
    }
    return status;
  }
}

export const screenshotMonitorService = new ScreenshotMonitorService();
