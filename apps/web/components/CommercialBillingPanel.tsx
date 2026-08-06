'use client';

import { useEffect, useState } from 'react';
import { api, formatBRL } from '@/lib/api';

interface CatalogPlan { code: string; name: string; price_cents: number; trial_eligible: boolean; trial_days: number; available: boolean }
interface ConnectAccount { details_submitted: boolean; charges_enabled: boolean; payouts_enabled: boolean }

export function CommercialBillingPanel() {
  const [plans, setPlans] = useState<CatalogPlan[]>([]);
  const [account, setAccount] = useState<ConnectAccount | null>(null);
  const [coupon, setCoupon] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      api<{ plans: CatalogPlan[] }>('/billing/catalog'),
      api<{ account: ConnectAccount | null }>('/billing/connect'),
    ]).then(([catalog, connected]) => { setPlans(catalog.plans); setAccount(connected.account); }).catch((err) => setMessage(err.message));
  }, []);

  async function onboard() {
    setBusy(true); setMessage(null);
    try {
      const base = window.location.origin;
      const result = await api<{ url: string }>('/billing/connect/onboarding', { method: 'POST', body: JSON.stringify({ refreshUrl: `${base}/financeiro`, returnUrl: `${base}/financeiro` }) });
      window.location.assign(result.url);
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Não foi possível abrir o cadastro.'); setBusy(false); }
  }

  async function startTrial() {
    setBusy(true); setMessage(null);
    try { await api('/billing/trial', { method: 'POST', body: JSON.stringify({ planCode: 'professional_top' }) }); setMessage('Trial de 7 dias ativado.'); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Não foi possível ativar o trial.'); }
    finally { setBusy(false); }
  }

  async function checkout(code: string) {
    setBusy(true); setMessage(null);
    try {
      const base = window.location.origin;
      const result = await api<{ url: string }>('/billing/checkout', { method: 'POST', body: JSON.stringify({ planCode: code, couponCode: coupon.trim() || undefined, successUrl: `${base}/assinatura/sucesso`, cancelUrl: `${base}/financeiro` }) });
      window.location.assign(result.url);
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Não foi possível abrir o checkout.'); setBusy(false); }
  }

  return <section className="card" style={{ marginBottom: 22 }} aria-labelledby="commercial-billing-heading">
    <div className="page-header" style={{ marginBottom: 12 }}><div><h2 id="commercial-billing-heading">Plano profissional</h2><p className="subtitle">Receba dos seus alunos com checkout e repasse Stripe Connect.</p></div></div>
    {message && <div className="alert alert-info" role="status">{message}</div>}
    {!account?.charges_enabled || !account.payouts_enabled ? <div className="alert alert-warn"><strong>Cadastro de recebimento pendente.</strong> Conclua a verificação Stripe para habilitar vendas. <button className="btn btn-primary" onClick={() => void onboard()} disabled={busy} style={{ marginLeft: 10 }}>{busy ? 'Abrindo…' : 'Configurar recebimento'}</button></div> : <div className="alert alert-info">Recebimentos habilitados. O repasse e a comissão são registrados no ledger.</div>}
    <div className="field" style={{ maxWidth: 360 }}><label htmlFor="coupon">Cupom (opcional)</label><input id="coupon" value={coupon} onChange={(event) => setCoupon(event.target.value.toUpperCase())} placeholder="EX.: BEMVINDO10" maxLength={80} /></div>
    <div className="grid grid-2">
      {plans.map((plan) => <div className="card" key={plan.code}><h3 style={{ marginTop: 0 }}>{plan.name}</h3><div className="stat-value">{plan.price_cents === 0 ? 'Grátis' : formatBRL(plan.price_cents)}<span className="small muted"> / mês</span></div>{plan.trial_eligible && <p className="small muted">Trial de {plan.trial_days} dias sem cobrança automática.</p>}<button className="btn btn-primary" disabled={busy || !account?.charges_enabled || !account.payouts_enabled || !plan.available} onClick={() => void checkout(plan.code)}>{plan.available ? 'Assinar plano' : 'Em configuração'}</button>{plan.trial_eligible && <button className="btn" disabled={busy} onClick={() => void startTrial()} style={{ marginLeft: 8 }}>Iniciar trial</button>}</div>)}
    </div>
  </section>;
}
