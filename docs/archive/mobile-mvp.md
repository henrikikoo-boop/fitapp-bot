# MVP mobile Ascenda — execução dos Sprints 0–2

> A marca oficial dos produtos é **Ascenda** (`Ascenda` e `Ascenda Coach`).
> `Cadia` permanece apenas como nome legado de canais e componentes durante a
> migração, conforme [`docs/BRANDING.md`](BRANDING.md:1).

## Estado auditado

- O monorepo continua em npm workspaces e preserva [`apps/server`](../apps/server/) e [`apps/web`](../apps/web/).
- Antes desta etapa não existiam os dois projetos Expo nem [`packages/mobile-core`](../packages/mobile-core/).
- [`packages/contracts`](../packages/contracts/) já era a fonte Zod de transporte e [`packages/sdk`](../packages/sdk/) já injetava bearer token, retry, timeout e `ApiError`.
- A API versionada já possuía `/v1/me`, alunos, tracking, check-in e sync, mas a autenticação era exclusivamente de coach.
- A árvore de trabalho já continha alterações não relacionadas a esta etapa. Elas foram preservadas; nenhuma migração SQL existente foi editada.

## Decisões consolidadas

1. Dois binários Ascenda, dois IDs: `com.fitapp.student` e `com.fitapp.coach`, com Expo Router e EAS separados.
2. `packages/mobile-core` é dono de sessão Supabase, adapter SecureStore, cliente SDK, Query Provider, hooks de acesso e parsing de convite.
3. Supabase Auth continua sendo o provedor de identidade. O bundle recebe somente `EXPO_PUBLIC_*` e a chave anon; `service_role` nunca é aceita pelo mobile.
4. O servidor continua autoritativo. O aluno usa uma outbox durável e limitada em `packages/mobile-core`; ela grava antes de enviar, usa `operation_id` e nunca substitui o PostgreSQL.
5. Convites usam apenas preview público mínimo (`kind`, `expires_at`). O código é tratado como segredo de uso único e não expõe coach, PII ou billing.
6. O endpoint de entitlement é read-only e devolve somente o plano e status públicos, sem Stripe IDs.

## Contratos/API entregues

- [`entitlementResponseSchema`](../packages/contracts/src/index.ts) e [`invitePreviewResponseSchema`](../packages/contracts/src/index.ts).
- [`ApiClient.getEntitlement()`](../packages/sdk/src/index.ts) e [`ApiClient.previewInvite()`](../packages/sdk/src/index.ts).
- `GET /v1/entitlement` autenticado para o coach.
- `GET /v1/invites/:code` público, com resposta mínima e validação de expiração.
- Os envelopes existentes de erro (`error`, `code`, `requestId`, `issues`) continuam sendo parseados por [`ApiError`](../packages/sdk/src/index.ts).

## Ambiente local

Preencher os valores públicos em um `.env`/ambiente de build:

```text
EXPO_PUBLIC_API_URL=https://api.example.com
EXPO_PUBLIC_SUPABASE_URL=https://project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon-only>
EAS_PROJECT_ID_STUDENT=<id do projeto Ascenda>
EAS_PROJECT_ID_COACH=<id do projeto Ascenda Coach>
```

O fallback usado durante `expo export` é deliberadamente não funcional (`example.supabase.co` e `mobile-build-placeholder`); ele permite validar o bundle sem transformar credenciais em código-fonte. Builds reais devem substituir essas variáveis.

## Evidências de validação

Executados no workspace:

- `npm install` — concluído; npm reportou 14 vulnerabilidades existentes/dependências transitivas (10 moderate, 4 high), sem `npm audit fix` automático.
- Typecheck de `packages/contracts`, `packages/sdk`, `packages/mobile-core`, `apps/server`, `apps/mobile-student` e `apps/mobile-coach` — concluído sem erro.
- `npm test --workspaces --if-present` — 170 testes, 168 pass, 0 fail, 2 skipped; os skips são testes condicionados a integrações/configuração externa já existentes.
- `expo export` usa `--no-bytecode` neste host: o `hermes-compiler` instalado (`0.14.0`) não aceita private fields emitidos pelo bundle Expo 57. Isso valida o bundle Metro sem mascarar o bloqueio do toolchain; o EAS deve gerar bytecode com a toolchain nativa compatível.

## Sprints 3–5 entregues

- A migration aditiva [`0017_student_identity_and_workout.sql`](../db/migrations/0017_student_identity_and_workout.sql) vincula `students.auth_user_id`, adiciona consentimentos granulares, registros de operações e sessões/séries de treino. As funções SQL de resgate, anamnese e treino são idempotentes por operação e têm ownership por aluno.
- A API versionada adiciona `POST /v1/invites/:code/redeem`, `GET /v1/student/me`, `GET /v1/student/onboarding`, `PATCH /v1/student/onboarding/consents`, `PUT /v1/student/anamnesis`, `GET /v1/student/today` e `POST /v1/student/workouts/operations`. O preview público de convite continua sem PII.
- O app Ascenda possui onboarding retomável, deep link `ascenda://invite/:code`, Hoje, início/retomada de sessão, registro de série e conclusão. Fechar o app durante uma sessão deixa a sessão `in_progress` no servidor e a outbox reenvia registros sem duplicidade.
- Os estados de carregamento, vazio, erro e conteúdo foram tratados nas telas novas; os registros não dependem de spinner bloqueante. Os alvos de séries têm 64 dp e botões têm pelo menos 48 dp.

