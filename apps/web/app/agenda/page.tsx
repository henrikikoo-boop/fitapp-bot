'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api, formatDate } from '@/lib/api';

interface AgendaEvent {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  status: 'scheduled' | 'completed' | 'canceled' | 'no_show';
  notes: string | null;
}

export default function AgendaPage() {
  const [events, setEvents] = useState<AgendaEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      setEvents((await api<{ events: AgendaEvent[] }>('/agenda')).events);
    } catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível carregar a agenda.'); }
  }

  useEffect(() => { void load(); }, []);

  async function createEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(null);
    const form = new FormData(event.currentTarget);
    try {
      await api('/agenda', { method: 'POST', body: JSON.stringify({
        title: String(form.get('title') ?? ''),
        startsAt: new Date(String(form.get('startsAt'))).toISOString(),
        endsAt: new Date(String(form.get('endsAt'))).toISOString(),
        notes: String(form.get('notes') ?? '') || null,
      }) });
      event.currentTarget.reset(); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível criar o compromisso.'); }
    finally { setSaving(false); }
  }

  async function cancel(id: string) {
    setError(null);
    try { await api(`/agenda/${id}`, { method: 'DELETE' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível cancelar.'); }
  }

  return <Shell>
    <div className="page-header"><div><h1>Agenda</h1><p className="subtitle">Compromissos, retornos e acompanhamento da carteira.</p></div></div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    <div className="grid grid-2">
      <form className="card" onSubmit={createEvent}>
        <h2>Novo compromisso</h2>
        <div className="field"><label htmlFor="title">Título</label><input id="title" name="title" required maxLength={160} placeholder="Avaliação mensal" /></div>
        <div className="grid grid-2">
          <div className="field"><label htmlFor="startsAt">Começa</label><input id="startsAt" name="startsAt" type="datetime-local" required /></div>
          <div className="field"><label htmlFor="endsAt">Termina</label><input id="endsAt" name="endsAt" type="datetime-local" required /></div>
        </div>
        <div className="field"><label htmlFor="notes">Observações</label><textarea id="notes" name="notes" style={{ minHeight: 90 }} maxLength={4000} /></div>
        <button className="btn btn-primary" disabled={saving}>{saving ? 'Salvando…' : 'Adicionar à agenda'}</button>
      </form>
      <section className="card" aria-labelledby="events-heading">
        <h2 id="events-heading">Próximos compromissos</h2>
        {!events && !error && <div className="empty">Carregando…</div>}
        {events?.length === 0 && <div className="empty">Nenhum compromisso agendado.</div>}
        {events && events.length > 0 && <div className="table-wrap"><table><thead><tr><th>Quando</th><th>Compromisso</th><th>Status</th><th /></tr></thead><tbody>
          {events.map((item) => <tr key={item.id}><td>{formatDate(item.starts_at)}<br /><span className="muted small">{new Date(item.starts_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></td><td>{item.title}{item.notes && <div className="muted small">{item.notes}</div>}</td><td><span className={item.status === 'scheduled' ? 'badge badge-ok' : 'badge'}>{item.status === 'scheduled' ? 'Agendado' : item.status}</span></td><td>{item.status === 'scheduled' && <button className="btn" onClick={() => void cancel(item.id)}>Cancelar</button>}</td></tr>)}
        </tbody></table></div>}
      </section>
    </div>
  </Shell>;
}
