# Ascenda MVP — release readiness

**Data da auditoria:** 2026-08-04 UTC  
**Escopo:** backend, painel web, Ascenda (aluno) e Ascenda Coach.  
**Decisão atual:** **não publicado**. Os exports JavaScript foram gerados, o Supabase de staging foi conectado e as migrations pendentes foram aplicadas, mas ainda não há credenciais EAS, contas de loja, dispositivos ou ferramentas nativas neste ambiente para produzir/instalar um binário assinado.

## 1. Evidências executadas

| Verificação | Comando | Resultado |
|---|---|---|
| Typecheck de todos os workspaces | `npm run typecheck` | **PASS**, exit `0`; contracts, domain-core, sdk, mobile-core, server, web, mobile-student e mobile-coach |
| Suíte de testes | `npm test` | **PASS**, 182 testes, 180 pass, 0 fail, 2 skipped |
| Teste composto do servidor sem credenciais reais | `NODE_ENV=test PUBLIC_URL=http://127.0.0.1:3000 SUPABASE_URL=https://example.supabase.test SUPABASE_SERVICE_ROLE_KEY=test-only-service-role-key-0123456789 node --test --import tsx src/server.smoke.test.ts` em `apps/server` | **PASS**, 2/2; `/health` 200, `/metrics` 200 e `/v1/me` 401 |
| Build de todos os workspaces | `npm run build` | **PASS**, exit `0`; inclui server, web e export Android dos dois apps |
| Build explícito do servidor | `npm run build --workspace apps/server` | **PASS**, exit `0` |
| Build explícito do painel | `npm run build --workspace apps/web` | **PASS**, exit `0`; 13 páginas geradas |
| Export Android — Ascenda | `npm run build --workspace apps/mobile-student` | **PASS**, exit `0`; bundle Android gerado em `apps/mobile-student/dist` |
| Export iOS — Ascenda | `npm run build:ios --workspace apps/mobile-student` | **PASS**, exit `0`; bundle iOS gerado em `apps/mobile-student/dist` |
| Export Android — Ascenda Coach | `npm run build --workspace apps/mobile-coach` | **PASS**, exit `0`; bundle Android gerado em `apps/mobile-coach/dist` |
| Export iOS — Ascenda Coach | `npm run build:ios --workspace apps/mobile-coach` | **PASS**, exit `0`; bundle iOS gerado em `apps/mobile-coach/dist` |
| Smoke web | servidor Next local + `curl /login` e `curl /` | **PASS**, HTTP 200; headers `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e `Referrer-Policy` presentes; marca Ascenda presente |
| Avaliação da configuração Expo | `npx expo config --json` em cada app | **PASS**; nomes, schemes e identifiers conferidos abaixo |
| Scan de segredos nos exports | grep de credenciais nos arquivos `dist` | **PASS**; nenhum padrão de service role, Stripe, OpenRouter, Telegram ou `sk_/whsec_` encontrado |

Os exports usam `--no-bytecode` porque os scripts atuais o definem; isso é adequado para a auditoria de bundle, mas não é a configuração ideal para desempenho de produção.

### Testes condicionais/skips reais

Dois testes de integração PostgreSQL foram explicitamente pulados porque `TEST_DATABASE_URL` não está definido. Eles não foram contados como sucesso:

- migrações de billing em banco descartável, que exigem `TEST_DATABASE_URL` e `BILLING_REAL_TESTS=1`;
- regressões de objetos/RLS de billing em PostgreSQL real, que exigem `TEST_DATABASE_URL`.

O restante da suíte passou sem chamar Telegram, WhatsApp, Stripe, OpenRouter ou Supabase reais. O smoke composto foi reexecutado com endpoints fictícios e não dependeu de credenciais de provedor.

## 2. Cobertura funcional disponível sem credenciais reais

Não foi adicionado um runner E2E de UI novo: não há Maestro, adb, Xcode ou dependência de testes nativos instalável no ambiente. Adicionar um framework apenas para mascarar a ausência de um dispositivo aumentaria o risco e não produziria evidência de instalação. A cobertura credentialless existente foi auditada e executada:

| Fluxo | Evidência automatizada | Limite atual |
|---|---|---|
| Login | smoke de envelope 401 em [`server.smoke.test.ts`](../apps/server/src/server.smoke.test.ts:13), contratos de rotas e validação de auth | não houve toque visual em campo de e-mail/senha |
| Invite | normalização em [`invites.test.ts`](../apps/server/src/repos/invites.test.ts:1), deep link em [`deep-links.test.ts`](../packages/mobile-core/src/deep-links.test.ts:1) e contrato `/invites` | não houve abertura em OS/device |
| Onboarding | parsing e consentimentos em [`anamnesis.test.ts`](../apps/server/src/flows/anamnesis.test.ts:1) | não houve preenchimento visual |
| Today | contrato de rotas de aluno em [`routes.test.ts`](../apps/server/src/api/routes.test.ts:1), cálculo de data/fuso em [`tracking.test.ts`](../apps/server/src/repos/tracking.test.ts:1) | não houve sessão autenticada real |
| Treino | validações de plano/guardrails em [`guardrails.test.ts`](../apps/server/src/domain/guardrails.test.ts:197) e contrato de API | não houve execução de sessão em device |
| Nutrição | regras de domínio em [`nutrition.test.ts`](../apps/server/src/domain/nutrition.test.ts:1) e contrato `/nutrition` | não houve sincronização visual |
| Progresso | cálculo em [`tracking.test.ts`](../apps/server/src/repos/tracking.test.ts:45) e rotas de tracking/photos | upload real não validado |
| Coach inbox/review | contratos `/v1/coach/inbox` e `/v1/coach/reviews` em [`routes.test.ts`](../apps/server/src/api/routes.test.ts:50) | não houve navegação visual do Coach |
| IA mockada | schemas e guardrails em [`schemas.test.ts`](../apps/server/src/ai/schemas.test.ts:1) e [`guardrails.test.ts`](../apps/server/src/domain/guardrails.test.ts:1); transportes externos mockados nos testes de integração | OpenRouter real permanece desligado |

Checklist E2E executável quando o bloqueio externo for removido:

- [ ] instalar Maestro e confirmar `maestro --version`;
- [ ] instalar Android SDK/platform-tools, confirmar `adb version` e um device em `adb devices`;
- [ ] instalar Xcode em macOS e confirmar `xcodebuild -version` e um simulator/device;
- [ ] configurar um projeto Supabase de **staging**, dois usuários de teste e pelo menos um invite descartável;
- [ ] executar login, invite, onboarding, Today, treino, nutrição, progresso, inbox e review em ambos os apps;
- [ ] executar a variante IA com resposta mockada/fake server e confirmar que nenhum token real é enviado ao bundle ou ao log;
- [ ] guardar screenshots, versão do app, commit, URL de API e resultado de cada fluxo no artefato de CI.

## 3. Configuração de release validada

Os valores abaixo foram obtidos com `npx expo config --json`; estão alinhados à marca documentada em [`BRANDING.md`](./BRANDING.md:1):

| Produto | Nome público | Scheme | iOS bundle identifier | Android package |
|---|---|---|---|---|
| Ascenda | Ascenda | `ascenda` | `com.fitapp.student` | `com.fitapp.student` |
| Ascenda Coach | Ascenda Coach | `ascenda-coach` | `com.fitapp.coach` | `com.fitapp.coach` |

Arquivos de origem: [`app.config.ts` do aluno](../apps/mobile-student/app.config.ts:3), [`app.config.ts` do Coach](../apps/mobile-coach/app.config.ts:3), [`eas.json` do aluno](../apps/mobile-student/eas.json:1) e [`eas.json` do Coach](../apps/mobile-coach/eas.json:1).

### Configuração pública e segredos

- Os únicos valores que podem entrar no bundle mobile são `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, documentados em [`.env.example`](../.env.example:93). A chave publishable substitui a nomenclatura anon nos projetos Supabase novos.
- `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `OPENROUTER_API_KEY`, `STRIPE_SECRET_KEY`, tokens Telegram/WhatsApp e secrets de webhook são server-only e não podem ser definidos como `EXPO_PUBLIC_*` ou `NEXT_PUBLIC_*`.
- O runtime mobile mantém placeholders locais para permitir export sem credenciais; isso não é aprovação de release. Antes de um build de staging/produção, `EXPO_PUBLIC_API_URL` deve ser HTTPS, a URL Supabase deve ser a do ambiente correto e a anon key deve ser real daquele ambiente.
- Os IDs EAS retornaram `00000000-0000-0000-0000-000000000000` por fallback em ambos os apps. Esse valor é um bloqueio de publicação, não uma credencial.
- O scan dos bundles gerados não encontrou segredos. O scan não substitui secret scanning no CI nem revisão das variáveis do provedor de build.

### Permissões, schemes e deep links

- A configuração Expo registra `expo-router` e `expo-secure-store`; não há permissão de push, câmera, fotos ou localização declarada pelo MVP. `PUSH_ENABLED` permanece opt-in e falso em [`.env.example`](../.env.example:71).
- O invite do aluno usa `ascenda://invite/<CODE>` e a validação de host HTTPS é allowlist-only em [`deep-links.ts`](../packages/mobile-core/src/deep-links.ts:7). O teste rejeita host externo e código inválido.
- O route `/invite/[code]` existe nos dois apps, com marca Ascenda/Ascenda Coach. A validação em device de cold start, app já aberto e retorno do navegador ainda está bloqueada pela ausência de OS/device.
- `expo config` confirmou os schemes e identifiers sem gerar native projects. A conferência final de `Info.plist`, Android manifest, associated domains/app links e signing só é possível após `eas build` ou `expo prebuild` em ambiente nativo.

