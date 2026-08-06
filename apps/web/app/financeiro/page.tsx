'use client';

import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api, formatBRL, formatDate, type FinanceSummary } from '@/lib/api';
import { CommercialBillingPanel } from '@/components/CommercialBillingPanel';

interface Payment {
  id: string;
  student_name: string | null;
  amount_cents: number;
  fee_cents: number;
  currency: string;
  status: string;
  paid_at: string | null;
  invoice_url: string | null;
}

interface LedgerEntry { id: string; entry_type: string; amount_cents: number; created_at: string; stripe_object_id: string | null }

const STATUS: Record<string, { label: string; className: string }> = {
  paid: { label: 'Pago', className: 'badge badge-ok' },
  open: { label: 'Em aberto', className: 'badge badge-warn' },
  failed: { label: 'Falhou', className: 'badge badge-danger' },
  void: { label: 'Cancelado', className: 'badge' },
  refunded: { label: 'Reembolsado', className: 'badge' },
};

export default function FinancePage() {
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<FinanceSummary>('/finance/summary'),
      api<{ payments: Payment[] }>('/finance/payments'),
      api<{ entries: LedgerEntry[] }>('/finance/ledger').catch(() => ({ entries: [] })),
    ])
      .then(([s, p, l]) => {
        setSummary(s);
        setPayments(p.payments);
        setLedger(l.entries);
      })
      .catch((err) => setError(err.message));
  }, []);

  return (
    <Shell>
      <div className="page-header">
        <div>
          <h1>Financeiro</h1>
          <p className="subtitle">Assinaturas e recebimentos via Stripe.</p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <CommercialBillingPanel />

      {summary && (
        <div className="grid grid-stats" style={{ marginBottom: 22 }}>
          <Stat
            label="Recebido no mês"
            value={formatBRL(summary.netThisMonthCents)}
            hint="líquido, já descontadas as taxas"
          />
          <Stat label="Recebido no total" value={formatBRL(summary.netAllTimeCents)} />
          <Stat
            label="Assinaturas ativas"
            value={String(summary.activeSubscriptions)}
            hint={`${summary.activeStudents} alunos ativos`}
          />
          <Stat
            label="Cobranças falhadas"
            value={String(summary.failedInvoices)}
            hint={summary.failedInvoices > 0 ? 'exigem atenção' : 'nenhuma pendência'}
          />
        </div>
      )}

      {summary && summary.activeStudents >= summary.seatLimit && (
        <div className="alert alert-warn">
          Você atingiu o limite de {summary.seatLimit} alunos ativos do seu plano.
          Novos vínculos serão recusados até liberar uma vaga ou aumentar o limite.
        </div>
      )}

      <div className="card">
        <h2>Histórico de cobranças</h2>

        {!payments && !error && <div className="empty">Carregando…</div>}

        {payments?.length === 0 && (
          <div className="empty">
            Nenhuma cobrança registrada ainda. Assim que um aluno assinar, aparece aqui.
          </div>
        )}

        {payments && payments.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Aluno</th>
                  <th>Situação</th>
                  <th className="num">Bruto</th>
                  <th className="num">Taxa</th>
                  <th className="num">Líquido</th>
                  <th>Recibo</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => {
                  const status = STATUS[p.status] ?? { label: p.status, className: 'badge' };
                  return (
                    <tr key={p.id}>
                      <td>{formatDate(p.paid_at)}</td>
                      <td>{p.student_name ?? '—'}</td>
                      <td>
                        <span className={status.className}>{status.label}</span>
                      </td>
                      <td className="num">{formatBRL(p.amount_cents)}</td>
                      <td className="num muted">{formatBRL(p.fee_cents)}</td>
                      <td className="num" style={{ fontWeight: 550 }}>
                        {formatBRL(p.amount_cents - p.fee_cents)}
                      </td>
                      <td>
                        {p.invoice_url ? (
                          <a
                            href={p.invoice_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ textDecoration: 'underline' }}
                          >
                            abrir
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: 22 }}>
        <h2>Ledger comercial</h2>
        <p className="subtitle" style={{ marginBottom: 14 }}>Registro imutável de vendas, comissão, reembolsos e chargebacks.</p>
        {!ledger && !error && <div className="empty">Carregando…</div>}
        {ledger?.length === 0 && <div className="empty">Nenhum lançamento comercial ainda.</div>}
        {ledger && ledger.length > 0 && <div className="table-wrap"><table><thead><tr><th>Data</th><th>Tipo</th><th className="num">Valor</th><th>Referência</th></tr></thead><tbody>
          {ledger.map((entry) => <tr key={entry.id}><td>{formatDate(entry.created_at)}</td><td>{entry.entry_type}</td><td className="num">{formatBRL(entry.amount_cents)}</td><td className="mono">{entry.stripe_object_id ?? '—'}</td></tr>)}
        </tbody></table></div>}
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
