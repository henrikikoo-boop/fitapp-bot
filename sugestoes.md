Validação do plano
Veredito: aprovado com ajustes importantes.

O plano está tecnicamente maduro e aproveita bem o que já existe. As melhores decisões são:

Remover diretamente o B2B2C, já que não há usuários reais;

Reaproveitar quotas, reservas, deduplicação e registro de custos;

Manter TypeScript em vez de introduzir Python;

Transformar cálculos determinísticos em ferramentas;

Separar estratégia, aderência e assinatura;

Medir custo por resultado válido;

Tratar fotos de refeição como análise temporária;

Criar eventos e métricas de aderência.

Porém, ele está mais forte em infraestrutura, banco e alimentação do que na experiência conversacional completa. O risco é passar cerca de 20 semanas na “Fase 1” e, ao final, ter uma fundação excelente sem ter validado o principal:

O usuário realmente conversa com o Cadia, recebe ajuda prática e continua usando?

Eu alteraria quatro aspectos macro:

Antecipar o loop conversacional;

Tornar dieta e treino estratégias equivalentes;

Não fixar modelos de IA no schema ou no plano;

Corrigir algumas inconsistências de quotas, fotos e cache.

1. Principal ausência: camada de ações conversacionais
O Cadia não deve funcionar apenas por comandos ou fluxos rígidos. O usuário precisa poder escrever naturalmente:

“Não consigo fazer esse exercício.”

“Minha academia não tem máquina.”

“Hoje só tenho 30 minutos.”

“Posso trocar o arroz por batata?”

“Quero comer pizza à noite.”

“Não treinei ontem; faço hoje?”

“Estou sentindo dor no joelho.”

“Não tenho o alimento do lanche.”

“Essa refeição ficou dentro da meta?”

“Vou viajar por três dias.”

“Perdi o ritmo essa semana.”

Para isso, inclua uma camada formal de ações conversacionais.

ts
type ConversationAction =
  | 'record_meal'
  | 'analyze_meal'
  | 'replace_food'
  | 'simulate_food'
  | 'check_daily_macros'
  | 'record_workout'
  | 'replace_exercise'
  | 'adapt_workout_session'
  | 'reschedule_workout'
  | 'record_weight'
  | 'record_measurement'
  | 'report_barrier'
  | 'explain_progress'
  | 'adjust_reminder'
  | 'pause_strategy'
  | 'resume_strategy'
  | 'request_help'
  | 'unknown';
A LLM identifica a intenção e extrai os parâmetros. Depois, um caso de uso determinístico executa a ação.

text
Mensagem livre
    ↓
Classificação da ação
    ↓
Extração estruturada dos parâmetros
    ↓
Validação de segurança e entitlement
    ↓
Tool/caso de uso determinístico
    ↓
Confirmação, quando necessária
    ↓
Execução
    ↓
Resposta conversacional
Exemplo:

json
{
  "action": "replace_exercise",
  "confidence": 0.94,
  "parameters": {
    "currentExercise": "agachamento livre",
    "reason": "discomfort",
    "availableEquipment": ["leg press", "halteres"]
  },
  "requiresConfirmation": true
}
2. Criar uma matriz de risco das ações
Nem toda ação conversacional deve ter o mesmo nível de liberdade.

Nível 1 — Registro direto
Pode executar imediatamente:

Registrar refeição;

Registrar peso;

Registrar treino concluído;

Registrar barreira;

Alterar lembrete;

Consultar saldo;

Consultar histórico.

Nível 2 — Simulação
Calcula, mas não altera a estratégia:

“Como ficaria se eu comesse pizza?”

“Quanto faltaria de proteína?”

“Posso substituir arroz por batata?”

“Como ficaria o treino se eu tivesse 30 minutos?”

Nível 3 — Alteração reversível
Exige confirmação:

Trocar alimento;

Trocar exercício;

Mudar horário;

Reorganizar refeições;

Reagendar treino;

Escolher alternativa existente.

