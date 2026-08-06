# Plano de Organização — Limpeza e consolidação do repositório

**Data:** 2026-08-06 · **Alvo:** sujeira em pastas, arquivos temporários/abandonados, documentação duplicada e desatualizada.

**Status:** itens marcados com ✔️ foram **executados em 2026-08-06**. Os restantes são pendências que dependem de decisão de produto ou exigem commit.

> Este plano é independente do `PLANO_ACAO.md` (agora em `docs/operacional/`). Ele trata **organização**, não funcionalidades.

---

## A. Remoção — lixo técnico na raiz do projeto

Tudo abaixo está **ignorado pelo git** (não está versionado), então remover não mexe no histórico: mas **primeiro confirme** que não está sendo usado por processo rodando (veja nota no fim).

| Arquivo(s) | Por que remover | Ação |
|---|---|---|
| `.addevo.tmp.mjs` | Temp de ferramenta de IA | ✔️ Deletado |
| `expo-qr.png`, `qrcode.png` | QR gerados na hora (regeneráveis) | ✔️ Deletados |
| `cloudflared.log`, `cloudflared.pid`, `cloudflared-web.log`, `cloudflared-web.pid` | Artefatos de túnel temporário | ✔️ Deletados |
| `test-db-connection.js` (0 B), `testdb.js` (0 B), `test-db.js`, `test-pg.js` | Diagnósticos pontuais (duplicados em `apps/server/test-db.js`, `test-pg.js`) | ✔️ Deletados (raiz) |
| `check_vault.js`, `create_secrets.sql`, `create_vault_secrets.js`, `fix_vault_secrets.sql`, `fix_vault.sql`, `update_vault_secret.js`, `store_secrets_vault.sql` | Experimento **Vault abandonado** (nunca funcionou) — com segredos em claro | ✔️ Movidos p/ `secrets-backup/` |
| `apps/server/config.ts.backup`, `config.ts.new`, `index.ts.backup` | Backups/arquivos `.new` esquecidos dentro do `src/` | ✔️ Deletados |
| `apps/server/dist/*.test.*.js` + build antigos | Artefatos de build versionados por engano | Manter fora do git; `dist/` já está no `.gitignore` |
| `docker-compose.tunnel.yml`, `scripts/wire-tunnel.sh`, `scripts/finish-db.sh`, `/home/deploy/bin/cloudflared` (38 MB) | Túnel legado — domínio já ativo via Caddy/Let.s Encrypt; `finish-db.sh` tinha senha do banco em claro | ✔️ Removidos (`finish-db.sh` arquivado) |
| `fitapp-backups/supabase-cli.log`, dumps antigos, `.sql.gz` de 01/08 | Backups velhos/log | Manter só o dump mais recente; arquivar o resto fora do VPS |
| `docs/supabase/.temp/` (`project-ref`, `pooler-url`) | Credenciais de acesso fora de lugar | ✔️ Movido p/ `secrets-backup/` |

**`.env`:** consolidar em **apenas** `.env` + `.env.example`.

| Arquivo | Ação |
|---|---|
| `.env.backup-20260731-023022`, `.env.backup-20260731-034415`, `.env.pre-save-20260804.bak`, `.env.vault-backup`, `.env.working`, `.env.staging`, `.env.new` (0 B) | ✔️ Movidos p/ `/home/deploy/secrets-backup/` (chmod 700) |

---

## B. Consolidação — documentação (hoje 20+ arquivos, muitos duplicados)

### B.1 Fonte de verdade (atualizar — não duplicar)

| Doc | O que corrigir |
|---|---|
| `README.md` | Testes 182 (não 117/134), preços reais, Evolution API, estado real dos bots/Stripe, apps mobile publicados |
| `docs/SETUP.md` | Falta a seção "WhatsApp via Evolution API" (só `refactor.md` menciona) |
| `docs/ESCOPO.md` | Preços e situação de cobrança (PLANO_ACAO Fase 2.8) |
| `docs/ESTRUTURA_PASTAS.md` | Não inclui `apps/mobile-*`, `packages/`, migrações até `0021` |
| `docs/SEGURANCA.md` | Revisar após rotação de credenciais (PLANO_ACAO Fase 6) |

### B.2 Manter como documentação operante (já atuais)

`docs/comandos-aluno.md` (novo) · `docs/comandos-coach.md` (novo) · `docs/design-system.md` · `docs/ui-refactor-aluno.md` · `docs/ui-refactor-coach.md` · `docs/ui-refactor-web.md` · `docs/comandos.md` *(ver B.4)*

