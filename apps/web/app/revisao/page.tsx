'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '@/components/Shell';
import { PlanEditor } from '@/components/PlanEditor';
import { api, formatDate, type Plan } from '@/lib/api';

/**
 * Fila de revisão.
 *
 * Todo plano gerado por IA para um aluno com professor cai aqui e só vira
 * prescrição depois que o profissional aprova. É a materialização da regra
 * "a IA sugere, o profissional valida".
 */
export default function ReviewQueuePage() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [approvedIds, setApprovedIds] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Plan | null>(null);

  const load = useCallback(() => {
    api<{ plans: Plan[] }>('/review-queue')
      .then((r) => setPlans(r.plans))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(load, [load]);

  async function act(planId: string, action: 'approve' | 'publish' | 'reject') {
    setBusyId(planId);
    setError(null);
    try {
      if (action === 'approve') {
        await api(`/plans/${planId}/approve`, { method: 'POST' });
        setApprovedIds((current) => new Set(current).add(planId));
      } else if (action === 'publish') {
        await api(`/plans/${planId}/publish`, { method: 'POST' });
      } else {
        await api(`/plans/${planId}/reject`, { method: 'POST', body: JSON.stringify({}) });
      }
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Shell>
      <div className="page-header">
        <div>
          <h1>Revisão de IA</h1>
          <p className="subtitle">
            Rascunhos gerados automaticamente, aguardando sua validação.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="alert alert-info">
        Nada aqui foi enviado ao aluno. Um rascunho só vira prescrição depois que você
        publica — e a responsabilidade técnica passa a ser sua.
      </div>

      {!plans && !error && <div className="empty">Carregando…</div>}

      {plans?.length === 0 && (
        <div className="card">
          <div className="empty">Nenhum rascunho pendente.</div>
        </div>
      )}

      {plans?.map((plan) => (
        <div className="card" key={plan.id} style={{ marginBottom: 14 }}>
          {editing?.id === plan.id && <PlanEditor studentId={plan.student_id} kind={plan.kind} plan={plan} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              alignItems: 'flex-start',
            }}
          >
            <div>
              <div style={{ fontWeight: 600 }}>{plan.title}</div>
              <div className="small muted" style={{ marginTop: 3 }}>
                <Link href={`/alunos/${plan.student_id}`} style={{ textDecoration: 'underline' }}>
                  {plan.student_name ?? 'Aluno'}
                </Link>{' '}
                · {plan.kind === 'diet' ? 'Dieta' : 'Treino'} · gerado em{' '}
                {formatDate(plan.created_at)}
              </div>
              {plan.target_kcal && (
                <div className="small muted" style={{ marginTop: 4 }}>
                  {plan.target_kcal} kcal · P {plan.target_protein_g}g · C {plan.target_carbs_g}g ·
                  G {plan.target_fat_g}g
                </div>
              )}
              {plan.review_diff?.changed && <div className="small" style={{ marginTop: 6 }}>Diff: {plan.review_diff.summary} ({plan.review_diff.changed_fields.join(', ')})</div>}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="btn"
                onClick={() => setExpanded(expanded === plan.id ? null : plan.id)}
              >
                {expanded === plan.id ? 'Ocultar' : 'Ver conteúdo'}
              </button>
              <button className="btn" onClick={() => setEditing(plan)}>Editar e revisar</button>
              <button
                className="btn btn-primary"
                onClick={() => void act(plan.id, approvedIds.has(plan.id) ? 'publish' : 'approve')}
                disabled={busyId === plan.id}
              >
                {approvedIds.has(plan.id) ? 'Publicar para o aluno' : 'Aprovar revisão'}
              </button>
              <button
                className="btn"
                onClick={() => void act(plan.id, 'reject')}
                disabled={busyId === plan.id}
              >
                Descartar
              </button>
            </div>
          </div>

          {expanded === plan.id && (
            <pre
              className="mono"
              style={{
                marginTop: 14,
                marginBottom: 0,
                padding: 12,
                background: 'var(--surface-2)',
                borderRadius: 8,
                overflowX: 'auto',
                whiteSpace: 'pre-wrap',
              }}
            >
              {JSON.stringify(plan.content, null, 2)}
            </pre>
          )}
        </div>
      ))}
    </Shell>
  );
}
