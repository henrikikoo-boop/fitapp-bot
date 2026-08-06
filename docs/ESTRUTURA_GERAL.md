# Estrutura geral das pastas

Visão geral do repositório: o que cada pasta contém e para que serve. Para o
mapa detalhado arquivo a arquivo, ver [`docs/ESTRUTURA_PASTAS.md`](./ESTRUTURA_PASTAS.md).

```
fitapp/                      ← raiz do monorepo
├── apps/                    aplicações executáveis
│   ├── server/              backend Node.js — bots, API, IA, pagamentos
│   ├── web/                 painel do coach (Next.js)
│   ├── mobile-student/      app Ascenda — aluno (Expo / React Native)
│   └── mobile-coach/        app Ascenda Coach — profissional (Expo)
├── packages/                bibliotecas compartilhadas entre as apps
│   ├── contracts/          — tipos e contratos entre front e back
│   ├── domain-core/        — regras de domínio reutilizáveis
│   ├── mobile-core/        — núcleo de telas, auth e offline dos apps móveis
│   └── sdk/                — SDK para consumir a API
├── db/                      ← banco de dados
│   ├── migrations/          — histórico versionado de schema (0001…0021)
│   └── seed.sql             — dados iniciais
├── scripts/                 ← automação de operação (host)
│   ├── setup.mjs            — configura tudo pela API (idempotente)
│   ├── db-push.mjs          — aplica migrações
│   ├── create-coach.mjs     — cria o primeiro coach
│   ├── doctor.mjs           — diagnostica integrações
│   └── _shared.mjs          — utilitários comuns
├── docs/                    ← documentação
│   ├── operacional/         — planos/status atuais (PLANO_ACAO, status)
│   └── archive/             — documentação histórica (concluída)
├── Caddyfile                — proxy reverso e HTTPS (Caddy)
├── docker-compose.yml       — serviços da stack (server, web, evolution, redis, caddy)
├── .env.example             — modelo de variáveis de ambiente (sem segredos)
├── .gitignore               — arquivos ignorados (node_modules, dist, .env, ...)
├── PLANO_ORGANIZACAO.md     — plano de limpeza/consolidação do repositório
├── README.md                — visão geral, instalação e comandos
└── package.json             — workspace root (scripts de dev/test/build)
```

## Detalhe do backend — `apps/server/src/`

```
src/
├── ai/               — integração com IA (OpenRouter), prompts, schemas, spans
├── api/              — REST consumido pelo painel/apps (routes/)
├── billing/          — Stripe, catálogo, planos e cotas
├── db/               — acesso ao banco (drizzle + supabase client)
├── domain/           — regras puras: nutrição, guardrails, antropometria
├── flows/            — roteador e fluxos da conversa dos bots
├── jobs/            — agendamentos (scheduler, lembretes, operacionais)
├── lib/             — utilitários (db, erros, http, logger)
├── messaging/       — adapters Telegram e WhatsApp (normalização)
├── notifications/   — push e notificações
├── observability/    — métricas
├── repos/            — persistência por entidade
├── whisper/          — transcrição de áudio (Whisper)
├── config.ts         — leitura/validação do ambiente
├── server.ts / index.ts — HTTP + bootstrap
└── vault.ts          — segredos (Supabase Vault, atualmente desligado)
```

### Regra de ouro

O código de regra de negócio **não sabe de qual canal a mensagem veio**: os
adapters (`messaging/`) normalizam Telegram/WhatsApp e o `flows/` roteia. Por
isso suportar uma segunda plataforma é só criar outro adapter.