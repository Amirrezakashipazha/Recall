import type { ScreenshotAsset, ScreenshotMonitorStatus } from '@modules/screenshot-monitor';
import type { Language } from '@/localization/languages';

export type { ScreenshotAsset, ScreenshotMonitorStatus, Language };

// ---------------------------------------------------------------- AI results

export type ScreenshotCategory =
  | 'shopping'
  | 'places'
  | 'food'
  | 'events'
  | 'travel'
  | 'messages'
  | 'tasks'
  | 'ideas'
  | 'reading'
  | 'entertainment'
  | 'receipts'
  | 'other';

export const SCREENSHOT_CATEGORIES: ScreenshotCategory[] = [
  'shopping',
  'places',
  'food',
  'events',
  'travel',
  'messages',
  'tasks',
  'ideas',
  'reading',
  'entertainment',
  'receipts',
  'other',
];

/**
 * What the user probably wanted when they took the screenshot. Classification
 * on its own is not enough to act on — intent is what drives suggestions.
 */
export type LikelyIntent =
  | 'consider_purchase'
  | 'compare_prices'
  | 'visit_later'
  | 'try_recipe'
  | 'book_table'
  | 'attend_event'
  | 'catch_flight'
  | 'reply_later'
  | 'follow_up'
  | 'read_later'
  | 'watch_later'
  | 'remember_detail'
  | 'keep_record'
  | 'do_task'
  | (string & {});

export type SuggestedActionType =
  | 'wishlist'
  | 'price_watch'
  | 'reminder'
  | 'calendar'
  | 'map'
  | 'open_url'
  | 'reply'
  | 'read_later'
  | 'note'
  | 'archive';

export interface SuggestedAction {
  type: SuggestedActionType;
  label: string;
  /** ISO date the action refers to, when the screenshot implies a moment in time. */
  dueAt?: string;
  url?: string;
  query?: string;
}

export interface ScreenshotEntities {
  people?: string[];
  products?: string[];
  brands?: string[];
  locations?: string[];
  prices?: Array<{ amount: number; currency?: string }>;
  dates?: string[];
  times?: string[];
  urls?: string[];
}

/** Which analyzer produced a result, so a weaker one is never mistaken for Gemini. */
export type AnalysisSource = 'mock' | 'vision' | 'datevision' | 'gemini';

/**
 * Why a screenshot was read on the phone instead of online.
 *
 * Present only on a reading that is known to be the weaker one, which is what
 * the "may not be accurate" notice is driven by. An online reading has none.
 */
export type DegradedReason =
  /** No internet connection when the screenshot was analysed. */
  | 'offline'
  /** Online analysis is a paid feature and this user is on the free plan. */
  | 'free_plan'
  /** This month's online analyses were already used up. */
  | 'quota'
  /** Online analysis was reachable in principle but the request failed. */
  | 'cloud_failed'
  /** The user turned online analysis off in Settings. */
  | 'cloud_off'
  /** No Metis endpoint is configured in this build. */
  | 'cloud_unconfigured';

export interface ScreenshotAnalysis {
  title: string;
  summary: string;
  category: ScreenshotCategory;
  /** 0..1 */
  confidence: number;
  likelyIntent?: LikelyIntent;
  entities: ScreenshotEntities;
  tags: string[];
  suggestedActions: SuggestedAction[];
  /** Which analyzer produced this, so a mock result is never mistaken for real. */
  source?: AnalysisSource;
  /** Set when this is the on-phone reading standing in for the online one. */
  degradedReason?: DegradedReason;
}

// ------------------------------------------------------------------- privacy

export type PrivacyVerdict = 'safe' | 'sensitive' | 'unknown';

export type SensitiveKind =
  | 'password'
  | 'otp'
  | 'recovery_codes'
  | 'banking'
  | 'card'
  | 'seed_phrase'
  | 'private_key'
  | 'identity_document'
  | 'medical';

export interface PrivacyResult {
  verdict: PrivacyVerdict;
  /** 0..1 — how sure the scanner is that this is sensitive. */
  score: number;
  kinds: SensitiveKind[];
  reason?: string;
}

// ---------------------------------------------------------------- persistence

export type ScreenshotStatus =
  /** Found, but the user has not yet said whether to analyse it. */
  | 'awaiting'
  | 'pending'
  | 'processing'
  | 'analyzed'
  | 'failed'
  | 'withheld';

export interface ScreenshotRecord {
  id: string;
  assetId: string;
  uri: string;
  localUri?: string | null;
  fileName?: string | null;
  width?: number | null;
  height?: number | null;
  byteSize?: number | null;
  /** When the screenshot was taken. */
  createdAt: number;
  /** When Recall discovered it. */
  detectedAt: number;
  contentHash?: string | null;
  status: ScreenshotStatus;
  privacy: PrivacyVerdict;
  privacyReason?: string | null;
  title?: string | null;
  summary?: string | null;
  category?: ScreenshotCategory | null;
  confidence?: number | null;
  likelyIntent?: LikelyIntent | null;
  tags: string[];
  analysis?: ScreenshotAnalysis | null;
  /** Surfaced in "Needs attention" until the user deals with it. */
  needsAttention: boolean;
  attentionResolvedAt?: number | null;
  archivedAt?: number | null;
  syncedAt?: number | null;
  updatedAt: number;
}

// ----------------------------------------------------------------- job queue

export type ScreenshotJobStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface ScreenshotJob {
  id: string;
  assetId: string;
  uri: string;
  localUri?: string | null;
  createdAt: number;
  status: ScreenshotJobStatus;
  retries: number;
  lastError?: string | null;
  /** Epoch ms before which this job should not be retried. */
  nextAttemptAt: number;
}

// ------------------------------------------------------------- notifications

export type NotificationPriority = 'none' | 'low' | 'medium' | 'high';

// ---------------------------------------------------------------- settings

export interface PauseState {
  /** Epoch ms the pause expires, or `null` for "until I turn it back on". */
  until: number | null;
}

export interface RecallSettings {
  automaticDetection: boolean;
  /** Ask about each new screenshot instead of analysing it straight away. */
  askBeforeAnalysing: boolean;
  notifications: boolean;
  sensitiveContentProtection: boolean;
  /**
   * Send screenshots that passed the privacy check to Gemini for the accurate
   * reading. Off means everything is read on the phone, as it always was.
   */
  cloudAnalysis: boolean;
  cloudSync: boolean;
  onboardingCompleted: boolean;
  pause: PauseState | null;
  language: Language;
}

export interface CollectionSummary {
  category: ScreenshotCategory;
  label: string;
  count: number;
}
