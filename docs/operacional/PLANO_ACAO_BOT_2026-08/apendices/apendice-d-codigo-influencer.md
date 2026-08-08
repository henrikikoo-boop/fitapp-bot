# Apêndice D — Decisão: o que o código de um influencer faz
> Contrato de benefícios do código de afiliado — base da [Fase B](../fases/fase-b-codigo.md).


| Tipo | Uso |
|---|---|
| `discount_percent` / `discount_fixed_cents` | **só promoções da própria plataforma** (datas comemorativas) — nunca em código de influencer |
| `trial_days` | benefício do aluno: 7 → 21 dias no código do influencer |
| `bonus_months` | campanhas da plataforma (ex.: `ANO12X2` → 14 meses pelo preço de 12) |
| `gift_months` | "GIFT" da plataforma: 6 meses no plano mais caro (`apply_to_plan_key`), contabilizado como custo de conquista |
| `gift_months` + `tester_id` | código **único por tester** (6 meses) — segmentação "quem é quem" e conversão de testers em pagantes |
| comissão recorrente (influencer) | 15% da 1ª fatura paga + 10%/mês enquanto ativa; +1 mês de crédito por indicação com 1ª fatura paga; plano Top com 6+ ativos |

Comissão incide só sobre faturas **pagas** (`invoice paid`); trial, refund e
chargeback não comissam nem geram crédito. Saldo calculado mensalmente
(job mensal) e visível no relatório financeiro junto de `recordInvoice`.