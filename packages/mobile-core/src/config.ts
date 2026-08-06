export type MobileAppRole = 'student' | 'coach';

export interface MobileRuntimeConfig {
  apiBaseUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  role: MobileAppRole;
  allowedInviteHosts: readonly string[];
}

function required(name: string, value: string | undefined): string {
  if (!value?.trim()) throw new Error(`${name} não configurado`);
  return value.trim();
}

export function createMobileRuntimeConfig(input: {
  apiBaseUrl?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  role: MobileAppRole;
  allowedInviteHosts?: readonly string[];
}): MobileRuntimeConfig {
  const apiBaseUrl = required('EXPO_PUBLIC_API_URL', input.apiBaseUrl);
  const supabaseUrl = required('EXPO_PUBLIC_SUPABASE_URL', input.supabaseUrl);
  const supabaseAnonKey = required('EXPO_PUBLIC_SUPABASE_ANON_KEY', input.supabaseAnonKey);
  new URL(apiBaseUrl);
  new URL(supabaseUrl);
  return {
    apiBaseUrl: apiBaseUrl.replace(/\/$/, ''),
    supabaseUrl,
    supabaseAnonKey,
    role: input.role,
    allowedInviteHosts: input.allowedInviteHosts ?? [],
  };
}