## Blockers conhecidos

- A migration 0017 ainda precisa ser aplicada no projeto Supabase antes de liberar as rotas de aluno. O backend deliberadamente falha fechado para endpoints dependentes dela; não há fallback que trate SQLite como fonte autoritativa.
- Não há evidência de sessão EAS nem IDs de projeto Apple/Google configurados. Os `projectId` default nos dois `app.config.ts` são placeholders e bloqueiam builds EAS assinados até o login/configuração do projeto.
- Apple Developer Team, App Store Connect API key, Google Play service account, package signing/keystore, APNs e FCM não estão disponíveis neste ambiente. Nenhum build assinado nem submissão foi afirmado como concluído.
- O deep link customizado `ascenda://invite/CODIGO` está pronto. Universal links HTTPS ficaram deliberadamente pendentes até o domínio oficial ser definido; depois exigirão `apple-app-site-association` e `assetlinks.json`.

## Próximo gate

Aplicar a migration em staging, executar testes de concorrência/RLS com usuários Supabase reais, validar o fluxo de convite com contas sem e com aluno pré-existente, cadastrar os dois projetos EAS e gerar builds development Android/iOS com credenciais reais. Nutrição, IA, gamificação, HealthKit e funcionalidades completas do coach continuam fora deste MVP.

## Sprints 6–7 entregues

- A migration aditiva [`0018_student_nutrition_privacy_progress.sql`](../db/migrations/0018_student_nutrition_privacy_progress.sql:1) adiciona adesão nutricional diária, registros textuais/favoritos/repetição, consentimentos de finalidade, fotos privadas e solicitações de exportação/exclusão. Ela não altera [`0017_student_identity_and_workout.sql`](../db/migrations/0017_student_identity_and_workout.sql:1).
- O aluno lê somente o plano `diet` ativo/publicado e pode confirmar “segui o plano”, registrar água, escrever o que consumiu e repetir os registros de ontem. Análise de foto por IA não foi adicionada.
- A superfície versionada está sob `/v1`: nutrição, tracking, check-in semanal, medições, `student/sync/push`, fotos de progresso e privacidade. O SDK valida os envelopes e usa o mesmo `operationId` em retries.
- Check-ins e medições offline entram na outbox limitada do mobile antes do envio. O servidor aplica a operação em transação, rejeita reuso com payload diferente e usa conflito append-only: uma nova operação não sobrescreve o check-in lógico existente; medições são eventos novos. SQLite/SecureStore não é fonte autoritativa.
- Fotos usam bucket privado, caminho gerado no servidor, URL assinada de 15 minutos, metadados minimizados e exclusão do objeto antes do tombstone. O upload exige consentimento `progress_photos`; o compartilhamento com o profissional é independente e revogável.
- A tela de privacidade expõe consentimentos granulares, fila de exportação e exclusão idempotente. A exclusão remove o grafo do aluno e fotos privadas; o registro de solicitação permanece fora da linha do aluno para que retries não virem 403.
- O app Ascenda integra as telas Plano alimentar, Check-in e evolução e Privacidade à navegação real. Cada tela trata loading, empty, erro e indisponibilidade; a evolução exibe resumo, histórico, tendência de peso e fotos temporárias.

## Evidências de validação dos Sprints 6–7

- Typecheck dos workspaces de contratos, SDK, mobile-core, servidor e mobile-student — concluído sem erro.
- Workspace do servidor — 170 testes, 168 pass, 0 fail, 2 skipped; a suíte inclui composição/autorização das novas rotas. Os skips continuam condicionados à configuração externa existente.
- Exports Expo Android e iOS de `mobile-student` e `mobile-coach` — concluídos com `--no-bytecode`; são bundles Metro não assinados e não constituem publicação em loja.
- A migration 0018 e as políticas RLS foram escritas, mas sua execução em Supabase staging não foi possível neste ambiente sem credenciais reais. A validação de concorrência/RLS deve ocorrer no gate de staging.

## Blockers externos atualizados

- Aplicar [`0018_student_nutrition_privacy_progress.sql`](../db/migrations/0018_student_nutrition_privacy_progress.sql:1) e confirmar o bucket privado `progress-photos` no Supabase real antes de liberar a funcionalidade.
- O contrato de upload assinado está pronto; a captura nativa da imagem depende de adicionar e validar um picker Expo no build development. Nenhuma foto é analisada por IA nesta etapa.
- Permanecem os blockers de EAS, Apple Developer, Google Play, assinatura, APNs/FCM e domínio de universal links descritos acima. Nenhuma publicação em loja foi afirmada.
