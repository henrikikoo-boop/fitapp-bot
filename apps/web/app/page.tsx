'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '@/components/Shell';
import { api, apiV1, formatBRL, formatDate, type FinanceSummary, type Student } from '@/lib/api';

interface Overview {
  students: Student[];
  finance: FinanceSummary | null;
  pendingReviews: number;
  coachSummary?: Awaited<ReturnType<typeof apiV1.getCoachSummary>>;
}

export default function OverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Promise.all porque os três painéis são independentes; em série, a tela
    // esperaria a soma das latências em vez da maior delas.
    Promise.all([
      apiV1.listStudents(),
      api<FinanceSummary>('/finance/summary').catch(() => null),
      api<{ plans: unknown[] }>('/review-queue').catch(() => ({ plans: [] })),
      apiV1.getCoachSummary().catch(() => null),
    ])
      .then(([s, f, r, coachSummary]) =>
        setData({ students: s.students, finance: f, pendingReviews: coachSummary?.counters.pending_reviews ?? r.plans.length, coachSummary: coachSummary ?? undefined }),
      )
      .catch((err) => setError(err.message));
  }, []);

  return (
    <Shell>
      <div className="page-header">
        <div>
          <h1>Visão geral</h1>
          <p className="subtitle">Como estão seus alunos hoje.</p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {!data && !error && <div className="empty">Carregando…</div>}

      {data && (
        <>
          {data.coachSummary && <div className="grid grid-stats" style={{ marginBottom: 22 }}>
            <StatCard label="Alunos ativos" value={String(data.coachSummary.counters.active_students)} hint="carteira com consentimento ativo" />
            <StatCard label="Em risco" value={String(data.coachSummary.counters.at_risk)} hint="regra explícita e auditável" />
            <StatCard label="Mensagens" value={String(data.coachSummary.counters.unread_messages)} hint="aguardando resposta" />
            <StatCard label="Revisões" value={String(data.coachSummary.counters.pending_reviews)} hint="rascunhos não publicados" />
          </div>}
          <div className="grid grid-stats" style={{ marginBottom: 22 }}>
            <StatCard
              label="Alunos ativos"
              value={String(data.students.filter((s) => s.status === 'active').length)}
              hint={
                data.finance ? `de ${data.finance.seatLimit} vagas contratadas` : undefined
              }
            />
            <StatCard
              label="Aguardando anamnese"
              value={String(
                data.students.filter((s) => s.status === 'pending_anamnesis').length,
              )}
              hint="ainda não completaram o questionário"
            />
            <StatCard
              label="Rascunhos de IA"
              value={String(data.pendingReviews)}
              hint={data.pendingReviews > 0 ? 'aguardando sua revisão' : 'nada pendente'}
            />
            {data.finance && (
              <StatCard
                label="Receita do mês"
                value={formatBRL(data.finance.netThisMonthCents)}
                hint={`${data.finance.activeSubscriptions} assinaturas ativas`}
              />
            )}
          </div>

          {data.pendingReviews > 0 && (
            <div className="alert alert-warn">
              Você tem <strong>{data.pendingReviews}</strong>{' '}
              {data.pendingReviews === 1 ? 'rascunho gerado por IA' : 'rascunhos gerados por IA'}{' '}
              aguardando revisão.{' '}
              <Link href="/revisao" style={{ textDecoration: 'underline' }}>
                Revisar agora
              </Link>
            </div>
          )}

          <div className="card">
            <h2>Precisam de atenção</h2>
            <NeedsAttention students={data.students} />
          </div>
        </>
      )}
    </Shell>
  );
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

/**
 * Quem está sumido há mais de 3 dias. É a pergunta que o coach faz de manhã,
 * então é o que a tela inicial responde — em vez de listar todo mundo.
 */
function NeedsAttention({ students }: { students: Student[] }) {
  const threshold = Date.now() - 3 * 86_400_000;

  const stale = students
    .filter((s) => s.status === 'active')
    .map((s) => ({
      student: s,
      lastSeen: s.last_checkin_at ? new Date(s.last_checkin_at).getTime() : 0,
    }))
    .filter((r) => r.lastSeen < threshold)
    .sort((a, b) => a.lastSeen - b.lastSeen);

  if (stale.length === 0) {
    return <div className="empty">Todo mundo em dia. 🎉</div>;
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Aluno</th>
            <th>Último check-in</th>
            <th>Dias sem registro</th>
          </tr>
        </thead>
        <tbody>
          {stale.map(({ student, lastSeen }) => {
            const days = lastSeen ? Math.floor((Date.now() - lastSeen) / 86_400_000) : null;
            return (
              <tr key={student.id}>
                <td>
                  <Link href={`/alunos/${student.id}`} style={{ fontWeight: 550 }}>
                    {student.full_name ?? 'Sem nome'}
                  </Link>
                </td>
                <td className="muted">{formatDate(student.last_checkin_at ?? null)}</td>
                <td>
                  <span className={days === null || days > 7 ? 'badge badge-danger' : 'badge badge-warn'}>
                    {days === null ? 'nunca' : `${days} dias`}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