Nível 4 — Alteração estratégica
Requer validação mais forte:

Alterar calorias;

Modificar macros;

Alterar volume semanal;

Aumentar frequência de treino;

Mudar objetivo;

Modificar progressão.

Nível 5 — Fora do escopo ou sensível
Não deve alterar estratégia automaticamente:

Dor aguda;

Lesão;

Sintomas;

Compulsão;

Restrição extrema;

Uso de medicamentos;

Condição clínica;

Solicitação de diagnóstico;

Gestação;

Transtorno alimentar.

ts
type ActionRiskLevel =
  | 'record'
  | 'simulation'
  | 'reversible_change'
  | 'strategic_change'
  | 'restricted';
Essa classificação deve entrar antes do AiGateway, não ficar apenas no prompt.

3. Dieta e treino devem usar o mesmo conceito de estratégia
O plano trata bem alimentação, mas treino ainda aparece como recurso secundário. Isso criará inconsistência no produto.

A estrutura deve ser simétrica:

ts
type StrategyKind =
  | 'nutrition'
  | 'training'
  | 'habits';
Cada estratégia deve ter:

Origem;

Versão;

Status;

Objetivo;

Regras;

Restrições;

Histórico de alterações;

Data de revisão;

Alterações permitidas;

Entitlements relacionados.

ts
interface ActiveStrategy {
  id: string;
  studentId: string;
  kind: StrategyKind;

  source:
    | 'user_defined'
    | 'imported_professional'
    | 'imported_other'
    | 'cadia_assisted';

  status:
    | 'draft'
    | 'active'
    | 'paused'
    | 'archived';

  version: number;
  content: NutritionStrategy | TrainingStrategy | HabitStrategy;

  startsAt: string;
  reviewAt: string | null;
}
Isso permite tratar:

Troca de alimento;

Troca de exercício;

Redução de duração;

Mudança de horário;

Alternativas de equipamento;

Importação de dieta;

Importação de treino;

como variações do mesmo problema: adaptar a execução de uma estratégia ativa.

4. Adicionar catálogo estruturado de exercícios
A troca de exercício não deve ser decidida apenas pela LLM.

Crie um catálogo interno:

ts
interface ExerciseDefinition {
  id: string;
  name: string;
  aliases: string[];

  movementPattern:
    | 'squat'
    | 'hinge'
    | 'horizontal_push'
    | 'vertical_push'
    | 'horizontal_pull'
    | 'vertical_pull'
    | 'lunge'
    | 'carry'
    | 'core'
    | 'cardio'
    | 'mobility';

  primaryMuscles: string[];
  secondaryMuscles: string[];

  equipment: string[];
  difficulty: 'beginner' | 'intermediate' | 'advanced';

  unilateral: boolean;
  compound: boolean;

  contraindicationTags: string[];
  techniqueRequirements: string[];
  alternatives: string[];
}
A substituição deve considerar, nesta ordem:

Padrão de movimento;

Objetivo do exercício;

Grupo muscular;

Equipamentos disponíveis;

Nível do usuário;

Técnica necessária;

Séries, repetições e descanso;

Razão da troca;

Restrições declaradas;

Segurança.

Tool sugerida
ts
interface FindExerciseReplacementsInput {
  exerciseId: string;
  reason:
    | 'equipment_unavailable'
    | 'preference'
    | 'difficulty'
    | 'time'
    | 'discomfort'
    | 'other';

  availableEquipment: string[];
  experienceLevel: string;
  restrictions: string[];
  maximumResults?: number;
}
ts
interface ExerciseReplacement {
  exerciseId: string;
  compatibilityScore: number;
  reasons: string[];
  warnings: string[];
  suggestedPrescriptionAdjustment: {
    sets: number | null;
    repetitions: string | null;
    restSeconds: number | null;
    loadGuidance: string | null;
  };
}
A LLM pode interpretar o pedido e explicar a opção. A escolha dos candidatos deve vir de regras e dados estruturados.

