import Link from 'next/link';

export const metadata = { title: 'Assinatura confirmada' };

/**
 * Página de retorno do checkout da Stripe.
 *
 * Pública de propósito: o aluno chega aqui vindo do navegador do celular,
 * sem sessão do painel. Não faz nenhuma liberação de acesso — quem libera é o
 * webhook, que é a única fonte confiável de "o pagamento aconteceu".
 */
export default function CheckoutSuccessPage() {
  return (
    <div className="auth-page">
      <div className="card auth-card" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 46, lineHeight: 1, marginBottom: 12 }}>✅</div>
        <h1 style={{ marginBottom: 8 }}>Assinatura confirmada!</h1>
        <p className="subtitle" style={{ marginBottom: 20 }}>
          Recebemos seu pagamento. Seu acesso é liberado em alguns segundos.
        </p>

        <div className="alert alert-info" style={{ textAlign: 'left' }}>
          <strong>Volte para o chat</strong>
          <br />
          Mande <code>/menu</code> no bot para continuar de onde parou. Se o novo
          plano ainda não tiver aparecido, aguarde um instante e tente de novo.
        </div>

        <p className="small muted" style={{ marginBottom: 0 }}>
          O recibo foi enviado para o seu e-mail pela Stripe. Para ver faturas ou
          cancelar, mande <code>/assinatura</code> no bot.
        </p>

        <p className="small muted" style={{ marginTop: 18, marginBottom: 0 }}>
          <Link href="/" style={{ textDecoration: 'underline' }}>
            Ir para o painel
          </Link>
        </p>
      </div>
    </div>
  );
}