## 4. Comandos exatos

### Local, sem credenciais reais

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run build:ios --workspace apps/mobile-student
npm run build:ios --workspace apps/mobile-coach

cd apps/server
NODE_ENV=test \
PUBLIC_URL=http://127.0.0.1:3000 \
SUPABASE_URL=https://example.supabase.test \
SUPABASE_SERVICE_ROLE_KEY=test-only-service-role-key-0123456789 \
node --test --import tsx src/server.smoke.test.ts
cd ../..

npm run build --workspace apps/server
npm run build --workspace apps/web
npm run start --workspace apps/web
curl -i http://127.0.0.1:3001/login
curl -i http://127.0.0.1:3001/
```

Os placeholders acima são deliberadamente fictícios. Não preencher `.env` local com secrets para repetir esses testes.

### Staging

Use um `.env.staging` fora do controle de versão, revise-o e carregue-o somente no processo do comando:

```bash
set -a
. ./.env.staging
set +a
test "$NODE_ENV" = "staging"
test -n "$DATABASE_URL"
test -n "$SUPABASE_SERVICE_ROLE_KEY"

# Somente no banco de staging descartável/revisado; nunca apontar para produção.
npm run db:push
npm run typecheck
npm test
npm run build
curl --fail-with-body "$PUBLIC_URL/health"
curl --fail-with-body "$PUBLIC_URL/ready"
curl --fail-with-body "$NEXT_PUBLIC_API_URL/health"
```

O comando de migration deve ser executado após backup e confirmação do alvo. Esta auditoria **não executou migration contra produção**.

### EAS — Android e iOS

O CLI `eas` não está instalado neste ambiente. Depois de instalar o CLI, autenticar a conta correta e substituir os IDs fictícios por IDs reais, executar a partir de cada diretório:

```bash
npm install --global eas-cli
eas whoami