5. Diferenciar motivo da troca do exercício
A mesma frase “quero trocar o agachamento” pode representar situações completamente diferentes.

Falta de equipamento
Pode sugerir alternativas equivalentes:

“Minha academia não tem hack squat.”

Preferência
Pode permitir troca após confirmação:

“Não gosto de passada.”

Dificuldade técnica
Pode sugerir regressão:

“Não consigo manter a postura.”

Falta de tempo
Pode adaptar a sessão, não necessariamente trocar só um exercício:

“Tenho apenas 25 minutos hoje.”

Desconforto ou dor
Não deve fazer substituição automática sem triagem mínima:

“Meu joelho dói quando agacho.”

Nesse caso:

text
Desconforto/dor relatada
       ↓
Perguntas mínimas de segurança
       ↓
Registrar evento
       ↓
Suspender orientação potencialmente problemática
       ↓
Recomendar avaliação quando aplicável
O sistema não deve tentar inferir lesão nem afirmar que um exercício alternativo é seguro.

6. Adicionar “modo sessão” para treino
Além da troca de exercícios, falta uma experiência de execução do treino.

Antes do treino
Qual treino está previsto?

Quanto tempo o usuário tem?

Quais equipamentos estão disponíveis?

Existe alguma limitação naquele dia?

Como está energia/disposição?

Durante
Exercício atual;

Séries concluídas;

Carga;

Repetições;

Percepção de esforço;

Troca de exercício;

Observações.

Depois
Treino concluído;

Duração;

Dificuldade;

Exercícios pulados;

Desconfortos;

Próximo treino;

Adesão à sessão.

ts
interface WorkoutSession {
  id: string;
  studentId: string;
  strategyId: string;
  workoutId: string;

  status:
    | 'planned'
    | 'started'
    | 'completed'
    | 'partial'
    | 'skipped';

  plannedFor: string;
  startedAt: string | null;
  completedAt: string | null;

  availableMinutes: number | null;
  durationMinutes: number | null;
  perceivedEffort: number | null;
  notes: string | null;
}
ts
interface ExercisePerformance {
  workoutSessionId: string;
  exerciseId: string;
  sourceExerciseId: string | null;

  status:
    | 'completed'
    | 'partial'
    | 'replaced'
    | 'skipped';

  sets: {
    repetitions: number | null;
    loadKg: number | null;
    perceivedEffort: number | null;
  }[];

  replacementReason: string | null;
  discomfortReported: boolean;
}
7. Adicionar adaptação pontual da sessão
Uma funcionalidade especialmente útil seria:

“Hoje tenho apenas 30 minutos.”

Isso não deveria alterar permanentemente a estratégia. Deve criar uma variante da sessão do dia.

ts
interface AdaptWorkoutSessionInput {
  workoutId: string;
  availableMinutes: number;
  availableEquipment: string[];
  energyLevel: number | null;
  restrictionsReportedToday: string[];
}
O algoritmo pode priorizar:

Exercícios principais;

Padrões de movimento essenciais;

Redução de acessórios;

Superséries compatíveis;

Redução controlada de séries;

Manutenção do objetivo da sessão.

A versão adaptada deve registrar:

ts
type AdaptationScope =
  | 'single_session'
  | 'current_week'
  | 'permanent_strategy';
A opção padrão deve ser single_session. Não transforme um dia corrido em alteração permanente do treino.

8. Adicionar tools conversacionais de treino
Além de getDailyMacroBudget, eu criaria:

ts
getTodayWorkout(studentId, date)
ts
findExerciseReplacements(
  exerciseId,
  reason,
  availableEquipment,
  restrictions,
)
ts
simulateWorkoutReplacement(
  workoutId,
  currentExerciseId,
  candidateExerciseId,
)
ts
adaptWorkoutToTime(
  workoutId,
  availableMinutes,
  availableEquipment,
)
ts
recordExerciseSet(
  workoutSessionId,
  exerciseId,
  repetitions,
  loadKg,
  perceivedEffort,
)
ts
completeWorkoutSession(
  workoutSessionId,
  perceivedEffort,
  notes,
)
ts
calculateTrainingAdherence(
  studentId,
  dateRange,
)
ts
getExerciseHistory(
  studentId,
  exerciseId,
)
Regra arquitetural
A LLM:

