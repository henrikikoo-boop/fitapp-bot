# Fase 11 — Admin web (afiliados)
> Wireframes do Admin web (telas 3.x): [../wireframes/admin/](../wireframes/admin/).


> Atualização 07/08/2026 (revisão de plano): `apps/web` passa a ser
> exclusivamente o Admin da plataforma — não existe mais interface de
> coach no produto (auditoria das rotas legadas na Fase A5). O antigo
> subitem "Portal do indicador" (versão anterior deste plano) saiu daqui e
> virou tela da Mini App — ver Fase 12.9 — autenticada via `initData` do
> Telegram como o resto da Mini App, em vez de login web separado.

### 11.1 Admin (`apps/web`, painel exclusivo de Admin)

| Área | Conteúdo |
|---|---|
| `/afiliados` | lista de criadores (código, status, ativos, comissão do mês), criar/aprovar perfil, suspender, habilitar o 1º mês grátis |
| Comissões | mês a mês por criador (`billing_commission_events`), assinaturas que geraram, cancelamentos |
| Payouts | fila de solicitações (mín. R$ 50), confirmar pagamento (Pix), histórico |
| Cupons da plataforma | criar/revogar gift e códigos de tester; ver resgates (`billing_promo_uses`); conversão de testers em pagantes |

### 11.2 Autenticação e segurança

- Login atual (Supabase, papel editor/admin) — único perfil de acesso a
  `apps/web`; sem papel de coach, sem rota de portal do indicador aqui.
- Todo cálculo de comissão é server-side (job mensal, nunca no cliente),
  consumido tanto pelo Admin quanto pela tela Indicador da Mini App
  (mesma fonte, duas superfícies de leitura).

**Esforço:** M (3–4 dias) — reduzido frente à versão anterior (G, 5–7
dias) agora que o portal do indicador saiu daqui (ver Fase 12.9).
**Dependência:** Fase B (dados de códigos, comissões e resgates
prontos). **Fora de escopo atual:** cadastro público de afiliado
(aprovação manual no admin), widgets externos de rastreio, multi-idioma.