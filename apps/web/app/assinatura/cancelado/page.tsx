export const metadata = { title: 'Assinatura não concluída' };

/**
 * Retorno de checkout abandonado. Tom deliberadamente neutro: desistir do
 * pagamento não é erro, e a pessoa continua com a conta que já tinha.
 */
export default function CheckoutCanceledPage() {
  return (
    <div className="auth-page">
      <div className="card auth-card" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 46, lineHeight: 1, marginBottom: 12 }}>👋</div>
        <h1 style={{ marginBottom: 8 }}>Assinatura não concluída</h1>
        <p className="subtitle" style={{ marginBottom: 20 }}>
          Nenhuma cobrança foi feita. Sua conta continua como estava.
        </p>

        <div className="alert alert-info" style={{ textAlign: 'left', marginBottom: 0 }}>
          <strong>Quer tentar de novo?</strong>
          <br />
          Volte ao chat e mande <code>/planos</code>. Se preferir seguir no plano
          gratuito, é só continuar usando normalmente — registro de peso, medidas
          e check-in não dependem de assinatura.
        </div>
      </div>
    </div>
  );
}
