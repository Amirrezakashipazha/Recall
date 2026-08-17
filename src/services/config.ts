/**
 * Runtime configuration, read from `EXPO_PUBLIC_*` environment variables.
 *
 * Anything here is embedded in the app bundle and is therefore public. The
 * model API key deliberately does **not** live here — screenshots are sent to
 * Recall's own analysis endpoint, which holds the key server-side.
 */

function env(name: string): string | undefined {
  const value = process.env[name];
  return value && value.length ? value : undefined;
}

export const config = {
  /**
   * HTTPS endpoint that accepts a prepared screenshot and returns a
   * `ScreenshotAnalysis`. See `supabase/functions/analyze-screenshot`.
   */
  analysisEndpoint: env('EXPO_PUBLIC_RECALL_ANALYSIS_URL'),

  supabaseUrl: env('EXPO_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: env('EXPO_PUBLIC_SUPABASE_ANON_KEY'),

  /**
   * Forces the mock analyzer even when a real endpoint is configured. Useful for
   * demoing the zero-input flow without spending tokens.
   */
  forceMockAI: env('EXPO_PUBLIC_RECALL_FORCE_MOCK_AI') === 'true',
} as const;

export const hasCloudAnalysis = Boolean(config.analysisEndpoint) && !config.forceMockAI;
export const hasSupabase = Boolean(config.supabaseUrl && config.supabaseAnonKey);