### B.3 Arquivar em `docs/archive/` (histórico — não apagar, tirar do caminho)

| Arquivo | Situação |
|---|---|
| `PLANO_EVOLUCAO_CADIA.md` (77 KB, 01/08) | Substituído pelo `PLANO_ACAO.md` |
| `PLANO_IMPLEMENTACAO.md` | Plano velho |
| `ENTREGA.md` | Registro de entrega datado (contém info desatualizada p.ex. "Stripe ✅ produção") |
| `RELEASE_READINESS.md` | Checklist antigo (17 KB) |
| `review.md` | Suplantado pelo `status.md` (04/08) |
| `app.md` (81 KB) | Grande doc; verificar se ainda reflete a arquitetura antes de arquivar |
| `mobile-mvp.md` | MVP definido, já executado |
| `sprints-8-9.md`, `sprints-10-11.md`, `sprints-12-13.md` | Planejamento de sprints concluído |
| `PLANO_COMPLETO.md` (0 B) | Vazio — apagar ou apontar para `PLANO_ACAO.md` |

### B.4 Documentação de comandos — decisão

`docs/comandos.md` (atual, interno) foi substituído por **dois** documentos por público:

- `docs/comandos-aluno.md` → para o aluno (Telegram + WhatsApp)
- `docs/comandos-coach.md` → para o coach/profissional

Após revisão, **`docs/comandos.md` pode ir para `docs/archive/`** (ele mantém o mapeamento `comando → handler estendido no código, incluindo callback ids).

### B.5 Uniformizar local dos planos/status

`status.md` e `PLANO_ACAO.md` hoje na raiz: mover para **`docs/operacional/`** para padronizar (deixar raiz só com `README.md`, config, compose, `docs/`).

---

## C. Git / versionamento (a maior pendência)

O repositório tem **trabalho não commitado** (tudo untracked/modificado desde o commit `32e6343`):

- `apps/mobile-student/` e `apps/mobile-coach/` inteiros
- `packages/` (contracts, domain-core, mobile-core, sdk)
- Migrações `0014`→`0021`
- `src` novos: `ai/access.ts`, `api/health.ts`, `api/metrics.ts`, `api/v1.ts`, `api/routes/*`, `billing/commercial.ts`, `jobs/*`, `db/drizzle/*`
- Docs novos (todos da pasta `docs/` criados depois de 30/07)

**Ação:** `git add` seletivo (excluir segredos/artefatos), commitar em um único commit de "estado atual" — sem segredos, e atualizar `docs/ESTRUTURA_PASTAS.md` para refletir isso.

---

## D. Definições de produto pendentes (para não retroceder)

| Item | Decisão |
|---|---|
| Catálogo único | Bot usa tabela `products` (preços antigos); painel usa `billing_plans`. **Escolher um** (recomendado `billing_plans`) e migrar `billing/plans.ts` |
| Branding | `Cadia` (flores) vs `Ascenda` (apps). Decidir nome único no bot e Stripe |

---

## E. Regras para não sujar de novo

1. Arquivos temporários/diagnóstico → vão para `/tmp` ou `scripts/diag`, nunca raiz.
2. Backups de `.env`/segredos → pasta fora do repo (ex.: `~/secrets-backup/`, `chmod 700`).
3. Novos planos/doc com **data no cabeçalho**; plano concluído vai para `docs/archive/`.
4. Arquivos vazios (0 B) nunca commitados.
5. `node_modules`, `dist`, `.next`, `tsbuildinfo` — não versionar (já no `.gitignore`); criar script `npm run clean` para entrega de build.

---

## Ordem sugerida de execução (impacto → esforço)

| Ordem | Item | Esforço |
|---|---|---|
| 1 | A. Remoção de lixo na raiz (sem git) | 15 min |
| 2 | A. Consolidação do `.env` + backups | 15 min |
| 3 | C. Commit do estado atual (mobile, packages, migrations) | 30 min |
| 4 | B.1/B.5 Atualizar docs-fonte e mover `status.md`/`PLANO_ACAO.md` | 1–2 h |
| 5 | B.3 Archivar históricos em `docs/archive/` | 30 min |
| 6 | A remoção do túnel (confirmar antes) | 30 min |

> ⚠️ **Nota de segurança:** antes de apagar os arquivos do túnel e os `.env.backup-*`, confirme com `docker ps` e `crontab -l` / `systemctl list-units` se algum processo depende deles (service `evolution` está ativo hoje). Faça cópia dos backups `.env*` numa pasta 700 fora do repo **antes** de deletar.