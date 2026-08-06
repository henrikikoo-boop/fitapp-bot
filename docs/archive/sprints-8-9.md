# Evidências — Sprints 8–9 do MVP profissional

## Entrega

- **Ascenda Coach**: Home C1 em fila de decisões, contadores de alunos ativos/em
  risco/revisões/mensagens, alunos resumidos, perfil contextual, Inbox C5,
  conversa com leitura e resposta rápida.
- **Ascenda — Painel do Coach**: dashboard existente preservado em `/`, lista e
  perfil existentes preservados, estados loading/empty/error mantidos e Inbox
  adicionado em `/inbox`.
- **API/SDK**: superfície `/v1/coach/*` com contratos Zod compartilhados,
  ownership por `coach_id`, papel `coach`, consentimento profissional e
  entitlement profissional verificados no servidor.
- **Revisão**: fluxo versionado de listagem e status `approved`/`rejected`.
  Nenhuma geração nova de IA foi adicionada nesta etapa.
- **Notificações**: preferências persistidas, horário comercial, modo aula de
  uma hora, agrupamento configurável e política explícita que impede conteúdo
  clínico em push.

## Migração aditiva

Foi criada somente a migração `0019_coach_mobile_operations.sql`. Ela adiciona
estado de leitura por conversa e preferências do coach. Migrations anteriores
não foram editadas.

## Evidências de validação

Validação executada na raiz do workspace em 04/08/2026:

```text
npm run typecheck
npm test
npm run build
```

Resultado observado: `npm run test` terminou com 170 testes, 168 passados, 2
pulados e 0 falhas; `npm run typecheck` terminou sem erros; `npm run build`
compilou o servidor, o cockpit Next.js e os exports Android de Ascenda e
Ascenda Coach.

Além da validação de tipos dos workspaces, há testes de contrato para a fila e
preferências e testes de composição Fastify para confirmar a superfície
versionada e a barreira de autenticação.

## Blockers externos / operação

1. Aplicar a migração aditiva no projeto Supabase antes de usar Inbox,
   preferências e leitura de conversas em ambiente compartilhado.
2. Configurar entitlement ativo de audiência `professional` e registros de
   consentimento `professional_sharing`/vínculo PRO para dados aparecerem na
   carteira. Sem isso, o servidor responde sem acesso por desenho.
3. Push real ainda depende de provedor, tokens de dispositivo, permissões e
   jobs de digest. A API já armazena a política; não envia push clínico.
4. Respostas WhatsApp continuam condicionadas à janela free-form de 24 horas
   ou a template aprovado pelo provedor.
5. Publicação/revisão está pronta, mas geração IA continua fora do escopo dos
   Sprints 8–9.

Agenda, financeiro, rede, editor desktop completo e edição de dieta/treino no
app mobile não foram portados para o **Ascenda Coach**.
