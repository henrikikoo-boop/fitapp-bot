'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Shell } from '@/components/Shell';
import { api, formatDate, type Student } from '@/lib/api';

const PROFILE_LABEL: Record<Student['profile'], string> = {
  basic: 'Básico',
  ai: 'Com IA',
  coached: 'Com professor',
};

const STATUS_LABEL: Record<Student['status'], { label: string; className: string }> = {
  active: { label: 'Ativo', className: 'badge badge-ok' },
  pending_anamnesis: { label: 'Anamnese pendente', className: 'badge badge-warn' },
  paused: { label: 'Pausado', className: 'badge' },
  churned: { label: 'Inativo', className: 'badge badge-danger' },
};

interface Invite {
  code: string;
  kind: 'coach_link' | 'student_invite';
  expires_at: string;
}

export default function StudentsPage() {
  const [students, setStudents] = useState<Student[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [invite, setInvite] = useState<Invite | null>(null);
  const [inviteBusy, setInviteBusy] = useState<string | null>(null);

  useEffect(() => {
    api<{ students: Student[] }>('/students')
      .then((r) => setStudents(r.students))
      .catch((err) => setError(err.message));
  }, []);

  async function generateInvite(kind: Invite['kind']) {
    setInviteBusy(kind);
    setError(null);
    try {
      const r = await api<{ invite: Invite }>('/invites', {
        method: 'POST',
        body: JSON.stringify({ kind }),
      });
      setInvite(r.invite);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setInviteBusy(null);
    }
  }

  const filtered = useMemo(() => {
    if (!students) return [];
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => (s.full_name ?? '').toLowerCase().includes(q));
  }, [students, query]);

  return (
    <Shell>
      <div className="page-header">
        <div>
          <h1>Alunos</h1>
          <p className="subtitle">
            {students ? `${students.length} no total` : 'Carregando…'}
          </p>
        </div>
        <div style={{ maxWidth: 260, width: '100%' }}>
          <input
            placeholder="Buscar por nome…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar aluno"
          />
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h2 style={{ margin: 0 }}>Convites</h2>
            <p className="small muted" style={{ margin: '3px 0 0' }}>
              Gere um código e envie para a pessoa. Vale 7 dias e só pode ser usado uma vez.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="btn btn-primary"
              onClick={() => generateInvite('student_invite')}
              disabled={inviteBusy !== null}
            >
              {inviteBusy === 'student_invite' ? 'Gerando…' : 'Convidar aluno'}
            </button>
            <button
              className="btn"
              onClick={() => generateInvite('coach_link')}
              disabled={inviteBusy !== null}
            >
              {inviteBusy === 'coach_link' ? 'Gerando…' : 'Conectar meu chat'}
            </button>
          </div>
        </div>

        {invite && (
          <div className="alert alert-info" style={{ marginTop: 14, marginBottom: 0 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>
              {invite.kind === 'student_invite'
                ? 'Código para o aluno'
                : 'Código para conectar seu chat'}
            </div>
            <div
              className="mono"
              style={{ fontSize: 26, letterSpacing: '0.12em', fontWeight: 650, margin: '6px 0' }}
            >
              {invite.code}
            </div>
            <div className="small">
              Peça para {invite.kind === 'student_invite' ? 'o aluno' : 'você mesmo'} mandar no bot:{' '}
              <code>
                {invite.kind === 'student_invite' ? '/convite' : '/vincular'} {invite.code}
              </code>
              <br />
              Expira em {formatDate(invite.expires_at)}.
            </div>
          </div>
        )}
      </div>

      <div className="card">
        {!students && !error && <div className="empty">Carregando…</div>}

        {students && filtered.length === 0 && (
          <div className="empty">
            {query
              ? 'Nenhum aluno com esse nome.'
              : 'Você ainda não tem alunos vinculados.'}
          </div>
        )}

        {filtered.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Perfil</th>
                  <th>Situação</th>
                  <th>Último check-in</th>
                  <th>Desde</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const status = STATUS_LABEL[s.status];
                  return (
                    <tr key={s.id}>
                      <td>
                        <Link href={`/alunos/${s.id}`} style={{ fontWeight: 550 }}>
                          {s.full_name ?? 'Sem nome'}
                        </Link>
                      </td>
                      <td className="muted">{PROFILE_LABEL[s.profile]}</td>
                      <td>
                        <span className={status.className}>{status.label}</span>
                      </td>
                      <td className="muted">{formatDate(s.last_checkin_at ?? null)}</td>
                      <td className="muted">{formatDate(s.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Shell>
  );
}
