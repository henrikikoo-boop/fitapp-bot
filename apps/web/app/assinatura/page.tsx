export const metadata = { title: 'Assinatura' };

/** Destino de volta do portal de cobrança da Stripe. */
export default function SubscriptionReturnPage() {
  return (
    <div className="auth-page">
      <div className="card auth-card" style={{ textAlign: 'center' }}>
        <h1 style={{ marginBottom: 8 }}>Tudo certo</h1>
        <p className="subtitle" style={{ marginBottom: 20 }}>
          Qualquer alteração feita no portal já foi registrada.
        </p>
        <div className="alert alert-info" style={{ textAlign: 'left', marginBottom: 0 }}>
          Volte ao chat e mande <code>/menu</code> para continuar. Mudanças de plano
          levam alguns segundos para refletir.
        </div>
      </div>
    </div>
  );
}
