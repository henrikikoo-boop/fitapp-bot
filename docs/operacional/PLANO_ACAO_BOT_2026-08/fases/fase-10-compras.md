# Fase 10 — Lista de compras (`/compras`)


Uma das features mais pedidas. **Fonte:** plano de dieta **ativo**
(`repos/plans.ts`, `kind='diet'`) → `meals[].items[]` (`food`, `qty`,
`unit`) — dados já estruturados do aluno, sem receitas intermediárias.
A geração é **agregação determinística, sem chamada de IA**: resposta
imediata e custo zero de tokens.

| Tarefa | Critério de aceite |
|---|---|
| 10.1. Agregador em `domain/shopping-list.ts`: normalizar item (lowercase, sem acento) e somar quantidades **por unidade** nos slots do dia | "arroz 100 g" + "arroz 80 g" = "arroz 180 g"; unidades diferentes ("1 un." vs "50 g") não se misturam |
| 10.2. Classificação por setor do mercado: match no catálogo TBCA (`repos/food-composition.ts`) com fallback por palavra-chave (hortifrúti, carnes/ovos, laticínios, grãos/cereais, padaria, temperos, bebidas, congelados, outros) | 100% dos itens classificados (fallback "outros" cobre o resto) |
| 10.3. Multiplicador por período — botões **1 / 3 / 7 dias**; saída em blocos por setor, uma mensagem por grupo (até 4 mensagens; Telegram 4096 chars) | Lista legível em Telegram e WhatsApp |
| 10.4. Entrada: comando `/compras` + `📋 Plano → [🛒 Lista de compras]`; fluxo inteiro por botão (período → gerar) | 100% via botão, nada digitado |
| 10.5. Travas (mesmo espírito da Fase C): cabeçalho "Gerada em {data} • Plano v{versão} • {período} dia(s)"; aviso "a lista reflete o plano na data de geração — mudanças feitas no chat não aparecem nela"; quota sugerida **1×/dia** (padrão de `billing/photo-soft-cap.ts`; como custo é ~0, pode ser liberal — alinhar com o dono) | 2ª geração no dia → "próxima lista em {data}" |
| 10.6. Sem dieta ativa (ou IA bloqueada): mensagem educativa + botão "Criar minha dieta" (mesma navegação do `/gerar`) | Fluxo sem beco sem saída |
| 10.7. Métricas `shopping_list_generated_total` / `shopping_list_quota_hit_total` (sem PII) | Contadores no painel |

**Fora de escopo agora:** preços de mercado (nenhuma fonte confiável
disponível), "melhor preço entre mercados", check-off interativo na
conversa, ingestão por foto da despensa, sincronização com apps
externos de lista.

**Esforço:** S–M (2–3 dias). **Dependências:** plano de dieta ativo
(existe desde a Etapa 8 — nenhuma dependência das Fases B/C); roda bem
depois da 8.1 (leitura de estado única) e pode dividir a semana com a
Fase 7 (inline).