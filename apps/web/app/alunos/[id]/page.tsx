'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Shell } from '@/components/Shell';
import { WeightChart } from '@/components/WeightChart';
import { PlanEditor } from '@/components/PlanEditor';
import {
  api, formatDate,
  type Anamnesis, type Checkin, type Measurement, type Plan, type Progress, type SkinfoldAssessment, type Student,
} from '@/lib/api';

interface Detail {
  student: Student;
  anamnesis: Anamnesis | null;
  plans: Plan[];
  checkins: Checkin[];
  measurements: Measurement[];
  skinfolds: SkinfoldAssessment[];
  progress: Progress;
}

export default function StudentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [editing, setEditing] = useState<{ kind: 'diet' | 'workout'; plan: Plan | null } | null>(null);

  const load = useCallback(() => {
    api<Detail>(`/students/${id}`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [id]);

  useEffect(load, [load]);

  async function generateSummary() {
    setSummaryBusy(true);
    try {
      const r = await api<{ summary: string }>(`/students/${id}/summary`, { method: 'POST' });
      setSummary(r.summary);
    } catch (err) {
      setSummary(`Não foi possível gerar: ${(err as Error).message}`);
    } finally {
      setSummaryBusy(false);
    }
  }

  if (error) {
    return (
      <Shell>
        <div className="alert alert-error">{error}</div>
      </Shell>
    );
  }

  if (!data) {
    return (
      <Shell>
        <div className="empty">Carregando…</div>
      </Shell>
    );
  }

  const { student, anamnesis, plans, checkins, measurements, skinfolds, progress } = data;

  const weightPoints = [
    ...measurements
      .filter((m) => m.weight_kg !== null)
      .map((m) => ({ date: m.measured_at, kg: m.weight_kg! })),
    ...checkins
      .filter((c) => c.weight_kg !== null)
      .map((c) => ({ date: c.reference_date, kg: c.weight_kg! })),
  ];

  const activeDiet = plans.find((p) => p.kind === 'diet' && p.status === 'active') ?? null;
  const activeWorkout = plans.find((p) => p.kind === 'workout' && p.status === 'active') ?? null;

  return (
    <Shell>
      <div className="page-header">
        <div>
          <Link href="/alunos" className="muted small">
            ← Alunos
          </Link>
          <h1 style={{ marginTop: 4 }}>{student.full_name ?? 'Sem nome'}</h1>
          <p className="subtitle">
            Aluno desde {formatDate(student.created_at)} ·{' '}
            {student.height_cm ? `${student.height_cm} cm` : 'altura não informada'}
          </p>
        </div>
      </div>

      {editing && (
        <PlanEditor
          studentId={student.id}
          kind={editing.kind}
          plan={editing.plan}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}

      <div className="grid grid-stats" style={{ marginBottom: 18 }}>
        <Stat label="Check-ins (30d)" value={String(progress.checkinCount)} hint={`${progress.adherenceRatePct}% dos dias`} />
        <Stat label="Sequência" value={`${progress.currentStreakDays} d`} hint="dias consecutivos" />
        <Stat
          label="Aderência à dieta"
          value={progress.avgDietAdherencePct !== null ? `${progress.avgDietAdherencePct}%` : '—'}
          hint="média no período"
        />
        <Stat
          label="Variação de peso"
          value={
            progress.weightChangeKg !== null
              ? `${progress.weightChangeKg > 0 ? '+' : ''}${progress.weightChangeKg} kg`
              : '—'
          }
          hint={
            progress.firstWeightKg && progress.lastWeightKg
              ? `${progress.firstWeightKg} → ${progress.lastWeightKg} kg`
              : 'sem registros'
          }
        />
      </div>

      <div className="grid grid-2" style={{ marginBottom: 18 }}>
        <div className="card">
          <h2>Evolução do peso</h2>
          <WeightChart points={weightPoints} />
        </div>

        <div className="card">
          <h2>Anamnese</h2>
          {anamnesis ? <AnamnesisView a={anamnesis} /> : <div className="empty small">Ainda não preenchida.</div>}
        </div>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 18 }}>
        <PlanCard
          title="Dieta"
          plan={activeDiet}
          onEdit={() => setEditing({ kind: 'diet', plan: activeDiet })}
        />
        <PlanCard
          title="Treino"
          plan={activeWorkout}
          onEdit={() => setEditing({ kind: 'workout', plan: activeWorkout })}
        />
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Leitura de progresso</h2>
          <button className="btn" onClick={generateSummary} disabled={summaryBusy}>
            {summaryBusy ? 'Gerando…' : '✨ Gerar com IA'}
          </button>
        </div>
        {summary ? (
          <>
            <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{summary}</p>
            <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>
              Texto gerado por IA a partir dos dados registrados. Revise antes de repassar ao aluno.
            </p>
          </>
        ) : (
          <div className="empty small">
            {progress.checkinCount < 3
              ? 'A partir de 3 check-ins consigo montar uma leitura.'
              : 'Clique em gerar para uma leitura automática dos últimos 30 dias.'}
          </div>
        )}
      </div>

      <div className="card">
        <h2>Check-ins recentes</h2>
        {checkins.length === 0 ? (
          <div className="empty small">Nenhum check-in registrado.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th className="num">Dieta</th>
                  <th>Treino</th>
                  <th className="num">Energia</th>
                  <th className="num">Peso</th>
                  <th>Observação</th>
                </tr>
              </thead>
              <tbody>
                {checkins.slice(0, 30).map((c) => (
                  <tr key={c.id}>
                    <td>{formatDate(c.reference_date)}</td>
                    <td className="num">
                      {c.diet_adherence_pct !== null ? `${c.diet_adherence_pct}%` : '—'}
                    </td>
                    <td>
                      {c.workout_completed === true ? '✅' : c.workout_completed === false ? '❌' : '😴'}
                    </td>
                    <td className="num">{c.energy_level ?? '—'}</td>
                    <td className="num">{c.weight_kg ? `${c.weight_kg} kg` : '—'}</td>
                    <td className="muted small">{c.notes ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-2" style={{ marginTop: 18 }}>
        <MeasurementsCard measurements={measurements} />
        <SkinfoldCard assessments={skinfolds} />
      </div>
    </Shell>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

function MeasurementsCard({ measurements }: { measurements: Measurement[] }) {
  const latest = measurements[0];
  const items = latest
    ? [
        ['Cintura', latest.waist_cm, 'cm'],
        ['Quadril', latest.hip_cm, 'cm'],
        ['Peito', latest.chest_cm, 'cm'],
        ['Braço esquerdo relaxado', latest.arm_left_relaxed_cm, 'cm'],
        ['Braço direito relaxado', latest.arm_right_relaxed_cm, 'cm'],
        ['Braço esquerdo contraído', latest.arm_left_contracted_cm, 'cm'],
        ['Braço direito contraído', latest.arm_right_contracted_cm, 'cm'],
        ['Quadríceps esquerdo', latest.thigh_left_cm, 'cm'],
        ['Quadríceps direito', latest.thigh_right_cm, 'cm'],
        ['Antebraço esquerdo', latest.forearm_left_cm, 'cm'],
        ['Antebraço direito', latest.forearm_right_cm, 'cm'],
        ['Braço legado', latest.arm_cm, 'cm'],
        ['Coxa legada', latest.thigh_cm, 'cm'],
        ['Panturrilha esquerda', latest.calf_left_cm, 'cm'],
        ['Panturrilha direita', latest.calf_right_cm, 'cm'],
      ] as const
    : [];

  return (
    <div className="card">
      <h2>Medidas corporais</h2>
      {!latest ? (
        <div className="empty small">Nenhuma medida registrada.</div>
      ) : (
        <>
          <div className="small muted" style={{ marginBottom: 10 }}>
            Última coleta: {formatDate(latest.measured_at)}
          </div>
          <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 16px', margin: 0 }}>
            {items.map(([label, value, unit]) => (
              <div key={label} style={{ display: 'contents' }}>
                <dt className="muted small">{label}</dt>
                <dd style={{ margin: 0 }}>
                  {value !== null ? `${value} ${unit}` : '—'}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}

function SkinfoldCard({ assessments }: { assessments: SkinfoldAssessment[] }) {
  const latest = assessments[0];
  const items = latest
    ? [
        ['Peitoral', latest.chest_mm],
        ['Axilar média', latest.midaxillary_mm],
        ['Tríceps', latest.triceps_mm],
        ['Subescapular', latest.subscapular_mm],
        ['Abdominal', latest.abdominal_mm],
        ['Supra-ilíaca', latest.suprailiac_mm],
        ['Quadríceps (coxa)', latest.thigh_mm],
      ] as const
    : [];

  return (
    <div className="card">
      <h2>Dobras cutâneas — Pollock 7</h2>
      {!latest ? (
        <div className="empty small">Nenhuma avaliação registrada.</div>
      ) : (
        <>
          <div className="small muted" style={{ marginBottom: 10 }}>
            Última coleta: {formatDate(latest.measured_at)} · soma: {latest.sum7_mm} mm
          </div>
          <div style={{ marginBottom: 10 }}>
            <strong>
              {latest.estimated_body_fat_pct !== null
                ? `${latest.estimated_body_fat_pct}% de gordura estimada`
                : 'Percentual não calculado'}
            </strong>
          </div>
          <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 16px', margin: 0 }}>
            {items.map(([label, value]) => (
              <div key={label} style={{ display: 'contents' }}>
                <dt className="muted small">{label}</dt>
                <dd style={{ margin: 0 }}>{value} mm</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}

function PlanCard({
  title,
  plan,
  onEdit,
}: {
  title: string;
  plan: Plan | null;
  onEdit: () => void;
}) {
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>{title}</h2>
        <button className="btn" onClick={onEdit}>
          {plan ? 'Editar' : 'Criar'}
        </button>
      </div>

      {plan ? (
        <>
          <div style={{ fontWeight: 550, marginBottom: 4 }}>{plan.title}</div>
          <div className="small muted">
            Versão {plan.version} · publicado em {formatDate(plan.created_at)}
            {plan.created_by === 'ai' && ' · rascunho original de IA'}
          </div>
          {plan.target_kcal && (
            <div className="small muted" style={{ marginTop: 6 }}>
              {plan.target_kcal} kcal · P {plan.target_protein_g}g · C {plan.target_carbs_g}g · G{' '}
              {plan.target_fat_g}g
            </div>
          )}
        </>
      ) : (
        <div className="empty small">Nenhum plano ativo.</div>
      )}
    </div>
  );
}

const GOAL_LABEL: Record<string, string> = {
  fat_loss: 'Emagrecimento',
  muscle_gain: 'Ganho de massa',
  maintenance: 'Manutenção',
  health: 'Saúde geral',
  performance: 'Performance',
};

const ACTIVITY_LABEL: Record<string, string> = {
  sedentary: 'Sedentário',
  light: 'Leve',
  moderate: 'Moderado',
  high: 'Intenso',
  athlete: 'Atleta',
};

function AnamnesisView({ a }: { a: Anamnesis }) {
  // Alertas clínicos primeiro: é o que muda a conduta do profissional.
  const alerts: string[] = [];
  if (a.has_chronic_condition) alerts.push(`Condições: ${a.chronic_conditions.join(', ') || 'não detalhado'}`);
  if (a.takes_medication) alerts.push(`Medicamentos: ${a.medications.join(', ') || 'não detalhado'}`);
  if (a.is_pregnant_or_breastfeeding) alerts.push('Gestante ou lactante');
  if (a.food_allergies.length) alerts.push(`Alergias: ${a.food_allergies.join(', ')}`);
  if (a.injuries.length) alerts.push(`Lesões: ${a.injuries.join(', ')}`);

  return (
    <>
      {alerts.length > 0 && (
        <div className="alert alert-warn" style={{ marginBottom: 14 }}>
          <strong>Atenção clínica</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {alerts.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 16px', margin: 0 }}>
        <dt className="muted small">Objetivo</dt>
        <dd style={{ margin: 0 }}>{a.goal ? GOAL_LABEL[a.goal] ?? a.goal : '—'}</dd>
        <dt className="muted small">Atividade</dt>
        <dd style={{ margin: 0 }}>
          {a.activity_level ? ACTIVITY_LABEL[a.activity_level] ?? a.activity_level : '—'}
        </dd>
        <dt className="muted small">Treinos/semana</dt>
        <dd style={{ margin: 0 }}>{a.training_days_per_week ?? '—'}</dd>
        <dt className="muted small">Peso informado</dt>
        <dd style={{ margin: 0 }}>{a.weight_kg ? `${a.weight_kg} kg` : '—'}</dd>
        <dt className="muted small">Restrições</dt>
        <dd style={{ margin: 0 }}>{a.dietary_restrictions.join(', ') || 'nenhuma'}</dd>
        <dt className="muted small">Concluída em</dt>
        <dd style={{ margin: 0 }}>{formatDate(a.completed_at)}</dd>
      </dl>
    </>
  );
}
