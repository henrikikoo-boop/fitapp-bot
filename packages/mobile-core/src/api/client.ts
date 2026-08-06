import { ApiClient } from '@fitapp/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';

export function createMobileApiClient(baseUrl: string, supabase: SupabaseClient): ApiClient {
  return new ApiClient({
    baseUrl: `${baseUrl.replace(/\/$/, '')}/v1`,
    auth: {
      getAccessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
      refreshAccessToken: async () => (await supabase.auth.refreshSession()).data.session?.access_token ?? null,
    },
    timeoutMs: 15_000,
    maxRetries: 2,
  });
}
