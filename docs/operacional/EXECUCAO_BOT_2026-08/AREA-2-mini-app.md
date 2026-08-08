# Área 2 — Mini App Telegram ("Plano & Registro" + Indicador)

> Cobre: [Fase 12](../PLANO_ACAO_BOT_2026-08/fases/fase-12-mini-app.md)
> (12.1–12.10), [Apêndice E](../PLANO_ACAO_BOT_2026-08/design-system-mini-app.md),
> wireframes [Mini App (1.x)](../PLANO_ACAO_BOT_2026-08/wireframes/mini-app/) e
> [Indicador (2.x)](../PLANO_ACAO_BOT_2026-08/wireframes/indicador.md).
> Coordenação: [EXECUCAO_BOT_2026-08.md](../EXECUCAO_BOT_2026-08.md).

**Objetivo:** os fluxos pesados em mensagens (treino por série, medidas +
Pollock, anamnese, visão do dia) e o portal do indicador passam a viver numa
Mini App **dedicada** (novo pacote, fora de `apps/web`), Telegram-only,
autenticada por `initData`, com tokens do Apêndice E desde a primeira tela.

## Decisões técnicas desta área (fixar antes de escrever código)

1. **Novo pacote:** `apps/mini-app` — **Vite + React 19 + TS** (SPA leve,
   ideal para o WebView do Telegram; sem SSR). Deploy: container próprio
   (`mini-app` no `docker-compose.yml`), servido pelo Caddy em
   `https://<domain>/mini/*` (domínio público HTTPS é requisito do Telegram).
2. **Autenticação sem sessão:** cada requisição valida o `initData` do
   Telegram (HMAC-SHA256 com o token do bot) + idade ≤ 5 min; mapeia
   `user.id` → `students` via `student_channels` (telegram_user_id).
   Nada de login/senha. RLS no banco para qualquer leitura (só o próprio).
3. **API nova, arquivos novos:** `apps/server/src/api/mini/**` (rotas
   `GET/POST /api/mini/*`). Não altera `flows/*` nem `messaging/*`.
4. **Validação única:** extrair/confirmar que as funções de validação de
   medidas/skinfolds (usadas em `flows/tracking.ts`) e de anamnese
   (`flows/anamnesis.ts` — `ANAMNESIS_STEPS`) são chamáveis server-side e
   reaproveitadas pelas duas superfícies (não reimplementar schema paralelo).
5. **Telegram-only:** o botão Mini App só aparece no Telegram; WhatsApp
   continua 100% mensagem. Estado compartilhado via `conversation_states`
   (12.10) — nunca duas verdades.

## Etapas

### P2.1 — Shell + auth + API base (12.1) — subagente `ag-mini-shell`
- Scaffold `apps/mini-app` (Vite+React+TS, package próprio, teste `npm test`
  no workspace), variáveis do Apêndice E (cor, tipografia, espaçamento,
  componentes base: botão, card, input, tabbar) num `src/design/` isolado.
- Botão `web_app` no Telegram: adapter (`messaging/types.ts` +
  `messaging/telegram.ts`) ganha teclado com `WebAppInfo{url}` —
  **zona serializada**: commit imediato; nenhum outro agente usa o arquivo
  enquanto este estiver aberto.
- Servidor: `apps/server/src/api/mini/auth.ts` (valida `initData` HMAC e
  devolve `{studentId, exp}`) e middleware `requireMiniAuth`; rotas base:
  `today`, `plan/day`, `workout` (GET), `measure`, `anamnesis` (GET), `profile`.
- Caddy/docker: serviço `mini-app` + rota pública.
- **Aceite:** abrir a Mini App pelo botão autentica e mostra a tela vazia com
  tokens do Apêndice E; `initData` adulterado é recusado (teste);
  `npm run typecheck && npm test --workspace apps/server`.

### P2.2 — Extração de validators (12.3/12.4, base do 1º corte)
- Garantir que `parseMeasure*`/`parseSkinfold*` (ou equivalentes) e o parser
  de `ANAMNESIS_STEPS` estejam em `domain/` puro e exportados para a API.
  Se estiverem dentro dos flows, **extrair com teste de paridade** (o wizard
  e a API usam a MESMA função; nenhuma mudança de comportamento).
- **Fronteira:** só mexe nos validators, sem tocar na lógica de gravação.
- **Aceite:** `flows/anamnesis.test.ts` + `tracking` verdes após a extração;
  a API importa `domain/...` (nunca `flows/`).

### P2.3 — Tela Treino (12.2) — subagente `ag-mini-treino`
- Wireframes 1.5–1.7: lista de exercícios da sessão do dia, inputs de
  carga/reps por série, salvar via `POST /api/mini/workout` com o **mesmo
  contrato** do `workout-session.ts` (a gravação é a mesma do bot).
- **Aceite:** sessão completa em ≤ 1 min; depois de salvar, o bot vê o mesmo
  registro (12.10) — testar via API com token real de aluno.

### P2.4 — Tela Medidas + Pollock (12.3) — subagente `ag-mini-medidas`
- Wireframes 1.8–1.9: form único (27 campos antropométricos + 7 dobras),
  usando os validators de P2.2; unidades e convenções idênticas ao wizard.
- **Aceite:** validações idênticas ao wizard atual (mesma função, duas
  superfícies); erros de entrada equivalentes aos do bot.

