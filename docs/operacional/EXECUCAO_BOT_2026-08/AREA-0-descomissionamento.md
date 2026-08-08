# Área 0 — Descomissionamento e base de produção

> Cobre: [Fase A](../PLANO_ACAO_BOT_2026-08/fases/fase-a-limpeza.md) (A1–A5) +
> políticas de migração (decisões 1 e 7) + base de deploy/testes.
> Coordenação: [EXECUCAO_BOT_2026-08.md](../EXECUCAO_BOT_2026-08.md).

**Objetivo:** deixar a base 100% consistente com o modelo B2C (sem o modelo
aluno×professor), com bancos/documentação/código alinhados e uma política de
migração escrito — sem comportamento destrutivo.

> ⚠️ **Ponto crítico:** as migrações `0026_remove_professional_flow`,
> `0027_drop_orphan_coach_id_columns` e `0028_drop_redeem_student_invite`
> existem no repo mas **não foram aplicadas na base de produção** (o dump de
> 06/08 ainda tem `coaches`, `invite_codes` e `redeem_student_invite`). A
> decisão do plano (item 1) é **sem migração destrutiva** — então esta área
> define a política, não executa DROP.

## Etapas

### P0.1 — Snapshot e política de migração (dação guardiã do banco)

- Backup classificável: gravar dump atual (ex. `/home/deploy/fitapp-db-dump-*.sql`), fora do git, com nota de data.
- **Decidir e documentar** a política (com o dono do produto): as migrations 0026–0028 **não são aplicadas** em produção agora; manter `coaches`/`invite_codes` como dados "de leitura" (decisão 1).
- Registrar a política no `docs/refactor.md` (seção de migrações) e num check no `scripts/db-push.mjs` para **nunca** rodar 0026–0028 por engano (lista "pinned/skip" explícita).
- **Arquivos:** `scripts/db-push.mjs`, `docs/refactor.md`, nota em `docs/SETUP.md`.
- **Verificação:** `node scripts/db-push.mjs --dry-run` mostra a lista sem as 0026–0028; dump novo gerado de forma idempotente.
- **Aceite:** política documentada; provar que `db-push` não derruba o banco.

### P0.2 — Remoção do código morto (subagente `ag-limpeza-server`)

Remover o que só existia para o modelo professor/convite:

| Remover | Arquivos | Aceite |
|---|---|---|
| Comercial do coach | `apps/server/src/billing/commercial.ts` e todos os imports (não deixa resto) | `grep -rn "commercial" apps/server/src/billing` → 0 |
| Rotas de coach | `apps/server/src/api/routes.ts` (namespace `/api`), `apps/server/src/api/v1.ts`, `apps/server/src/api/routes/coach-mobile.ts` | Docker boot sem `/api`; `flows/router.ts` inalterado |
| Itens de convite em docs | `docs/comandos-aluno.md`, `docs/ESCOPO.md` (exceção: citação explícita deste plano) | `/convite` ausente dessas docs |
| Seed residual coach | `db/seed.sql` (produtos `coach_*`, sem `grants_profile`) | `db-push --seed` sem erro e sem linhas `coach_` |
| Contratos órfãos | `packages/contracts/src/index.ts` (schemas `invite*`, `entitlementSource 'pro_invite'`), `packages/sdk/src/index.ts` (`previewInvite`/`redeemInvite`), `packages/mobile-core/src/deep-links.ts` | `typecheck` + `index.test.ts` atualizados; grep `invite` → 0 fora de migrações/testes |

Roda junto: **P0.2b** — `ag-limpeza-sdk` (separado, sem conflito de arquivos).

- **Arquivos:** acima; **proibido tocar:** `messaging/`, `flows/`, `jobs/`, `billing/ai-gate.ts` e demais billing em produção.
- **Verificação:** `npm run typecheck && npm test --workspace apps/server`.
- **Aceite:** `grep -rn "invites\|commercial" apps/server/src` → nada fora de testes de schema/histórico.

### P0.3 — Auditoria de rotas web (A5, mapeamento — sem remover ainda)

- Passar página a página de `apps/web/app/*` (`agenda`, `alunos`, `inbox`, `revisao`, `relatorios`, `financeiro`, `assinatura*`):
  - `assinatura/*` → **mantém** (retorno de checkout/portal do aluno).
  - demais → marcar `Resíduo` e mandar para remoção na [Área 4](AREA-4-admin-web.md).
- Resultado vira doc `docs/operacional/EXECUCAO_BOT_2026-08/exegese-rotas-web.md` com: rota, dependências de API, destino (manter/remover/migrar).
- **Aceite:** orig doc; área 4 pode iniciar já com a lista.

### P0.4 — Base de testes e diagnóstico

- Subir ambiente de teste integrado opcional (documentado): `TEST_DATABASE_URL` de uma Postgres local (padrão dos testes de integração já existentes).
- Calibrar `npm test` para suítes que nascem nesta área (contratos e schema).
- `scripts/doctor.mjs` continua verde (Telegram/Stripe/OpenRouter válidos) — na etapa P0.2, o doctor não acusará novas topes.

### P0.5 — Runbook de deploy atualizado

- Atualizar `docs/SETUP.md`: contexto novo (sem coach), novos passos para
  `docker compose up -d --build` (server/worker/web/redis/caddy) e fluxo do
  novo `apps/mini-app` (adicionado depois, na Área 2).
- **Aceite:** passo a passo reproduzível por um dev novo sem staff.

---

## Subagentes (paralelismo da área)

| Subagente | Dono dos arquivos | Não pode tocar |
|---|---|---|
| `ag-limpeza-server` | conforme P0.2 (server) | `messaging/`, `flows/`, `jobs/`, `ai/` |
| `ag-limpeza-sdk` | contratos/sdk/mobile-core | `apps/server/src/**` |

**Sequência:** P0.1 decida-se primeiro (é portão de tudo). `ag-limpeza-server`
e `ag-limpeza-sdk` podem rodar em paralelo após P0.1.

## Aceite final da Área

- `npm run typecheck && npm test --workspace apps/server && npm run build` limpos.
- `grep -rn "invite" apps/server/src apps/web packages` → 0 (fora de `db/migrations/` e `db/drizzle`).
- Política de migrações escrita (pinned 0026–28) e `db-push --dry-run` idem.
- Docs de produto sem `/convite`; audit web emitida.