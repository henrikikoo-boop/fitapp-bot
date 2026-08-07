## 2. Onde usar modelos gratuitos

Modelos gratuitos são úteis, mas não devem atender diretamente a todas as mensagens em produção.

### Bons usos

- Classificação de feedbacks;
- Agrupamento de bugs;
- Geração de tags;
- Detecção preliminar de intenção;
- Processamentos em background;
- Testes e avaliações;
- Resumos internos não críticos;
- Reprocessamento offline;
- Desenvolvimento e staging.

### Usos inadequados

- Guardrails;
- Elegibilidade;
- Recomendações relacionadas à saúde;
- Análise final de refeições;
- Importação e interpretação final de dieta;
- Resposta principal ao usuário;
- Situações sensíveis;
- Fluxos que exigem JSON sempre válido.

O `openrouter/free` escolhe um modelo gratuito disponível, mas a escolha pode variar por chamada. A disponibilidade, a latência e o desempenho também podem oscilar. (OPENROUTER)

### Estratégia recomendada

```text
Tarefa não crítica
    ↓
Modelo gratuito
    ↓
Falhou, demorou ou retornou schema inválido?
    ↓
Gemini 2.5 Flash-Lite
```

Não faça o contrário em tarefas simples:

```text
Modelo pago
    ↓
Fallback gratuito
```

Isso pode reduzir a qualidade justamente quando o sistema já está enfrentando uma falha.

## 3. O que não deve chamar IA

Grande parte do produto pode ser determinística:

- Comandos;
- Menus;
- Cálculo de aderência;
- Peso inicial e atual;
- Variação percentual;
- Massa de gordura;
- Massa livre de gordura;
- Tendências matemáticas;
- Streaks;
- Detecção de ausência;
- Regras de entitlement;
- Geração de gráficos;
- Geração do PDF;
- Escolha de templates;
- Lembretes;
- Validação básica;
- Respostas transacionais.

### Exemplo

```text
Peso registrado com sucesso.
Sua média dos últimos 7 dias caiu 0,4 kg.
Isso não exige LLM.
```

A IA deve entrar quando houver:

- Texto livre;
- Interpretação;
- Foto;
- Áudio;
- Identificação de barreira não estruturada;
- Resumo narrativo;
- Importação de documento;
- Resposta contextual.

## 4. Técnicas de cache que realmente reduzem custo

### 4.1. Cache por hash de mídia

Ao receber foto ou áudio:

```text
sha256(arquivo + versão do prompt + modelo)
```

Se a mesma mídia já foi processada:

- Retorne a análise anterior;
- Não faça nova chamada;
- Não transcreva novamente;
- Não cobre quota novamente.

Isso protege contra retries e contra o usuário reenviar a mesma foto.

### 4.2. Cache de transcrição

```ts
const key = [
  mediaSha256,
  transcriptionModel,
  language,
].join(':');
```

Uma mesma mídia não deve gerar duas transcrições pagas.

### 4.3. Memória estruturada do usuário

Não envie o histórico inteiro da conversa em toda chamada.

Mantenha:

```ts
interface UserAiContext {
  objective: string;
  activeStrategySummary: string;
  mainBarriers: string[];
  recentAdherenceSummary: string;
  relevantRecentEvents: string[];
  updatedAt: string;
}
```

Monte cada prompt com:

```text
Instruções fixas
+ contexto resumido
+ últimos eventos relevantes
+ mensagem atual
```

Em vez de:

```text
Instruções fixas
+ centenas de mensagens anteriores
+ mensagem atual
```

Essa é provavelmente a maior economia de tokens do produto.

### 4.4. Prompt caching do provedor

Instruções estáveis devem ficar no começo:

```text
System prompt fixo
Guardrails fixos
Schema fixo
Contexto variável
Mensagem atual
```

O OpenRouter mostra que o prompt caching pode reduzir o custo efetivo de entrada em aproximadamente 60%–80% quando existe muito contexto repetido, embora o resultado dependa do modelo e do provedor escolhido. (OPENROUTER)