Interpreta;

Escolhe a tool;

Extrai argumentos;

Explica o resultado.

A tool:

Consulta;

Calcula;

Valida;

Persiste;

Versiona;

Aplica idempotência.

9. Criar propostas antes de aplicar mudanças
Para dieta e treino, eu usaria o padrão:

text
Pedido
  ↓
Simulação
  ↓
Proposta de alteração
  ↓
Confirmação
  ↓
Aplicação
  ↓
Evento + versão
ts
interface StrategyChangeProposal {
  id: string;
  studentId: string;
  strategyId: string;

  kind:
    | 'food_replacement'
    | 'exercise_replacement'
    | 'schedule_change'
    | 'session_adaptation'
    | 'macro_change'
    | 'training_volume_change';

  riskLevel: ActionRiskLevel;

  before: unknown;
  after: unknown;

  reason: string;
  explanation: string;
  warnings: string[];

  status:
    | 'proposed'
    | 'confirmed'
    | 'applied'
    | 'rejected'
    | 'expired';

  expiresAt: string;
}
Isso evita a alteração silenciosa e cria rastreabilidade.

Para ações simples e temporárias, a confirmação pode ocorrer em uma mensagem:

“Posso trocar o leg press por agachamento goblet somente no treino de hoje, mantendo três séries de 10–12 repetições. Confirmar?”

10. Eventos novos necessários
Acrescente ao domain_events:

text
conversation.action_detected
conversation.action_failed
conversation.clarification_requested

strategy.change_proposed
strategy.change_confirmed
strategy.change_rejected
strategy.change_applied

nutrition.food_replacement_simulated
nutrition.food_replacement_applied
nutrition.daily_budget_calculated

workout.session_started
workout.session_adapted
workout.session_completed
workout.session_skipped

workout.exercise_replacement_requested
workout.exercise_replacement_proposed
workout.exercise_replacement_applied
workout.exercise_skipped

safety.discomfort_reported
safety.action_restricted
Esses eventos alimentarão:

Aderência;

Relatórios;

Métricas;

Painel;

Assistente de bugs;

Melhoria dos prompts;

Avaliação de funcionalidades.

11. Ajustes necessários nas quotas
A estrutura de quota está boa, mas eu evitaria associar toda conversa a uma contagem visível de “interações com IA”. Isso incentiva o produto a negar ajuda justamente onde deveria criar valor.

Melhor divisão
Quotas explícitas
Fotos de refeição;

Avaliações corporais;

Minutos de áudio;

Importações;

Relatórios avançados;

Gerações iniciais de estratégia.

Fair use interno
Conversa textual;

Trocas de alimento;

Trocas de exercício;

Consultas de saldo;

Explicações.

O usuário não deveria pensar:

“Não vou perguntar se posso trocar o exercício porque vou gastar um crédito.”

A conversa textual é barata. O custo maior vem de visão, mídia, processamento pesado e eventualmente canal.

Capability por plano
Eu revisaria:

text
conversational_macro_advisor = Plus only
Isso cria uma separação artificial demais. A conversa sobre execução é o núcleo do produto e deveria existir desde o Essencial.

Sugestão:

Recurso	Gratuito	Essencial	Plus
Check-in guiado	Sim	Sim	Sim
Consulta de saldo	Limitada	Sim	Sim
Troca de alimento	Simples	Sim	Avançada
Troca de exercício	Simples	Sim	Avançada
Adaptação por tempo	Não	Limitada	Sim
Simulações hipotéticas	Limitadas	Sim	Sim
Ajuste estratégico	Não	Limitado	Ampliado
Importação	Não	Texto	PDF/imagem
Foto de refeição	3	~90	Cota maior
Relatório avançado	Não	Mensal	Completo
O Plus pode diferenciar-se por profundidade, memória e frequência — não por ser o único plano em que o usuário consegue conversar naturalmente.

