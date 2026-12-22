/**
 * Runtime configuration, read from `EXPO_PUBLIC_*` environment variables.
 *
 * Every value here is embedded in the app bundle at build time and is therefore
 * readable by anyone who unzips the APK — the Metis key included, deliberately
 * (see `metisApiKey`). Reading on the device needs none of this and keeps
 * working when all of it is missing.
 */

function env(name: string): string | undefined {
  const value = process.env[name];
  return value && value.length ? value : undefined;
}

export const config = {
  supabaseUrl: env('EXPO_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: env('EXPO_PUBLIC_SUPABASE_ANON_KEY'),
  // Written out in full: only then does the build put the value in the bundle.
  bazaarRsaKey: process.env.EXPO_PUBLIC_BAZAAR_RSA_KEY || undefined,
  // Each of the three below is written out in full for the same reason as the
  // Bazaar key: Expo's babel plugin only inlines a literal
  // `process.env.EXPO_PUBLIC_*`, so reading one through a helper leaves it
  // undefined in a built bundle.
  /** Gemini model asked for through Metis. */
  metisModel: process.env.EXPO_PUBLIC_METIS_MODEL || 'gemini-3.5-flash-lite',
  /**
   * Metis API key, baked into the bundle at build time.
   *
   * It is therefore readable by anyone who unzips the APK, and it spends your
   * Metis balance — the build-time injection is what puts it in the artifact,
   * not what hides it. A spending cap on the Metis account is the only real
   * protection; rotate the key if usage ever looks wrong.
   */
  metisApiKey: process.env.EXPO_PUBLIC_METIS_API_KEY || undefined,
  /** Overrides where Metis itself lives. Only needed for testing. */
  metisBaseUrl: process.env.EXPO_PUBLIC_METIS_BASE_URL || undefined,
  /**
   * Pretends the user holds this plan, so paid features can be tried without
   * buying one. `monthly` or `sixMonths`; anything else is ignored.
   *
   * `pnpm apk` sets it to `monthly` by default, so a sideloaded APK can use
   * online analysis out of the box. `storeBuild` below is what stops it ever
   * reaching a paying user (see `forcedPlan` in billing).
   */
  devForcePlan: process.env.EXPO_PUBLIC_DEV_FORCE_PLAN || undefined,
  /**
   * Whether this build is headed for a store (Cafe Bazaar, Google Play).
   *
   * Set by the builds that produce a store artifact and by nothing else:
   * `pnpm apk:prod` and `pnpm aab:prod` pass it as a Docker build arg, and
   * eas.json sets it on the production profile. Both put it in the build
   * environment rather than `.env`, which cannot override it, so a store
   * artifact can never pick up a forced plan left in a local `.env`.
   */
  storeBuild: process.env.EXPO_PUBLIC_STORE_BUILD === '1',
} as const;

export const hasSupabase = Boolean(config.supabaseUrl && config.supabaseAnonKey);

export interface MetisEndpoint {
  /** Where `:generateContent` requests are posted. */
  url: string;
  headers: Record<string, string>;
}

const METIS_API = 'https://api.metisai.ir';

/**
 * Where online analysis sends its requests, or `null` when there is no key.
 *
 * Requests go straight from the phone to Metis — no server of Recall's own in
 * between, which also means nothing of Recall's can be blocked or go down
 * between the user and `api.metisai.ir`.
 *
 * The cost of that is the key: it ships inside the app (see `metisApiKey`).
 * Cap the spend on the Metis account.
 */
export function metisEndpoint(model = config.metisModel): MetisEndpoint | null {
  if (!config.metisApiKey) return null;

  const base = (config.metisBaseUrl ?? METIS_API).replace(/\/+$/, '');
  return {
    url: `${base}/v1beta/models/${model}:generateContent`,
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': config.metisApiKey,
    },
  };
}

export const hasCloudAnalysis = metisEndpoint() !== null;