cd apps/mobile-student
EAS_PROJECT_ID_STUDENT="$REAL_STUDENT_EAS_PROJECT_ID" eas build --platform android --profile preview
EAS_PROJECT_ID_STUDENT="$REAL_STUDENT_EAS_PROJECT_ID" eas build --platform ios --profile preview
EAS_PROJECT_ID_STUDENT="$REAL_STUDENT_EAS_PROJECT_ID" eas build --platform all --profile production
cd ../..

cd apps/mobile-coach
EAS_PROJECT_ID_COACH="$REAL_COACH_EAS_PROJECT_ID" eas build --platform android --profile preview
EAS_PROJECT_ID_COACH="$REAL_COACH_EAS_PROJECT_ID" eas build --platform ios --profile preview
EAS_PROJECT_ID_COACH="$REAL_COACH_EAS_PROJECT_ID" eas build --platform all --profile production
cd ../..
```

Para o beta fechado, usar primeiro `preview`/`distribution: internal`, instalar os artefatos nos dispositivos de teste e somente então considerar `production`. O submit exige credenciais de Google Play/App Store Connect e não foi executado:

```bash
cd apps/mobile-student && eas submit --platform android --profile production && eas submit --platform ios --profile production
cd ../mobile-coach && eas submit --platform android --profile production && eas submit --platform ios --profile production
```

## 5. Migrações, rollback e beta fechado

### Migrations e staging

O repositório contém migrations até [`0021_operational_hardening.sql`](../db/migrations/0021_operational_hardening.sql:1). A conexão de staging foi validada sem imprimir credenciais; as cinco migrations pendentes, de [`0017_student_identity_and_workout.sql`](../db/migrations/0017_student_identity_and_workout.sql:1) a [`0021_operational_hardening.sql`](../db/migrations/0021_operational_hardening.sql:1), foram aplicadas com sucesso e o seed idempotente foi executado.

O pooler transacional exigiu `uselibpqcompat=true` no ambiente de staging para o cliente Node validar o SSL. Antes do beta, exportar o histórico real do ambiente e comparar com essa lista. Não aplicar SQL manual fora do mecanismo de migration e não executar `npm run db:push` apontando para produção.

### Rollback mínimo

1. Fixar o último container/imagem conhecido do server e voltar o serviço sem apagar dados.
2. Desligar IA e push com `AI_KILL_SWITCH=true` e `PUSH_ENABLED=false` se houver comportamento inseguro.
3. Reverter o deploy web para o artefato anterior.
4. Para mobile, interromper o rollout interno e publicar uma correção compatível; não apagar migrations já aplicadas nem fazer rollback destrutivo do schema.
5. Preservar `RELEASE_ID`, logs redigidos e métricas para correlacionar a decisão.

### Critérios de beta fechado

- [ ] migrations conferidas no staging e smoke `/health` + `/ready` verdes;
- [ ] credenciais reais configuradas somente no secret manager/EAS, nunca em git, bundle ou log;
- [ ] dois binários preview assinados, um por app, instalados em pelo menos um Android e um iOS;
- [ ] login de aluno e coach, invite, onboarding e autorização verificados;
- [ ] Today, treino, nutrição, progresso, inbox e review verificados com dados sintéticos;
- [ ] IA permanece mockada ou com chave de staging, limites/budget e revisão do coach confirmados;
- [ ] plano de rollback testado e responsável técnico definido;
- [ ] checklist Maestro/adb/Xcode executado e anexado ao artefato da release.

## 6. Distribuição de teste sem lojas oficiais

### Opção recomendada: EAS Preview

O EAS continua sendo a opção mais simples para gerar APK/IPA de teste sem
publicar nas lojas. Ele ainda exige uma conta Expo/EAS e, para iOS em dispositivo,
credenciais Apple. O roteiro está na seção EAS acima; basta usar os perfis
`preview` e distribuição interna.

### Firebase App Distribution

Firebase App Distribution é uma alternativa de **distribuição para testers**, não
um substituto do EAS, do Supabase ou da assinatura nativa:

- Android: pode distribuir APK para testers sem publicar na Google Play;
- iOS: continua exigindo provisioning/signing Apple e dispositivos autorizados;
- é necessário criar um projeto Firebase, cadastrar testers e configurar o
  Firebase CLI ou integração de CI;
- o app não precisa migrar autenticação, banco ou push para Firebase;
- adicionar Firebase SDK ao app não é necessário apenas para distribuir APK.

Para este projeto, a ordem recomendada é: Expo Go para protótipo rápido, EAS
Preview para builds reproduzíveis e Firebase App Distribution somente se a
equipe precisar de uma lista centralizada de testers Android/iOS.

### Blockers externos e caminho mínimo para apps instaláveis

Ferramentas ausentes no ambiente da auditoria: `eas`, `maestro`, `adb` e `xcodebuild`. Também não há `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `DEVELOPER_DIR`, `EAS_PROJECT_ID_STUDENT` ou `EAS_PROJECT_ID_COACH`. Portanto, não há evidência de APK/AAB/IPA assinado, instalação ou publicação.

