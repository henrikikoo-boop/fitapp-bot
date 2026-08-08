# Admin — Monitoramento dos serviços

> Tela 3.3. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.3 Monitoramento dos serviços

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Monitoramento                  [Produção ▾] [Última hora ▾]   Atualização automática│
│ [Serviços] [Endpoints] [Filas] [Dependências] [Incidentes]                        │
├────────────────────────────────────────────────────────────────────────────────────┤
│ SERVIÇO              STATUS        DISPONIBILIDADE   P50    P95      ERROS    AÇÕES │
├────────────────────────────────────────────────────────────────────────────────────┤
│ API Gateway          ● Saudável         99,99%       82ms   284ms    0,14%     ›   │
│ Telegram Worker      ● Saudável         99,96%      140ms   410ms    0,22%     ›   │
│ WhatsApp Worker      ● Saudável         99,91%      188ms   522ms    0,31%     ›   │
│ Coach Orchestrator   🟠 Degradado        98,72%       2,1s    8,4s    2,84%     ›   │
│ Nutrition Engine     ● Saudável         99,94%      310ms   840ms    0,42%     ›   │
│ Training Engine      ● Saudável         99,98%      198ms   612ms    0,18%     ›   │
│ Vision Worker        ● Saudável         99,82%       3,4s    9,2s    1,12%     ›   │
│ Notifications        ● Saudável         99,89%      122ms   388ms    0,29%     ›   │
│ Billing/Stripe       ● Saudável         99,99%      240ms   704ms    0,08%     ›   │
├────────────────────────────────────────────────────────────────────────────────────┤
│ LATÊNCIA DO COACH IA                         │ ERROS POR MINUTO                     │
│ 10s ┤                      ●                 │ 40 ┤          ●                      │
│  8s ┤                 ●────╯                 │ 30 ┤       ●──╯╲                     │
│  6s ┤          ●──────╯                      │ 20 ┤ ●─────╯    ╲──●                 │
│  4s ┤ ●────────╯                             │ 10 ┤                                 │
│     └────────────────────────                │    └────────────────────────         │
├──────────────────────────────────────────────┴─────────────────────────────────────┤
│ 🟠 Incidente aberto · INC-2026-084                                             │
│ Aumento de latência no provedor de IA · iniciado às 14:32 · responsável: Rafael   │
│ [Abrir incidente] [Ver logs] [Ativar fallback]                                    │
└────────────────────────────────────────────────────────────────────────────────────┘
```
