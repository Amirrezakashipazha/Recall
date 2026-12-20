/**
 * Public surface of the `screenshot-monitor` Expo module.
 *
 * The React Native application never talks to MediaStore or PhotoKit directly —
 * it subscribes to `onScreenshotDetected` and asks for catch-up work on resume.
 */

export type ScreenshotAsset = {
  /**
   * Stable platform asset identifier.
   * - Android: the MediaStore `_ID` as a string.
   * - iOS: the `PHAsset.localIdentifier`.
   *
   * This is the same identifier `expo-media-library` uses, so it can be passed
   * straight to `MediaLibrary.getAssetInfoAsync(id)`.
   */
  id: string;
  /**
   * Canonical URI for the asset (`content://` on Android, `ph://` on iOS).
   * Prefer {@link ScreenshotAsset.localUri} when a readable file path is needed.
   */
  uri: string;
  /** Epoch milliseconds the screenshot was created. */
  createdAt: number;
  width?: number;
  height?: number;
  /** `file://` path when the platform exposes one directly. */
  localUri?: string;
  fileName?: string;
  mimeType?: string;
  /** Size in bytes when known. */
  byteSize?: number;
  /** Album / bucket the asset lives in, useful for debugging detection. */
  albumName?: string;
  /**
   * How confident the native detector is that this really is a screenshot
   * (0..1). Anything below ~0.5 is not emitted.
   */
  detectionConfidence: number;
  /** Which signal fired: `metadata` (system flag), `path`, `filename`, `dimensions`. */
  detectionSource: ScreenshotDetectionSource;
};

export type ScreenshotDetectionSource =
  | 'metadata'
  | 'path'
  | 'filename'
  | 'dimensions'
  | 'screenshot_event';

export type ScreenshotMonitorStatus =
  | 'active'
  | 'paused'
  | 'permission_required'
  | 'background_restricted';

export type ScreenshotMonitorEvents = {
  onScreenshotDetected: (asset: ScreenshotAsset) => void;
  onStatusChanged: (payload: { status: ScreenshotMonitorStatus }) => void;
};

export type ScreenshotMonitorEventName = keyof ScreenshotMonitorEvents;

export type Subscription = { remove(): void };

export interface ScreenshotQuestion {
  assetId: string;
  channelId: string;
  title: string;
  yes: string;
  no: string;
  rtl: boolean;
}

export interface ScreenshotMonitorModule {
  /** `true` when the native module is linked into this binary. */
  readonly isAvailable: boolean;

  start(): Promise<void>;
  /** Keeps detecting while the app is closed, with a permanent notification. Android only. */
  startWatching(title: string, text: string): Promise<void>;
  stopWatching(): Promise<void>;
  /**
   * Android only: posts a question with its buttons visible while collapsed.
   * Resolves `false` where that is not available.
   */
  showQuestion(question: ScreenshotQuestion): Promise<boolean>;
  dismissQuestion(assetId: string): Promise<void>;
  stop(): Promise<void>;

  getStatus(): Promise<ScreenshotMonitorStatus>;

  /**
   * Catch-up query. Returns screenshots newer than the last processed marker
   * that have not been marked processed yet, oldest first.
   */
  getRecentUnprocessedScreenshots(limit?: number): Promise<ScreenshotAsset[]>;

  markProcessed(id: string): Promise<void>;

  /** Clears the processed ledger — used by "reset" in Settings. */
  resetProcessedState(): Promise<void>;

  addListener<E extends ScreenshotMonitorEventName>(
    event: E,
    listener: ScreenshotMonitorEvents[E]
  ): Subscription;
}
