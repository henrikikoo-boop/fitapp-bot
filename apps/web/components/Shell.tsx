'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase';

const NAV = [
  { href: '/', label: 'Visão geral' },
  { href: '/alunos', label: 'Alunos' },
  { href: '/revisao', label: 'Revisão de IA' },
  { href: '/inbox', label: 'Inbox' },
  { href: '/agenda', label: 'Agenda' },
  { href: '/relatorios', label: 'Relatórios' },
  { href: '/financeiro', label: 'Financeiro' },
];

/**
 * Casca autenticada. Redireciona para /login se não houver sessão e mantém a
 * verificação viva: um logout em outra aba precisa refletir aqui, senão o
 * usuário fica olhando dados de uma sessão que já não existe.
 */
export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const supabase = createClient();

    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace('/login');
      else setReady(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) router.replace('/login');
    });

    return () => sub.subscription.unsubscribe();
  }, [router]);

  if (!ready) {
    return <div className="empty">Carregando…</div>;
  }

  return (
    <div className="shell">
      <nav className="sidebar">
        <div className="brand">Ascenda</div>
        {NAV.map((item) => {
          const active =
            item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className="nav-link"
              aria-current={active ? 'page' : undefined}
            >
              {item.label}
            </Link>
          );
        })}
        <div className="sidebar-footer">
          <button
            className="btn"
            style={{ width: '100%' }}
            onClick={async () => {
              await createClient().auth.signOut();
              router.replace('/login');
            }}
          >
            Sair
          </button>
        </div>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
