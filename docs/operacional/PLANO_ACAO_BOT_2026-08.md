# Plano de Ação — Validação do Bot (Telegram) · 2026-08

Plano consolidado a partir da validação do bot (features documentadas ×
implementadas, gaps de velocidade) e das decisões de produto de 07/08/2026.

**Decisões estratégicas fechadas:**

1. **Fim do modelo "aluno × professor"**: o `/convite` (sistema de convites
   atual) morre. Nada de novo será construído em cima do vínculo
   aluno↔coach; o vínculo existente fica **só para leitura/reporting**
   (sem migração destrutiva).
2. **Novo `/codigo`**: canais de oferta — gift/testers da própria
   plataforma (6 meses, plano mais caro), trial estendido para alunos
   indicados (sem desconto) e afiliado recorrente para micro-influencers.
   Mesmo padrão de UX do convite (digitar um código e resgatar um
   benefício), mas com a semântica toda de billing/referral — **é uma nova
   feature**, não um reaproveitamento de `repos/invites.ts` (que será
   apagado).
3. Streaming do Coach IA, feedbacks pós-envio e alerta de anamnese:
   aprovados segundo a prioridade definida pelo dono do produto.
4. Inline queries do Telegram: aprovado como fase opcional (baixo risco,
   alto potencial de descoberta).
5. PDFs de treino/dieta: aprovado com travas de retenção (ver Apêndice B).
6. Velocidade de resposta: seguir o checklist do Apêndice A.
7. **Lista de compras (`/compras`)**: uma das features mais pedidas —
   agregar a dieta ativa em lista por setor do mercado (1/3/7 dias),
   **sem custo de IA** (agregação determinística dos itens do plano).
   Ver Fase 10.
8. **Plataforma web = Admin, só isso**: `apps/web` passa a ser
   exclusivamente o painel Admin (criar/suspender criadores, comissões,
   payouts, gift/testers). **Não existe mais interface de coach no
   produto** — se `apps/web` hoje tem rotas de agenda/alunos/atendimento
   por coach, é resíduo do modelo antigo (auditoria entra na Fase A). O
   **portal do indicador** deixa de ser página web separada e passa a
   viver **dentro da Mini App** (Telegram). Ver Fase 11 (Admin) e Fase 12
   (Indicador).
9. **Mini App Telegram ("Plano & Registro" + Indicador)**: os fluxos
   pesados em número de mensagens — treino por série, medidas + Pollock,
   anamnese e a visão do plano do dia — ganham tela dentro do Telegram
   (Telegram-only; o WhatsApp continua 100% em mensagens). O portal do
   indicador (decisão 8) também é tela da Mini App. A partir de agora,
   **app dedicado**, não rota dentro do `apps/web` do Admin — deploy e
   tokens de design isolados desde o início (paletas diferentes por
   design: Admin é ferramenta interna, Mini App é a superfície premium de
   marca Cadia). O PDF (Fase C) fica rebaixado para opcional, após a 12.5.
   Ver Fase 12.
   Obs.: o app mobile nativo (Ascenda, `apps/mobile-student`) está fora do
   horizonte deste plano — previsto para 2027 Q4, não é considerado nas
   decisões de arquitetura/reuso abaixo.

---

## Como este documento está organizado

Este arquivo é o **índice geral** do plano. O conteúdo original foi
segmentado (07/08/2026) em arquivos menores — um por fase e um por grupo de
telas (wireframes) — para facilitar a construção depois:

```
docs/operacional/
├── PLANO_ACAO_BOT_2026-08.md                     ← este arquivo (índice geral)
└── PLANO_ACAO_BOT_2026-08/
    ├── fases/                                   ← 12 fases, uma por arquivo
    ├── apendices/                               ← apêndices A–D
    ├── design-system-mini-app.md                ← Apêndice E (Design System da Mini App)
    └── wireframes/
        ├── README.md                            ← índice tela a tela
        ├── mini-app/                            ← telas 1.x (Mini App Telegram)
        ├── indicador.md                          ← telas 2.x (programa de afiliados)
        └── admin/                               ← telas 3.x (Admin web Cadia)
```

## Fases — índice

