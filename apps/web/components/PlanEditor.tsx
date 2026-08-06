'use client';

import { useEffect, useState } from 'react';
import { api, type Plan } from '@/lib/api';

const EMPTY_DIET = {
  meals: [
    {
      name: 'Café da manhã',
      time: '07:00',
      items: [{ food: '', qty: 1, unit: 'unidade', kcal: 0, p: 0, c: 0, f: 0 }],
    },
  ],
  notes: '',
};

const EMPTY_WORKOUT = {
  sessions: [
    {
      day: 'Treino A - Segunda',
      focus: '',
      exercises: [{ name: '', sets: 3, reps: '10-12', rest_s: 60, notes: '' }],
    },
  ],
  notes: '',
};

interface PlanTemplate {
  id: string;
  code: string;
  kind: 'diet' | 'workout';
  title: string;
  content: Record<string, unknown>;
  target_kcal: number | null;
  target_protein_g: number | null;
  target_carbs_g: number | null;
  target_fat_g: number | null;
}

/**
 * Editor de plano.
 *
 * O conteúdo é editado como JSON. É uma escolha consciente para esta fase: o
 * formato ainda está mudando, e um editor visual travaria o esquema cedo
 * demais. O JSON é validado antes de sair da tela, então erro de digitação
 * não vira plano quebrado no chat do aluno.
 */
export function PlanEditor({
  studentId,
  kind,
  plan,
  onClose,
  onSaved,
}: {
  studentId: string;
  kind: 'diet' | 'workout';
  plan: Plan | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(
    plan?.title ?? (kind === 'diet' ? 'Plano alimentar' : 'Plano de treino'),
  );
  const [json, setJson] = useState(
    JSON.stringify(plan?.content ?? (kind === 'diet' ? EMPTY_DIET : EMPTY_WORKOUT), null, 2),
  );
  const [targetKcal, setTargetKcal] = useState(plan?.target_kcal?.toString() ?? '');
  const [targetProtein, setTargetProtein] = useState(plan?.target_protein_g?.toString() ?? '');
  const [targetCarbs, setTargetCarbs] = useState(plan?.target_carbs_g?.toString() ?? '');
  const [targetFat, setTargetFat] = useState(plan?.target_fat_g?.toString() ?? '');
  const [templates, setTemplates] = useState<PlanTemplate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (plan) return;
    api<{ templates: PlanTemplate[] }>(`/plan-templates?kind=${kind}`)
      .then((result) => setTemplates(result.templates))
      .catch(() => setTemplates([]));
  }, [kind, plan]);

  function applyTemplate(code: string) {
    const template = templates.find((item) => item.code === code);
    if (!template) {
      setTitle(kind === 'diet' ? 'Plano alimentar' : 'Plano de treino');
      setJson(JSON.stringify(kind === 'diet' ? EMPTY_DIET : EMPTY_WORKOUT, null, 2));
      setTargetKcal(''); setTargetProtein(''); setTargetCarbs(''); setTargetFat('');
      return;
    }
    setTitle(template.title);
    setJson(JSON.stringify(template.content, null, 2));
    setTargetKcal(template.target_kcal?.toString() ?? '');
    setTargetProtein(template.target_protein_g?.toString() ?? '');
    setTargetCarbs(template.target_carbs_g?.toString() ?? '');
    setTargetFat(template.target_fat_g?.toString() ?? '');
  }

  async function save(publish: boolean) {
    setError(null);

    let content: Record<string, unknown>;
    try {
      content = JSON.parse(json);
    } catch (err) {
      setError(`JSON inválido: ${(err as Error).message}`);
      return;
    }

    const key = kind === 'diet' ? 'meals' : 'sessions';
    if (!Array.isArray((content as Record<string, unknown>)[key])) {
      setError(`O conteúdo precisa ter um array "${key}".`);
      return;
    }

    setBusy(true);
    try {
      const optionalNumber = (value: string, label: string): number | null => {
        if (!value.trim()) return null;
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) throw new Error(`${label} inválido.`);
        return parsed;
      };
      const payload = {
        title,
        content,
        ...(kind === 'diet' ? {
          targetKcal: optionalNumber(targetKcal, 'Alvo calórico'),
          targetProteinG: optionalNumber(targetProtein, 'Proteína'),
          targetCarbsG: optionalNumber(targetCarbs, 'Carboidratos'),
          targetFatG: optionalNumber(targetFat, 'Gorduras'),
        } : {}),
      };

      // Editar um plano ativo cria uma versão nova em vez de sobrescrever: o
      // histórico do que o aluno seguiu no passado tem que continuar existindo.
      const saved = plan
        ? await api<{ plan: Plan }>(`/plans/${plan.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await api<{ plan: Plan }>(`/students/${studentId}/plans/${kind}`, {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      if (publish) {
        if (saved.plan.ai_generation_id) {
          await api(`/plans/${saved.plan.id}/approve`, { method: 'POST' });
        }
        await api(`/plans/${saved.plan.id}/publish`, { method: 'POST' });
      }

      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 18, borderColor: 'var(--accent)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <h2 style={{ margin: 0 }}>
          {plan ? 'Editar' : 'Criar'} {kind === 'diet' ? 'dieta' : 'treino'}
        </h2>
        <button className="btn" onClick={onClose} disabled={busy}>
          Fechar
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {!plan && templates.length > 0 && (
        <div className="field">
          <label htmlFor="plan-template">Começar de um template</label>
          <select id="plan-template" defaultValue="" onChange={(event) => applyTemplate(event.target.value)}>
            <option value="">Em branco</option>
            {templates.map((template) => <option key={template.code} value={template.code}>{template.title}</option>)}
          </select>
          <div className="small muted" style={{ marginTop: 5 }}>Você pode editar todo o conteúdo antes de salvar ou publicar.</div>
        </div>
      )}

      <div className="field">
        <label htmlFor="plan-title">Título</label>
        <input id="plan-title" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>

      {kind === 'diet' && (
        <div className="grid grid-2">
          <div className="field">
            <label htmlFor="plan-kcal">Alvo calórico (kcal/dia)</label>
            <input id="plan-kcal" type="number" value={targetKcal} onChange={(e) => setTargetKcal(e.target.value)} placeholder="ex: 1900" />
          </div>
          <div className="field">
            <label htmlFor="plan-protein">Proteína (g/dia)</label>
            <input id="plan-protein" type="number" min="0" value={targetProtein} onChange={(e) => setTargetProtein(e.target.value)} placeholder="ex: 120" />
          </div>
          <div className="field">
            <label htmlFor="plan-carbs">Carboidratos (g/dia)</label>
            <input id="plan-carbs" type="number" min="0" value={targetCarbs} onChange={(e) => setTargetCarbs(e.target.value)} placeholder="ex: 170" />
          </div>
          <div className="field">
            <label htmlFor="plan-fat">Gorduras (g/dia)</label>
            <input id="plan-fat" type="number" min="0" value={targetFat} onChange={(e) => setTargetFat(e.target.value)} placeholder="ex: 50" />
          </div>
        </div>
      )}

      <div className="field">
        <label htmlFor="plan-json">Conteúdo</label>
        <textarea
          id="plan-json"
          value={json}
          onChange={(e) => setJson(e.target.value)}
          spellCheck={false}
        />
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" onClick={() => save(true)} disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar e publicar para o aluno'}
        </button>
        <button className="btn" onClick={() => save(false)} disabled={busy}>
          Salvar como rascunho
        </button>
      </div>

      <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>
        Ao publicar, o aluno recebe o plano no chat na hora.
      </p>
    </div>
  );
}
