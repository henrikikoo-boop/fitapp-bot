import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MobileRuntimeConfig } from '../config';
import { secureSessionStorage } from './secure-storage';

export function createMobileSupabaseClient(config: MobileRuntimeConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      storage: secureSessionStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
}