| Fase | Arquivo | Esforço | Depende de |
|---|---|---|---|
| A — Limpeza do modelo aluno×professor | [PLANO_ACAO_BOT_2026-08/fases/fase-a-limpeza.md](PLANO_ACAO_BOT_2026-08/fases/fase-a-limpeza.md) | S–M (1 dia) | — |
| B — `/codigo` + influenciadores | [PLANO_ACAO_BOT_2026-08/fases/fase-b-codigo.md](PLANO_ACAO_BOT_2026-08/fases/fase-b-codigo.md) | G (6–8 dias) | A · Fase 9 · 2.8 |
| C — PDF (opcional, pós-12.5) | [PLANO_ACAO_BOT_2026-08/fases/fase-c-pdf.md](PLANO_ACAO_BOT_2026-08/fases/fase-c-pdf.md) | M (2–3 dias) | 12.5 |
| 4 — Streaming do Coach | [PLANO_ACAO_BOT_2026-08/fases/fase-04-streaming.md](PLANO_ACAO_BOT_2026-08/fases/fase-04-streaming.md) | M (3 dias) | 8 |
| 5 — Feedback pós-envio | [PLANO_ACAO_BOT_2026-08/fases/fase-05-feedback.md](PLANO_ACAO_BOT_2026-08/fases/fase-05-feedback.md) | S (1–1,5 dia) | 4 |
| 6 — Anamnese "Agora não" | [PLANO_ACAO_BOT_2026-08/fases/fase-06-anamnese.md](PLANO_ACAO_BOT_2026-08/fases/fase-06-anamnese.md) | S (1 dia) | — |
| 7 — Inline queries (Telegram) | [PLANO_ACAO_BOT_2026-08/fases/fase-07-inline.md](PLANO_ACAO_BOT_2026-08/fases/fase-07-inline.md) | S–M (1–2 dias) | — |
| 8 — Velocidade (Apêndice A) | [PLANO_ACAO_BOT_2026-08/fases/fase-08-velocidade.md](PLANO_ACAO_BOT_2026-08/fases/fase-08-velocidade.md) | S–M | — |
| 9 — Catálogo único `/planos` | [PLANO_ACAO_BOT_2026-08/fases/fase-09-catalogo.md](PLANO_ACAO_BOT_2026-08/fases/fase-09-catalogo.md) | M | 2.8 |
| 10 — Lista de compras | [PLANO_ACAO_BOT_2026-08/fases/fase-10-compras.md](PLANO_ACAO_BOT_2026-08/fases/fase-10-compras.md) | S–M (2–3 dias) | 8.1 · dieta ativa |
| 11 — Admin web (afiliados) | [PLANO_ACAO_BOT_2026-08/fases/fase-11-admin-web.md](PLANO_ACAO_BOT_2026-08/fases/fase-11-admin-web.md) | M (3–4 dias) | B |
| 12 — Mini App Telegram | [PLANO_ACAO_BOT_2026-08/fases/fase-12-mini-app.md](PLANO_ACAO_BOT_2026-08/fases/fase-12-mini-app.md) | G (≈12–14 dias) | 8.1 · (12.9 → B) |

## Apêndices

| Apêndice | Conteúdo | Arquivo |
|---|---|---|
| A — Velocidade (detalhe técnico, 7 pontos) | base das Fases 4 e 8 | [apendice-a-velocidade.md](PLANO_ACAO_BOT_2026-08/apendices/apendice-a-velocidade.md) |
| B — PDF: riscos da canibalização | tabela de riscos/mitigações (Fase C) | [apendice-b-pdf.md](PLANO_ACAO_BOT_2026-08/apendices/apendice-b-pdf.md) |
| C — Inline: resumo para o dono do produto | decisão 4 · Fase 7 | [apendice-c-inline.md](PLANO_ACAO_BOT_2026-08/apendices/apendice-c-inline.md) |
| D — O que o código de influencer faz | contrato por tipo de benefício (Fase B, B4) | [apendice-d-codigo-influencer.md](PLANO_ACAO_BOT_2026-08/apendices/apendice-d-codigo-influencer.md) |
| E — Design System da Mini App | cor, tipografia, componentes, navegação, gráficos, movimento, acessibilidade, privacidade | [design-system-mini-app.md](PLANO_ACAO_BOT_2026-08/design-system-mini-app.md) |

## Wireframes por UI

Índice tela a tela: [wireframes/README.md](PLANO_ACAO_BOT_2026-08/wireframes/README.md).

### Mini App Telegram (Fase 12) — `wireframes/mini-app/`

| Telas originais | Wireframe |
|---|---|
| 1.1 Hoje | [01-hoje.md](PLANO_ACAO_BOT_2026-08/wireframes/mini-app/01-hoje.md) |
| 1.2–1.4 Plano do dia (refeição · foto) | [02-plano.md](PLANO_ACAO_BOT_2026-08/wireframes/mini-app/02-plano.md) |
| 1.5–1.7 Treino (por série) | [03-treino.md](PLANO_ACAO_BOT_2026-08/wireframes/mini-app/03-treino.md) |
| 1.8–1.9 Progresso + medidas | [04-progresso.md](PLANO_ACAO_BOT_2026-08/wireframes/mini-app/04-progresso.md) |
| 1.10 Anamnese | [05-anamnese.md](PLANO_ACAO_BOT_2026-08/wireframes/mini-app/05-anamnese.md) |
| 1.11 Perfil | [06-perfil.md](PLANO_ACAO_BOT_2026-08/wireframes/mini-app/06-perfil.md) |