12. Problema no soft-cap de fotos
O plano diz:

Acima do teto, a foto continua sendo aceita e analisada por modelo econômico.

A ideia é boa para UX, mas possui três problemas:

O usuário pode interpretar o plano como ilimitado;

O custo continua sem limite absoluto;

A qualidade muda sem ficar claro.

Eu criaria três faixas:

text
0–80% da franquia
→ modelo padrão

80–100%
→ modelo econômico validado + aviso de consumo

100–120%
→ modelo econômico + fair use

Acima de 120%
→ registro manual assistido ou pacote adicional
Nunca mantenha uma chamada de visão ilimitada sem teto absoluto.

Importante: a alternativa depois do limite não precisa ser “foto salva sem IA”. Pode ser um fluxo de identificação manual:

“Você atingiu a franquia de análises visuais. Diga o que havia no prato e a quantidade aproximada para continuar o registro.”

A foto sem análise realmente tem pouco valor. O registro textual assistido, porém, continua útil.

13. Corrigir inconsistência do documento sobre fotos
Na seção 6 aparece:

“confirmação de foto do plano Essencial nunca chama IA”

Mas as seções 2.6 e 3 dizem:

“toda foto de refeição passa por análise de IA”.

Isso precisa ser corrigido antes da execução.

A regra recomendada é:

text
Foto de refeição
→ sempre usa visão enquanto houver franquia/fair use

Foto de progresso
→ não usa IA por padrão

Avaliação corporal
→ usa visão somente quando o recurso for solicitado

Foto de documento/plano
→ usa OCR/visão para extração e exige confirmação
São quatro produtos de mídia diferentes e não devem compartilhar a mesma política.

14. Não persistiria students.tier sem necessidade comprovada
O plano propõe:

students.tier denormalizado, sincronizado por trigger/job.

Isso introduz duas fontes:

billing_entitlements;

students.tier.

Para a escala inicial, eu evitaria. Uma consulta indexada ou uma view pode resolver.

Alternativas:

sql
create view student_current_access as ...
Ou um repositório que carregue em uma única consulta:

ts
getStudentAccessContext(studentId)
Se a medição demonstrar que o join é realmente um gargalo, denormalize depois. Caso decida denormalizar, use trigger transacional — não job assíncrono — para evitar períodos de inconsistência.

15. Não fixe os nomes dos modelos no roadmap
O plano não deve dizer permanentemente:

text
DeepSeek V4 Flash = texto
GPT-5.6 Luna = visão
O DeepSeek V4 Flash existe no OpenRouter e é apresentado como modelo de alto throughput, com suporte a raciocínio e contexto amplo. Mas o OpenRouter pode atender o mesmo modelo por provedores diferentes, com variação de preço, latência e precisão de tools. (OPENROUTER)

Transforme isso em:

text
Tier econômico validado
Tier qualidade validado
Tier visão validado
Tier fallback validado
E mantenha a seleção em configuração:

ts
const MODEL_ROUTES = {
  conversation_action: {
    preset: 'cadia-conversation-v3',
  },
  meal_photo: {
    preset: 'cadia-meal-vision-v2',
  },
  weekly_review: {
    preset: 'cadia-weekly-review-v4',
  },
};
Cada preset determina:

Modelo;

Provedores permitidos;

Fallback;

Timeout;

Custo máximo;

Schema;

Prompt;

Política de retenção;

Cache;

Reasoning.

O OpenRouter permite restringir provedores, exigir suporte aos parâmetros usados e controlar políticas de coleta ou ZDR. Isso é especialmente importante porque o Cadia processará dados de saúde, alimentação, fotos e rotina. (OPENROUTER)

16. Ajustar structured outputs
Para todas as ações conversacionais, use JSON Schema estrito:

