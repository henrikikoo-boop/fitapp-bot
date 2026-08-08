# Apêndice B — Riscos de canibalização do PDF de planos
> Usado na [Fase C (PDF)](../fases/fase-c-pdf.md) — rebaixado para opcional em 07/08/2026.


> Status 07/08/2026: o PDF foi rebaixado para opcional (Fase C / 12.5).
> A análise abaixo permanece caso a exportação volte a fazer sentido.

| Risco | Mitigação |
|---|---|
| Usuário exporta plano e cancela a assinatura | PDF é snapshot datado, sem marca de evolução contínua; funcionalidade de acompanhamento (check-in, treino por série, Coach) não cabe em PDF e é o argumento de retenção |
| Reuso do PDF como prescrição offline | Cabeçalho do plano, "válido em {data}", cita a versão do plano, sem receitas completas |
| Custo de geração | quota 1/tipo/mês + geração fora da request (job), como o relatório |
| Divergência de dados (PDF atualizado?) | Snapshot mostrado no próprio PDF; data de geração; aviso no chat no envio |