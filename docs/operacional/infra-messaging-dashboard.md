# Dashboard de escala dos bots

Este dashboard acompanha o receiver HTTP e os workers BullMQ introduzidos pelo
plano [`update_infra.md`](../../update_infra.md). O endpoint `/metrics` expõe
formato Prometheus; cada processo mantém seu próprio registro, portanto o
scrape deve incluir `server` e `worker` como labels do target.

## Painéis Grafana

| Painel | Consulta PromQL | Alvo inicial |
|---|---|---|
| Mensagens por minuto | `sum by (channel) (rate(webhook_received_total[1m])) * 60` | volume por Telegram/WhatsApp |
| Latência HTTP p95 | `histogram_quantile(0.95, sum by (le, channel) (rate(http_request_duration_ms_bucket[5m])))` | `< 100 ms` nos webhooks |
| Latência ponta a ponta p95 | `histogram_quantile(0.95, sum by (le, channel) (rate(webhook_e2e_latency_ms_bucket[5m])))` | acompanhar fila, não bloquear receiver |
| Erros por tipo | `sum by (channel, error_type) (rate(inbound_messages_failed_total[5m]))` | alertar qualquer crescimento sustentado |
| Profundidade de fila | `sum by (queue) (queue_depth)` | deve drenar após o pico |
| Memória RSS | `process_resident_memory_bytes{process="server"}` | alerta em 80% do limite do container |

O registro leve do projeto exporta `*_count`/`*_sum` de histogramas. Se o
exporter Prometheus já usado no ambiente não suportar buckets, use
`rate(webhook_e2e_latency_ms_sum[5m]) / rate(webhook_e2e_latency_ms_count[5m])`
como média operacional até o registro de buckets ser instalado.

## Alertas

- `webhook_http_slow`: p95 acima de 100 ms por 5 minutos.
- `inbound_queue_not_draining`: `queue_depth` crescente por 10 minutos.
- `inbound_provider_errors`: erro `provider`, `timeout` ou `rate_limit` acima de
  1% das mensagens por 5 minutos.
- `server_memory_high`: RSS acima de 80% do limite por 10 minutos.

## Baseline

Execute o gerador contra staging, nunca contra produção:

```bash
node scripts/load-webhooks.mjs https://staging.example/webhooks/telegram SECRET 500 60
node scripts/load-webhooks.mjs https://staging.example/webhooks/telegram SECRET 1000 60
node scripts/load-webhooks.mjs https://staging.example/webhooks/telegram SECRET 3000 60
```

Registre os JSONs produzidos junto com CPU, RSS, p50/p95/p99 do dashboard e a
profundidade máxima da fila. O critério do Sprint 1 é que a resposta HTTP se
mantenha abaixo de 100 ms enquanto o worker drena o backlog sem falhas.