ts
const ConversationActionSchema = z.discriminatedUnion('action', [
  ReplaceFoodActionSchema,
  ReplaceExerciseActionSchema,
  AdaptWorkoutActionSchema,
  RecordMealActionSchema,
  RecordWeightActionSchema,
]);
Na requisição ao OpenRouter:

ts
provider: {
  require_parameters: true,
  data_collection: 'deny',
  allow_fallbacks: true,
},
response_format: {
  type: 'json_schema',
  json_schema: {
    name: 'conversation_action',
    strict: true,
    schema,
  },
},
O require_parameters: true é importante para impedir roteamento para um endpoint que ignore response_format ou parâmetros necessários. (OPENROUTER)

Não confie somente na LLM
Depois da resposta:

Validar com Zod;

Conferir se os IDs pertencem ao usuário;

Verificar entitlement;

Avaliar risco;

Confirmar alteração;

Executar idempotentemente.

17. Ajustar a estratégia de cache
O plano mistura quatro mecanismos diferentes. Recomendo documentá-los separadamente.

Cache de idempotência
Evita cobrar duas vezes pela mesma operação:

text
operationId + feature + mediaHash
Cache de mídia
Evita analisar novamente o mesmo arquivo:

text
sha256 + promptVersion + modelRouteVersion
Prompt caching
Economiza contexto repetido e pode usar sticky routing por sessão no OpenRouter. Um session_id estável por conversa ajuda a manter a mesma rota e aproveitar o cache de prompt. (OPENROUTER)

Response caching
O OpenRouter também oferece cache de respostas idênticas, mas está em beta. Um hit não gera cobrança; contudo, solicitações idênticas simultâneas ainda podem resultar em dois misses pagos porque não existe coalescência automática. Além disso, o recurso não está disponível quando ZDR em nível de conta está ativo. (OPENROUTER)

Para o Cadia:

Pode usar response cache
Avaliações automatizadas;

Testes;

Perguntas gerais;

Classificações não personalizadas;

Reprocessamentos idênticos.

Evitar
Contexto pessoal;

Dados de saúde;

Fotos;

Estratégia ativa;

Respostas com estado mutável.

Request coalescing local
Como chamadas simultâneas idênticas podem ser cobradas duas vezes, mantenha um lock local/Redis:

text
ai-lock:{feature}:{requestHash}
O primeiro processo chama a IA; os demais aguardam o resultado.

18. Reordenar os sprints
A maior alteração que proponho é não gastar dez sprints consecutivos só em fundação.

Nova ordem recomendada
Sprint 0 — Correções e decisões
Manter como está:

Node;

DLQ;

Fallback WhatsApp;

Aprovações destrutivas;

Feature flags;

Baseline de testes.

Sprint 1 — Remoção profissional e schema B2C
Antecipar a remoção do domínio obsoleto.

Remover coach;

Simplificar billing;

Criar tiers;

Ajustar quotas;

Preservar histórico de migrations.

Sprint 2 — Divisão do roteador e domínio de estratégias
Nutrition;

Training;

Habits;

Origem da estratégia;

Versionamento;

Propostas de alteração.

Sprint 3 — Ações conversacionais mínimas
Entregar verticalmente:

Registrar peso;

Registrar refeição em texto;

Consultar saldo;

Trocar alimento;

Consultar treino;

Trocar exercício;

Registrar barreira.

Esse sprint deve produzir uma primeira experiência utilizável.

Sprint 4 — Loop diário
Check-in progressivo;

Barreiras;

Feedback;

Retomada;

Eventos de aderência;

Primeiras métricas.

Sprint 5 — Gateway de IA e avaliação
Model routes;

Structured outputs;

Custos;

Fallback;

Privacidade;

Dataset inicial;

Prompt versioning.

O gateway pode começar antes, mas não precisa estar “perfeito” para testar o loop com usuários internos.

Sprint 6 — Foto de refeição e tabela nutricional
Visão;

TACO;

Confirmação de alimentos e porções;

Faixas de incerteza;

Hash;

Descarte da imagem;

Custo real.