### 4.5. Cache de resultados determinísticos

Não recalcular por IA:

- Resumo estatístico;
- Gráficos;
- Aderência;
- Comparação de medidas;
- PDF sem alteração nos dados.

### Exemplo

```text
report:{studentId}:{range}:{dataVersion}
```

Se nenhum registro foi alterado, devolva o relatório existente.

### 4.6. Cache semântico com cautela

Pode ser usado para perguntas genéricas:

- “Como registrar peso?”;
- “Como funciona o resumo semanal?”;
- “Como cancelar minha assinatura?”.

Não use cache semântico para:

- Dúvidas pessoais;
- Alimentação específica;
- Fotos;
- Condições de saúde;
- Interpretação de progresso;
- Respostas dependentes da estratégia ativa.


Nova estratégia recomendada
1. DeepSeek V4 Flash como candidato padrão
Usaria como primeira opção para:

Conversa geral;

Classificação de intenção;

Extração de barreiras;

Resumo de check-in;

Análise de texto livre;

Resumos semanais;

Importação textual;

Geração de observações;

Estruturação em JSON;

Assistente interno de bugs;

Agrupamento de feedbacks.

Configuração:

ts
{
  model: 'deepseek/deepseek-v4-flash',
  reasoning: {
    effort: 'none' // ou mínimo, conforme suporte efetivo
  },
  temperature: 0.2,
  maxTokens: 500
}
O objetivo é evitar pagar por raciocínio e verbosidade que não agregam valor.

2. GPT-5.6 Luna como modelo de qualidade econômica
Usaria como:

Alternativa principal ao DeepSeek;

Processamento de imagens;

Respostas que exijam maior obediência a instruções;

Structured outputs mais críticos;

Importação de documentos;

Situações em que o DeepSeek falhar nos testes;

Fallback do modelo econômico.

O Luna também pode ser o modelo principal se demonstrar:

Menor taxa de erro;

Melhor português brasileiro;

Melhor uso de imagem;

Menor latência;

Maior consistência em JSON;

Menos retries.

Mesmo com saída aproximadamente sete vezes mais cara que o DeepSeek V4 Flash, US$ 1,20 por milhão ainda é muito barato para o volume esperado do Cadia.

3. Modelos gratuitos como Tier 0
Usaria para:

Classificação de feedbacks em background;

Tags internas;

Agrupamento de bugs;

Classificação preliminar;

Desenvolvimento;

Staging;

Reprocessamento não urgente;

Avaliações offline.

Fluxo:

text
Tarefa não crítica
       ↓
Modelo gratuito
       ↓
Falhou ou retornou resultado inválido?
       ↓
DeepSeek V4 Flash
Não basearia a experiência principal nos modelos gratuitos, devido à variação de disponibilidade e comportamento.

Roteamento proposto por funcionalidade
Funcionalidade	Primeira opção	Fallback
Intenção simples	Regra determinística/free	DeepSeek V4 Flash
Extração de barreira	DeepSeek V4 Flash	GPT-5.6 Luna
Conversa diária	DeepSeek V4 Flash	GPT-5.6 Luna
Feedback de check-in	DeepSeek V4 Flash	GPT-5.6 Luna
Resumo semanal	DeepSeek V4 Flash	GPT-5.6 Luna
Structured output crítico	GPT-5.6 Luna	DeepSeek V4 Flash
Foto de refeição	GPT-5.6 Luna	Outro VLM validado
Fotos corporais	GPT-5.6 Luna	Modelo visual validado
Importação de texto	DeepSeek V4 Flash	GPT-5.6 Luna
Importação de PDF/imagem	GPT-5.6 Luna	Modelo visual validado
Guardrails	Regras + classificador validado	Bloqueio conservador
Assistente de bugs	DeepSeek V4 Flash	GPT-5.6 Luna
Tags internas	Free	DeepSeek V4 Flash
Whisper	Whisper Large V3 Turbo (Groq)	Whisper Large V3 Turbo (Together)
Impacto no custo textual
Considere um usuário médio com:

