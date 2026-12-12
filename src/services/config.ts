/**
 * Runtime configuration, read from `EXPO_PUBLIC_*` environment variables.
 *
 * Anything here is embedded in the app bundle and is therefore public.
 * Analysis needs none of it: it runs entirely on the device.
 */

function env(name: string): string | undefined {
  const value = process.env[name];
  return value && value.length ? value : undefined;
}

export const config = {
  supabaseUrl: env('EXPO_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: env('EXPO_PUBLIC_SUPABASE_ANON_KEY'),

} as const;

export const hasSupabase = Boolean(config.supabaseUrl && config.supabaseAnonKey);
