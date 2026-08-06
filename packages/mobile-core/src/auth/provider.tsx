import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface MobileAuthContextValue {
  session: Session | null;
  loading: boolean;
  signIn(email: string, password: string): Promise<{ error: Error | null }>;
  signOut(): Promise<{ error: Error | null }>;
}

const MobileAuthContext = createContext<MobileAuthContextValue | null>(null);

export function MobileAuthProvider({ client, children }: { client: SupabaseClient; children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    void client.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session);
        setLoading(false);
      }
    });
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) setSession(nextSession);
    });
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const value = useMemo<MobileAuthContextValue>(() => ({
    session,
    loading,
    async signIn(email, password) {
      const result = await client.auth.signInWithPassword({ email: email.trim(), password });
      return { error: result.error ? new Error('E-mail ou senha incorretos.') : null };
    },
    async signOut() {
      const result = await client.auth.signOut();
      return { error: result.error ? new Error('Não foi possível encerrar a sessão.') : null };
    },
  }), [client, loading, session]);

  return <MobileAuthContext.Provider value={value}>{children}</MobileAuthContext.Provider>;
}

export function useMobileAuth(): MobileAuthContextValue {
  const value = useContext(MobileAuthContext);
  if (!value) throw new Error('useMobileAuth precisa estar dentro de MobileAuthProvider');
  return value;
}