### P2.5 — Tela Anamnese (12.4) — subagente `ag-mini-anamnese`
- Form espelhando `ANAMNESIS_STEPS` com condicionais (ciclo, sexo, alergias…),
  enviando para o mesmo endpoint que o bot usa (ou nova rota que chame a
  mesma função de gravação).
- **Aceite:** `hasCompletedAnamnesis` e o fluxo do bot seguem iguais depois
  de salvar; as 34 perguntas condicionais nunca divergem entre bot e Mini App.

### P2.6 — Página Plano do dia (12.5) — subagente `ag-mini-plano`
- Wireframes 1.2–1.4: dieta e treino do dia (slots, refeições, quantidades,
  exercícios) + atalhos para treino/medidas.
- **Aceite:** "ver o dia" em 1 toque; base visual que substitui o PDF
  (Fase C rebaixada).

### P2.7 — Corte 1 completo (12.1–12.5) — portão G3
- `ag-mini-shell` entrega auth+API; os 4 agentes de tela (treino, medidas,
  anamnese, plano) entregam suas páginas **em paralelo** (isolamento por
  diretório `src/pages/`).
- **Aceite do corte:** os 5 itens acima OK; `typecheck`+`test` dos dois
  workspaces; demo no Telegram real.

### P2.8 — Corte 2 (12.6–12.8): Hoje, Progresso, Perfil
- **P2.8a Hoje (12.6):** "o que fazer agora, o que já foi concluído, próxima
  melhor ação, progresso do dia, insight do Coach" — endpoint novo
  `GET /api/mini/today` (agregado de checkin/medidas/aderência).
- **P2.8b Progresso (12.7):** gráficos SVG próprios (peso, medidas, aderência,
  água, treino, streak) conforme seção "Gráficos" do Apêndice E; toda tela
  com alternativa textual/tabela; **nenhuma lib de chart pesada**.
- **P2.8c Perfil (12.8):** dados, preferências, anamnese, lembretes, fuso,
  assinatura, privacidade, exclusão (exclusão/consentimento de foto em
  ≤ 2 toques a partir do Perfil).
- Subagentes: `ag-mini-hoje`, `ag-mini-progresso`, `ag-mini-perfil` —
  paralelos entre si (cada um dono de `src/pages/{hoje,progresso,perfil}*`).

### P2.9 — Indicador (12.9) — **depende da Fase B (Área 3)**
- Dashboard "alunos que você trouxe" (trial/ativo/cancelado), comissão do
  mês (15%/10%), crédito de dias, progresso do plano Top (n/6), código
  `CREATOR_xxx` + texto de divulgação, payout com chave Pix — acessível do
  Perfil (não vira 5º destino da nav).
- **Aceite:** RLS só do próprio `influencer_id`; cálculo de comissão sempre
  server-side (mesmo job da Área 3); nenhum dado de Admin nesta tela.

### P2.10 — Regras e fechamento (12.10)
- Botão/feature nunca aparece no WhatsApp; estado compartilhado com o bot
  (`conversation_states`) — registrar por um lado e ver pelo outro sem
  inconsistência (teste E2E manual: salvar treino pela Mini App → perguntar
  ao bot; e vice-versa).
- Docs: `docs/comandos-aluno.md` ganha seção "Mini App"; `SETUP.md` o novo
  serviço; wireframes/README referenciado.

## Subagentes (paralelismo da área)

| Subagente | Dono dos arquivos | Não pode tocar |
|---|---|---|
| `ag-mini-shell` | `apps/mini-app/**` (base), `apps/server/src/api/mini/**`, `messaging/types.ts`+`telegram.ts` (apenas WebAppInfo, serializado), `docker-compose.yml`, `Caddyfile` | `flows/*`, resto de `messaging/` |
| `ag-mini-treino` | `apps/mini-app/src/pages/treino*` + testes | `src/pages/{medidas,anamnese,plano,hoje,progresso,perfil}*` |
| `ag-mini-medidas` | `apps/mini-app/src/pages/medidas*` | idem (isolamento por página) |
| `ag-mini-anamnese` | `apps/mini-app/src/pages/anamnese*` | idem |
| `ag-mini-plano` | `apps/mini-app/src/pages/plano*` | idem |
| `ag-mini-hoje` | `apps/mini-app/src/pages/hoje*` | idem |
| `ag-mini-progresso` | `apps/mini-app/src/pages/progresso*` | idem |
| `ag-mini-perfil` | `apps/mini-app/src/pages/perfil*` | idem |
| `ag-mini-indicador` | `apps/mini-app/src/pages/indicador*` | nada de Admin; só lê o job da Área 3 |

**Regras do isolamento:** componentes compartilhados (`src/design/**`) são
escritos só pelo `ag-mini-shell`; qualquer tela só importa `src/design` e
`src/api-client` (gerado/escrito pelo shell) — agentes de tela **não**
inventam API nem tokens.

## Aceite final da Área

- Mini App abre pelo botão no Telegram, autenticada e sem vazamento de estilos do Admin.
- Treino ≤ 1 min/sessão; medidas e anamnese idênticas às validações do bot (mesma função).
- "Ver o dia" em 1 toque (12.5); nav completa (Hoje/Plano/Progresso/Perfil).
- Indicador (12.9) funcional após Área 3; Telegram-only garantido (12.10).