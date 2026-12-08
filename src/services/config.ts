/**
 * Runtime configuration, read from `EXPO_PUBLIC_*` environment variables.
 *
 * Anything here is embedded in the app bundle and is therefore public. Note
 * what is *not* here: screenshot analysis has no endpoint and no API key,
 * because it runs entirely on the device.
 */

function env(name: string): string | undefined {
  const value = process.env[name];
  return value && value.length ? value : undefined;
}

export const config = {
  /**
   * Optional metadata backup only. Screenshot images are never uploaded; the
   * local SQLite database is the source of truth.
   */
  supabaseUrl: env('EXPO_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: env('EXPO_PUBLIC_SUPABASE_ANON_KEY'),
} as const;

export const hasSupabase = Boolean(config.supabaseUrl && config.supabaseAnonKey);