### Indicador / afiliados (Fase 12.9) — `wireframes/indicador.md`

Telas 2.1–2.5: dashboard, link/código, indicados e contas ativas, financeiro/
comissões, solicitar saque.

### Admin web (Fase 11) — `wireframes/admin/`

| Telas originais | Wireframe |
|---|---|
| 3.1 estrutura · 3.2 visão geral | [01-estrutura-e-visao.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/01-estrutura-e-visao.md) |
| 3.3 monitoramento | [02-monitoramento.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/02-monitoramento.md) |
| 3.4 filas e jobs · 3.4.1 detalhe | [03-filas-jobs.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/03-filas-jobs.md) |
| 3.5 alunos | [04-alunos.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/04-alunos.md) |
| 3.6 assinaturas | [05-assinaturas.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/05-assinaturas.md) |
| 3.7 financeiro | [06-financeiro.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/06-financeiro.md) |
| 3.8 cupons e gifts | [07-cupons-gifts.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/07-cupons-gifts.md) |
| 3.9 afiliados | [08-afiliados.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/08-afiliados.md) |
| 3.10 relatórios | [09-relatorios.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/09-relatorios.md) |
| 3.11 dietas | [10-dietas.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/10-dietas.md) |
| 3.12 treinos | [11-treinos.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/11-treinos.md) |
| 3.13 Coach IA | [12-coach-ia.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/12-coach-ia.md) |
| 3.14 notificações | [13-notificacoes.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/13-notificacoes.md) |
| 3.15 eventos e logs | [14-eventos-logs.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/14-eventos-logs.md) |
| 3.16 feature flags | [15-feature-flags.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/15-feature-flags.md) |
| 3.17 auditoria | [16-auditoria.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/16-auditoria.md) |
| 3.18 configurações | [17-configuracoes.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/17-configuracoes.md) |
| 3.19 pendências · 3.20 estados globais | [18-pendencias-estados.md](PLANO_ACAO_BOT_2026-08/wireframes/admin/18-pendencias-estados.md) |

---

## Ordem de execução sugerida

> Atualização 07/08/2026 (revisão de plano): a Mini App (12.1–12.5) não
> depende de B/C e é o maior ganho de ativação/retenção do pacote inteiro
> (30–80 mensagens por treino, 34 perguntas de anamnese uma a uma) — por
> isso sobe para logo depois da limpeza/velocidade, em vez de ficar por
> último só por que é a fase de número mais alto. Só o Indicador (12.9)
> continua preso à Fase B.

| Semana | Fases |
|---|---|
| 1 | A (limpeza + auditoria de `apps/web`) + 8.1–8.3 (velocidade rápida) + 6 (anamnese opt-out) |
| 2 | 8.4–8.6 (velocidade média) + 5 (feedback) |
| 3–4 | 12.1–12.5 (Mini App: shell + treino + medidas + anamnese + plano) |
| 5–6 | B (`/codigo` — inclui Fase 9 catálogo) |
| 7 | 4 (streaming) |
| 8 | 7 (inline) + 10 (lista de compras) — se aprovados para implementação |
| 9 | 11 (Admin web de afiliados) + 12.6–12.9 (Hoje, Progresso, Perfil, Indicador na Mini App) — Indicador só depois de B, dados prontos |
| — | C (PDF) — opcional; só se valer depois da 12.5 |

**Riscos e dependências:** A e 6 não dependem de nada e dão valor imediato;
a Mini App (12.1–12.5) também não depende de nada além da 8.1 (ajuda a
manter `lastMenuMessageId` consistente entre bot e Mini App); streaming (4)
depende do `editMessageText` (já no adapter) e da Fase 8 (leitura de estado
única, para o `lastMenuMessageId` não entrar em conflito com o
`editMessageText` da mesma conversa); Indicador (12.9) e Admin (11) só
avançam depois que a Fase B tiver o modelo de dados de comissão pronto.

---

## Critérios globais de aceite

- Cada mudança: typecheck (`npm run typecheck --workspace apps/server`) e
  testes (`npm test`) verdes; deploy com flag de feature quando aplicar.
- Nada de dados sensíveis em logs; nenhum `DELETE` de tabela sem migração de
  backup e double confirm.
- Toda mudança com métrica correspondente (exceto limpeza A).
- Bugfix do legado `billing` não altera o contrato do `billing_redeem_coupon`.

---

*Índice reestruturado em 07/08/2026 — conteúdo original preservado (verbatim)
nos arquivos de fase, apêndices e wireframes listados acima.*