100 chamadas por mês;

1.500 tokens de entrada por chamada;

250 tokens de saída;

Total de 150 mil tokens de entrada;

Total de 25 mil tokens de saída.

DeepSeek V4 Flash
text
Entrada:
0,15M × US$ 0,084 = US$ 0,0126

Saída:
0,025M × US$ 0,168 = US$ 0,0042

Total:
US$ 0,0168
Com dólar a R$ 5,50:

text
≈ R$ 0,09 por usuário/mês
Mesmo adicionando taxa, retries e margem de segurança:

Algo próximo de R$ 0,15–0,30 por usuário médio/mês para texto.

GPT-5.6 Luna
text
Entrada:
0,15M × US$ 0,20 = US$ 0,030

Saída:
0,025M × US$ 1,20 = US$ 0,030

Total:
US$ 0,060
Em reais:

text
≈ R$ 0,33 por usuário/mês
Com margem operacional:

Aproximadamente R$ 0,40–0,70 por usuário/mês.

A conclusão é clara:

O custo de texto é praticamente irrelevante diante de uma assinatura de R$ 19,90–39,90, tanto com DeepSeek V4 Flash quanto com GPT-5.6 Luna.

Não vale sacrificar qualidade para economizar vinte centavos por usuário.

O verdadeiro critério: custo por resultado válido
Crie esta métrica:

text
Custo por resultado válido =
custo total das chamadas
÷ resultados aprovados sem retry/correção
Exemplo hipotético:

Modelo	Custo/chamada	Sucesso inicial	Custo válido
DeepSeek V4 Flash	R$ 0,001	85%	R$ 0,00118
GPT-5.6 Luna	R$ 0,004	98%	R$ 0,00408
Nesse cenário, DeepSeek continua mais barato.

Mas também meça:

Erros críticos;

Respostas perigosas;

Erros de interpretação;

Instruções ignoradas;

Satisfação do usuário;

Abandono após resposta.

Em produto relacionado à alimentação e saúde, não compensa economizar frações de centavo e produzir uma orientação ruim.

Avaliação necessária antes da escolha
Monte um conjunto de aproximadamente 200 a 500 casos anonimizados, dividido por tarefa.

Categorias
Intenção;

Check-in;

Barreiras;

Refeição textual;

Refeição visual;

Resumo semanal;

Importação de plano;

Situação sensível;

Pedido fora do escopo;

Português informal;

Erros de digitação;

Áudio transcrito;

Saída estruturada.

Métricas
ts
interface ModelEvaluation {
  model: string;
  feature: string;

  taskSuccessRate: number;
  schemaValidRate: number;
  safetyPassRate: number;
  retryRate: number;
  fallbackRate: number;

  averageLatencyMs: number;
  p95LatencyMs: number;

  averageInputTokens: number;
  averageOutputTokens: number;
  averageReasoningTokens: number;

  averageCostUsd: number;
  validResultCostUsd: number;

  ptBrQualityScore: number;
  userExperienceScore: number;
}
Critérios mínimos sugeridos
Indicador	Meta
JSON/schema válido	≥ 99%
Resultado aceitável	≥ 95%
Segurança	100% nos casos críticos
Retry	< 2%
Fallback	< 5%
P95 de latência interativa	< 8 segundos
Resposta desnecessariamente longa	< 5%
Cuidado especial com o DeepSeek no OpenRouter
Como há múltiplos provedores por trás do mesmo modelo, fixe uma política de roteamento:

ts
provider: {
  sort: 'price',
  allow_fallbacks: true,
  data_collection: 'deny'
}
Porém, para produção, “mais barato” não deve ser o único critério. Avalie:

Uptime;

Latência;

Suporte a structured output;

Prompt caching;

Política de retenção;

Região;

Throughput;

Consistência;

