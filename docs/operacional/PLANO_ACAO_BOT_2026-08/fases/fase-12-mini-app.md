# Fase 12 — Mini App Telegram: "Plano & Registro" + Indicador (Telegram-only)
> Design system (Apêndice E): [../design-system-mini-app.md](../design-system-mini-app.md).
> Wireframes: [Mini App (1.x)](../wireframes/mini-app/) · [Indicador (2.x)](../wireframes/indicador.md) · [Admin (3.x)](../wireframes/admin/).


Decisão 07/08/2026: os fluxos pesados em número de mensagens ganham uma
Mini App (página web dentro do Telegram, autenticada via `initData`).
**WhatsApp não tem Mini App — lá tudo continua 100% em mensagem.**

> Atualização 07/08/2026 (revisão de plano): a Mini App é um **app
> dedicado** (deploy e pacote próprios), não uma rota dentro do `apps/web`
> do Admin — evita herdar a paleta/CSS do painel interno e deixa os tokens
> do Apêndice E isolados desde a primeira tela. O app mobile nativo
> (`apps/mobile-student`, 2027 Q4) está fora do horizonte deste plano; nada
> abaixo depende dele nem reaproveita seu código.

Onde a Mini App ganha (medido no código atual):

| Fluxo | Custo atual no bot |
|---|---|
| Treino por série (`flows/workout-session.ts`) | 30–80 mensagens por sessão (6–12 exercícios × ~5 séries × carga+reps) |
| Medidas (`flows/tracking.ts`) | ~34 campos: 27 antropométricas + Pollock 7 — um passo por mensagem |
| Anamnese (`flows/anamnesis.ts`) | 34 perguntas, com condicionais (ciclo, sexo, alergias...) |
| Visão do plano do dia | não existe hoje — vira "ver o dia em 1 toque" (cobre o que o PDF faria) |
| Portal do indicador (afiliados) | hoje não existe canal nenhum para o criador acompanhar comissão/indicações |

### Shell e fluxos principais

| Tarefa | Critério de aceite |
|---|---|
| 12.1. Shell: app dedicado, mobile-first (novo pacote, não nested em `apps/web`), tokens do Apêndice E isolados desde a 1ª tela + botão `web_app` no Telegram; `initData` validada (HMAC) no servidor e troca por sessão de API | Abrir a Mini App autenticado; `initData` inválido é recusado; nenhum estilo do Admin (`apps/web`) vaza para a Mini App e vice-versa |
| 12.2. Treino por série: lista de exercícios da sessão, inputs de carga/reps por série, salvar via endpoint novo com o mesmo contrato do `workout-session.ts` | Sessão completa em ≤ 1 minuto; mesmo registro que o bot gravaria |
| 12.3. Medidas + Pollock: formulário único, reaproveitando as **mesmas funções de validação** de `tracking.ts` (não reimplementar schema paralelo) | Validações idênticas ao wizard atual — mesma função, duas superfícies; ~34 campos num form só |
| 12.4. Anamnese: formulário espelhando `ANAMNESIS_STEPS` (condicionais incluídas), chamando as **mesmas funções de validação server-side** de `anamnesis.ts` | `hasCompletedAnamnesis` e o fluxo do bot seguem iguais depois de salvar; as 34 perguntas condicionais nunca divergem entre bot e Mini App porque é o mesmo código validando os dois |
| 12.5. Página "Plano": dieta e treino do dia (slots, refeições, quantidades, exercícios) + atalhos para 12.2/12.3 | "Ver o dia" em 1 toque; base visual que substitui o PDF |

### Nav completa (Apêndice E) e Indicador

O Apêndice E define 4 destinos (Hoje, Plano, Progresso, Perfil); 12.1–12.5
cobrem principalmente Plano. As tarefas abaixo fecham a navegação e trazem
o portal do indicador para dentro da Mini App:

| Tarefa | Critério de aceite |
|---|---|
| 12.6. Página "Hoje": o que fazer agora, o que já foi concluído, próxima melhor ação, progresso do dia e insight do Coach | Tela inicial da Mini App; nenhum estado exige navegar para "Plano" para saber o que fazer agora |
| 12.7. Página "Progresso": gráficos SVG próprios (peso, medidas, aderência, água, treino, streak) conforme seção "Gráficos" do Apêndice E | Cada gráfico tem alternativa textual/tabela; unidades e período explícitos; nenhuma lib de chart pesada |
| 12.8. Página "Perfil": dados pessoais, preferências, anamnese, lembretes, fuso, assinatura, privacidade e exclusão | Exclusão de dados e consentimento de foto acessíveis em ≤ 2 toques a partir do Perfil |
| 12.9. Indicador (ex-Fase 11.2): dashboard "alunos que você trouxe" (trial/ativo/cancelado), comissão do mês (15%/10%), crédito de dias, progresso do plano Top (n/6), código `CREATOR_xxx` + texto de divulgação, payout com chave Pix — acessível a partir do Perfil (sem virar um 5º destino) | RLS: só lê dados do próprio `influencer_id`; cálculo de comissão sempre server-side (mesmo job da Fase 11); sem acesso a nenhuma tela de Admin |
| 12.10. Regras: Telegram-only (nunca aparece no WhatsApp) e estado compartilhado com o bot (`conversation_states`) | Registrar por um lado e ver pelo outro sem inconsistência |

**Relação com o PDF (Fase C):** rebaixado para opcional — a 12.5 é a visão
do dia; C1–C4 (exportação) só entram se fizerem sentido depois de validar.

**Fora de escopo:** Mini App no WhatsApp; pagamento/checkout dentro da
Mini App (fica no `/codigo`); cadastro público de afiliado (aprovação
manual no Admin, igual à Fase 11).

**Esforço:** G (≈ 12–14 dias): shell+auth 1–2d; treino 2–3d; medidas
1–2d; anamnese 2–3d; plano 1–2d; Hoje 1d; Progresso (gráficos) 2d; Perfil
1d; Indicador 2d — paralelizáveis depois da 12.1. Se o prazo apertar,
12.1–12.5 (shell + Plano) formam um primeiro corte que já resolve o maior
ganho de ativação; 12.6–12.9 (Hoje, Progresso, Perfil, Indicador) podem
ir num segundo corte sem quebrar nada do primeiro.
**Dependências:** 12.1–12.8 não dependem de B/C — só 12.9 (Indicador)
depende da Fase B (dados de códigos, comissões e resgates prontos). A 8.1
(leitura única de estado) ajuda a manter consistência bot ↔ Mini App
(12.10).