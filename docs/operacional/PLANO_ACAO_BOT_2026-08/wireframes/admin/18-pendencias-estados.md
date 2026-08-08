# Admin — Pendências e estados globais

> Telas 3.19 e 3.20.1–3.20.4. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.19 Central de pendências

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Central de pendências                              247 itens exigem atenção       │
│ [Todas] [Operação] [Financeiro] [Alunos] [IA e segurança] [Sistema]               │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ CRÍTICAS       │ ALTAS          │ MÉDIAS         │ BAIXAS         │ ATRASADAS      │
│ 11             │ 42             │ 128            │ 66             │ 28             │
├────────────────────────────────────────────────────────────────────────────────────┤
│ [Prioridade ▾] [Responsável ▾] [Status ▾] [Prazo ▾] [Área ▾]                    │
├───────────┬──────────────────────────────────────────┬──────────────┬────────┬───────┤
│ PRIORIDADE│ PENDÊNCIA                                │ RESPONSÁVEL  │ PRAZO  │ AÇÃO  │
├───────────┼──────────────────────────────────────────┼──────────────┼────────┼───────┤
│ 🔴 Crítica│ 8 chargebacks aguardando resposta       │ Financeiro   │ Hoje   │ Abrir │
│ 🔴 Crítica│ Coach IA com latência acima do limite   │ Plataforma   │ Agora  │ Abrir │
│ 🔴 Crítica│ 3 afiliados com atividade suspeita      │ Risco        │ Hoje   │ Abrir │
│ 🟠 Alta   │ 82 pagamentos falharam                  │ Financeiro   │ Hoje   │ Abrir │
│ 🟠 Alta   │ 12 saques aguardando aprovação          │ Financeiro   │ Hoje   │ Abrir │
│ 🟠 Alta   │ 6 relatos de dor sem revisão            │ Treinos      │ 2h     │ Abrir │
│ 🟡 Média  │ 18 dietas aguardando revisão            │ Nutrição     │ 4h     │ Abrir │
│ 🟡 Média  │ 47 trials vencem nas próximas 24h       │ Growth       │ Hoje   │ Abrir │
└───────────┴──────────────────────────────────────────┴──────────────┴────────┴───────┘
```

## 3.20 Estados globais da interface

## 3.20.1 Estado vazio

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Cupons › Campanhas                                                                  │
├────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                    │
│                                    ◇                                               │
│                         Nenhuma campanha criada                                    │
│                                                                                    │
│              Crie uma campanha para acompanhar cupons, público,                    │
│                         resgates e receita gerada.                                  │
│                                                                                    │
│                              [+ Criar campanha]                                    │
│                                                                                    │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.20.2 Erro recuperável

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Relatórios › Receita e MRR                                                          │
├────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                    │
│                                    ⚠                                               │
│                    Não foi possível carregar o relatório                           │
│                                                                                    │
│            O serviço financeiro demorou mais que o esperado.                       │
│              Seus filtros foram mantidos para uma nova tentativa.                  │
│                                                                                    │
│                   [Tentar novamente] [Ver status dos serviços]                     │
│                                                                                    │
│                         Código: REPORT-TIMEOUT-042                                  │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.20.3 Sem permissão

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Financeiro › Saques                                                                 │
├────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                    │
│                                    🔒                                              │
│                    Você não pode aprovar este saque                                │
│                                                                                    │
│       A aprovação de saques acima de R$ 2.000 exige a função Financeiro Admin.     │
│                                                                                    │
│                     [Voltar] [Solicitar aprovação ao responsável]                  │
│                                                                                    │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.20.4 Confirmação de ação crítica

```text
┌──────────────────────────────────────────────────────────────┐
│ Desativar Coach IA em produção?                         ×   │
├──────────────────────────────────────────────────────────────┤
│ Esta ação interromperá novas respostas automáticas nos       │
│ canais Telegram e WhatsApp.                                  │
│                                                              │
│ Os alunos receberão uma mensagem de indisponibilidade e as   │
│ conversas serão mantidas na fila.                            │
│                                                              │
│ Motivo obrigatório                                           │
│ [Incidente com o provedor principal_____________________]   │
│                                                              │
│ Digite DESATIVAR para confirmar                              │
│ [______________________________________________________]    │
│                                                              │
│ [Cancelar]                               [Desativar serviço] │
└──────────────────────────────────────────────────────────────┘
```

> Com isso, o conjunto cobre os principais fluxos do Mini App da Cadia, a área de referral/afiliados e a operação completa do Admin Web, incluindo observabilidade, produto, financeiro, growth, IA, segurança e privacidade.