Sprint 7 — Treino conversacional
Catálogo;

Modo sessão;

Trocas;

Adaptação por tempo;

Registro de séries;

Segurança para desconforto/dor.

Sprint 8 — Resumo semanal
Métricas diárias/semanais;

Detecção de padrões;

Compromisso;

Comparação;

Recuperação após falha.

Sprint 9 — Importação de estratégia
Texto;

PDF;

Imagem;

Dieta;

Treino;

Confirmação;

Versionamento.

Sprint 10 — Monetização e trial
Entitlements;

Trial de 14 dias;

Soft cap;

Hard cap;

Upgrade;

Taxas e custos;

Métricas de conversão.

Sprint 11 — Relatórios e evolução
Peso;

Composição corporal;

Medidas;

Aderência;

Treinos;

Relatório PDF.

Sprint 12 — Admin e observabilidade ampliada
Admin API;

Custos;

Filas;

Auditoria;

Feedback;

Tracing.

Fastify 5, migração Drizzle e HTTP client devem acompanhar os sprints como trabalho técnico controlado, sem bloquear por meses a validação da experiência.

19. Novos critérios de aceite de produto
Acrescente aos critérios técnicos:

Conversação
≥95% das mensagens de teste classificadas na ação correta;

≥99% de outputs válidos no schema;

Alterações nunca são aplicadas sem confirmação quando exigida;

Nenhuma tool recebe ID fora do escopo do usuário;

Mensagens ambíguas geram no máximo uma pergunta de esclarecimento;

Ações simples não exigem LLM quando uma regra resolve.

Alimentação
Troca de alimento preserva unidade e contexto;

O saldo considera registros confirmados;

Estimativas visuais apresentam faixa e incerteza;

A foto nunca é descrita como medição exata;

Mudanças estratégicas criam versão.

Treino
Troca preserva o objetivo principal do exercício;

Equipamento disponível é considerado;

Adaptação pontual não altera permanentemente o treino;

Dor/desconforto bloqueia substituição automática;

Séries registradas são idempotentes;

O usuário pode desfazer uma troca;

Toda mudança gera evento.

20. Funcionalidades conversacionais que eu colocaria no MVP
Alimentação
Registrar refeição por texto, áudio ou foto;

Perguntar quanto falta da meta;

Simular um alimento;

Trocar um alimento;

Consultar refeição planejada;

Registrar barreira;

Consultar o resumo do dia.

Treino
Consultar treino do dia;

Iniciar treino;

Registrar exercício concluído;

Registrar carga e repetições;

Trocar exercício por falta de equipamento;

Adaptar treino por tempo disponível;

Pular exercício;

Concluir treino;

Registrar dificuldade ou desconforto.

Acompanhamento
Registrar peso;

Informar dificuldade;

Ajustar lembrete;

Pausar rotina;

Retomar;

Ver progresso;

Perguntar por que uma tendência mudou.

Isso é suficiente para validar a promessa principal sem transformar o MVP em uma plataforma completa de prescrição.

Veredito final
O plano deve ser mantido como base, com estas mudanças obrigatórias:

Adicionar uma camada formal de ações conversacionais;

Tratar treino e alimentação como estratégias equivalentes;

Criar catálogo e motor determinístico de substituição de exercícios;

Criar modo de sessão e adaptação pontual do treino;

Permitir conversação básica no Essencial, não apenas no Plus;

Adicionar hard cap sobre visão, além do soft cap;

Corrigir a contradição sobre fotos com e sem IA;

Evitar students.tier denormalizado inicialmente;

Tratar nomes de modelos como candidatos configuráveis;

Antecipar o loop de produto e reduzir o bloco de dez sprints puramente fundacionais.

A tese arquitetural permanece correta:

A LLM entende a conversa; ferramentas determinísticas calculam, validam e executam.

E a tese de produto deve ser ampliada:

O Cadia não apenas registra dieta e treino: ele ajuda o usuário a adaptar sua estratégia à vida real sem perder o histórico, o contexto e a segurança.