'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '@/components/Shell';
import { apiV1 } from '@/lib/api';
import type { CoachInboxResponse } from '@fitapp/contracts';

export default function InboxPage() {
  const [data, setData] = useState<CoachInboxResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { apiV1.getCoachInbox({ limit: 50 }).then(setData).catch((err: Error) => setError(err.message)); }, []);
  return <Shell><div className="page-header"><div><h1>Inbox</h1><p className="subtitle">Conversas resumidas para responder sem perder o contexto.</p></div></div>{error ? <div className="alert alert-error">{error}</div> : null}{!data && !error ? <div className="empty">Carregando conversas…</div> : null}{data?.conversations.length === 0 ? <div className="card"><div className="empty">Nenhuma conversa recente.</div></div> : null}{data?.conversations.map((conversation) => <div className="card" key={conversation.conversation_id} style={{ marginBottom: 12 }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}><div><h2>{conversation.student.full_name ?? 'Sem nome'} {conversation.unread_count > 0 ? <span className="badge badge-danger">{conversation.unread_count} não lidas</span> : null}</h2><p className="small muted">{conversation.channel === 'whatsapp' ? 'WhatsApp' : 'Telegram'} · {conversation.last_message?.body ?? 'Mídia sem texto'}</p></div><Link className="btn btn-primary" href={`/alunos/${conversation.student.id}`}>Ver perfil</Link></div></div>)}</Shell>;
}
