import {
  createMobileApiClient,
  createMobileRuntimeConfig,
  createMobileSupabaseClient,
} from '@fitapp/mobile-core';

export const config = createMobileRuntimeConfig({
  role: 'student',
  apiBaseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://example.supabase.co',
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? 'mobile-build-placeholder',
  allowedInviteHosts: [],
});

export const supabase = createMobileSupabaseClient(config);
export const api = createMobileApiClient(config.apiBaseUrl, supabase);