Caminho mínimo, sem afirmar publicação:

1. criar/identificar dois projetos EAS reais e preencher os IDs separados nos secrets do CI;
2. instalar/autenticar `eas-cli`;
3. configurar credencial Android e Apple Team/bundle provisioning para os identifiers já estáveis;
4. definir as três variáveis `EXPO_PUBLIC_*` por ambiente e confirmar que não há service role key;
5. executar os quatro `eas build --profile preview` acima;
6. instalar os dois previews em Android/iOS reais, executar o checklist E2E e guardar evidências;
7. somente após o beta fechado aprovado, decidir `production`/submit.

## 7. Alerta CRLF/whitespace

`git diff --check` retornou exit `2` com trailing whitespace em [`apps/server/package.json`](../apps/server/package.json:16), [`apps/web/package.json`](../apps/web/package.json:16), [`apps/server/src/domain/guardrails.ts`](../apps/server/src/domain/guardrails.ts:211) e em grande parte do [`package-lock.json`](../package-lock.json:1). O working tree já estava modificado antes desta auditoria; o lockfile apresentava um diff amplo (`14124` inserções / `1749` remoções), e a comparação `--ignore-space-at-eol` não reduziu esse volume. Isso foi registrado como **preexistente no baseline recebido**.

Não foi feita normalização global de CRLF, não foi reformatado o lockfile e não foi executado `npm audit fix --force`. O alerta deve ser tratado em um commit isolado, com regeneração controlada do lockfile e revisão do diff, sem misturá-lo com a release do MVP.