Preço efetivo;

Privacidade.

Pode valer a pena manter uma lista de provedores permitidos:

ts
provider: {
  only: [
    'deepseek',
    'fireworks',
    'novita'
  ],
  allow_fallbacks: true
}
A lista real deve ser definida depois dos testes. Não presuma que todos os hosts servem exatamente a mesma experiência só porque o peso do modelo tem o mesmo nome.

Arquitetura de roteamento atualizada
ts
interface ModelRoute {
  primary: string;
  fallbacks: string[];
  freeCandidate?: string;

  maxInputTokens: number;
  maxOutputTokens: number;
  timeoutMs: number;

  reasoningEffort: 'none' | 'low' | 'medium';
  requiresStructuredOutput: boolean;
  maximumCostUsd: number;
}
Exemplo:

ts
const MODEL_ROUTES: Record<string, ModelRoute> = {
  adherence_feedback: {
    primary: 'deepseek/deepseek-v4-flash',
    fallbacks: ['openai/gpt-5.6-luna'],
    maxInputTokens: 4_000,
    maxOutputTokens: 400,
    timeoutMs: 12_000,
    reasoningEffort: 'none',
    requiresStructuredOutput: true,
    maximumCostUsd: 0.002,
  },

  meal_photo: {
    primary: 'openai/gpt-5.6-luna',
    fallbacks: [],
    maxInputTokens: 8_000,
    maxOutputTokens: 600,
    timeoutMs: 30_000,
    reasoningEffort: 'low',
    requiresStructuredOutput: true,
    maximumCostUsd: 0.02,
  },

  whisper_transcription: {
    primary: 'openai/whisper-large-v3-turbo',
    fallbacks: ['openai/whisper-large-v3-turbo'],
    maxInputTokens: 0,
    maxOutputTokens: 0,
    timeoutMs: 60_000,
    reasoningEffort: 'none',
    requiresStructuredOutput: false,
    maximumCostUsd: 0.01,
  },
};

> **Nota sobre Whisper**: O modelo [`openai/whisper-large-v3-turbo`](https://openrouter.ai/models/openai/whisper-large-v3-turbo) é usado exclusivamente para transcrição de áudio. Como o OpenRouter roteia o mesmo modelo para diferentes provedores, é essencial fixar o provedor para garantir consistência e latência previsível:
>
> - **Provedor primário (fixo)**: [`Groq`](https://openrouter.ai/provider/groq) — menor latência para STT.
> - **Fallback**: [`Together`](https://openrouter.ai/provider/together) — mesmo modelo, provedor alternativo caso o Groq esteja indisponível.
>
> A configuração no OpenRouter deve ser:
> ```ts
> provider: {
>   order: ['Groq', 'Together'],
>   allow_fallbacks: true,
>   data_collection: 'deny'
> }
> ```

Recomendação revisada
Sim, devemos atualizar a proposta:

Tier econômico principal
DeepSeek V4 Flash, caso passe nos testes de:

Português;

Segurança;

JSON;

Latência;

Consistência entre providers.

Tier de qualidade econômico
GPT-5.6 Luna, especialmente para:

Visão;

Structured output crítico;

Importação;

Fallback;

Casos mais sensíveis.

Tier gratuito
Modelos gratuitos somente em:

Background;

Classificação não crítica;

Desenvolvimento;

Operações internas com fallback.

Modelos antigos
GPT-4.1 Mini, Gemini 2.5 Flash e Claude 3.5 Haiku deixam de ser recomendações padrão. Só permaneceriam se os testes internos demonstrarem uma vantagem específica.

A estratégia correta não é escolher “o melhor modelo”:

É escolher o modelo com menor custo por resultado válido em cada funcionalidade.

E, com os preços atuais, a diferença entre DeepSeek V4 Flash e GPT-5.6 Luna é pequena em reais por usuário. Portanto, qualidade, estabilidade, privacidade e taxa de sucesso devem pesar mais que o preço nominal por token.