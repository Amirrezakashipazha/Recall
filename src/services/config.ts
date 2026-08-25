/**
 * Runtime configuration, read from `EXPO_PUBLIC_*` environment variables.
 *
 * Anything here is embedded in the app bundle and is therefore public. Prefer
 * `analysisEndpoint`, which keeps the model key on a server; `geminiApiKey` is
 * the no-server alternative and is readable by anyone who unzips the APK.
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

  /**
   * Calls Gemini directly from the device, with no endpoint to deploy. Used
   * only when `analysisEndpoint` is unset — see `geminiAIService` for why the
   * server path is preferred for anything distributed.
   */
  geminiApiKey: env('EXPO_PUBLIC_GEMINI_API_KEY'),
  /** Overrides the default model, e.g. to a Flash-Lite variant. */
  geminiModel: env('EXPO_PUBLIC_GEMINI_MODEL'),

  supabaseUrl: env('EXPO_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: env('EXPO_PUBLIC_SUPABASE_ANON_KEY'),

  /**
   * Forces the mock analyzer even when a real endpoint is configured. Useful for
   * demoing the zero-input flow without spending tokens.
   */
  forceMockAI: env('EXPO_PUBLIC_RECALL_FORCE_MOCK_AI') === 'true',
} as const;

export const hasCloudAnalysis = Boolean(config.analysisEndpoint) && !config.forceMockAI;
export const hasDirectAnalysis = Boolean(config.geminiApiKey) && !config.forceMockAI;
export const hasSupabase = Boolean(config.supabaseUrl && config.supabaseAnonKey);
