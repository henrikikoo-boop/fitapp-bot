'use client';

import { createBrowserClient } from '@supabase/ssr';

/**
 * Cliente do navegador. Usa a chave pública/publishable — as políticas de RLS valem aqui,
 * e é por isso que a service key nunca pode aparecer no bundle do front.
 */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
