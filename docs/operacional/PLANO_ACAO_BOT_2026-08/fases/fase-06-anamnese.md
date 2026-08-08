# Fase 6 — Anamnese: "Agora não" com aviso


1. Botão "Agora não, obrigado" na primeira tela da anamnese
   (`flows/onboarding.ts`, `startAnamnesis`).
2. Gravação: `students.anamnese_opt_out_at` (nova coluna, nullable).
3. Resposta: *"Tudo bem! Fica para quando quiser — manda /anamnese. Lembrando
   que com ela ativa você tem: plano de dieta e treino gerados por IA,
   avaliação por foto e Coach com ajuste — sem ela, essas funções ficam
   limitadas."*
4. `evaluateAiEligibility` (domain/guardrails.ts) **não muda**: sem anamnese
   completa → IA bloqueada nas quatro portas (assessment, generate, meal,
   opinion) — o aviso deixa o motivo claro e a opção de preencher em aberto.
5. Reabertura: `/anamnese` retoma do início a qualquer momento (estado atual
   já cobre via `hasCompletedAnamnesis`).

**Esforço:** S (1 dia).