# Fase 5 — Feedback pós-envio


Coleta de "essa resposta te ajudou?" sem poluir o chat.

1. Tabela `bot_feedback` (`id, student_id, channel, external_id, kind,
   response_key, rating ('up'|'down'), created_at, opcional comment`).
2. Callbacks `feedback:up` / `feedback:down` no roteador; botões aparecem
   **apenas** na resposta final de: Coach IA (revisar/propor), `/resumo`,
   análise de refeição, avaliação por foto, relatório PDF.
3. Regra: **nunca** perguntar em respostas intermediárias de wizard nem em
   respostas que já carregam botões de ação (evita dupla fila no clicável —
   os botões de uma resposta com checkin + feedback sairiam).
4. Painel: contagem simples em `/finance` ou rota admin (`api/admin/audit`),
   sem PII. Meta de médio prazo: reduzir o `down` ≥ 20% nas fontes rastreadas
   (stack de respostas monitoradas no painel).

**Esforço:** S (1–1,5 dia).