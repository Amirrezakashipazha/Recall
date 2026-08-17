import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'react-native-url-polyfill/auto';

import { config, hasSupabase } from '@/services/config';

let client: SupabaseClient | null = null;

/**
 * Lazily builds the Supabase client, or returns `null` when the project is not
 * configured. Recall is local-first — every caller must cope with `null` rather
 * than assume a backend exists.
 */
export function getSupabase(): SupabaseClient | null {
  if (!hasSupabase) return null;

  if (!client) {
    client = createClient(config.supabaseUrl!, config.supabaseAnonKey!, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        // React Native has no URL bar to parse a session out of.
        detectSessionInUrl: false,
      },
    });
  }

  return client;
}
