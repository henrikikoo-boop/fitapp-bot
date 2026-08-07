/**
 * OpenRouter Configuration for FitApp
 * 
 * Model Strategy:
 * - Default: DeepSeek V4 Flash - cheap and fast for simple queries
 * - Fallback: tencent/hy3-preview - only when the primary is unavailable
 */

export interface ModelConfig {
  /** Primary model for most operations */
  defaultModel: string;
  /** Fallback model for complex tasks */
  fallbackModel: string;
  /** Model for simple/quick responses */
  fastModel: string;
  /** Timeout for model requests (ms) */
  timeoutMs: number;
  /** Maximum retries on failure */
  maxRetries: number;
}

export interface ModelSelectionContext {
  /** Type of request */
  type: 'simple_query' | 'complex_analysis' | 'code_generation' | 'data_extraction';
  /** Estimated token count for prompt */
  estimatedTokens?: number;
  /** Priority level */
  priority: 'low' | 'normal' | 'high';
  /** Whether this is a time-sensitive request */
  isUrgent: boolean;
}

// Default configuration
const DEFAULT_CONFIG: ModelConfig = {
  defaultModel: 'deepseek/deepseek-v4-flash',
  fallbackModel: 'tencent/hy3-preview',
  fastModel: 'deepseek/deepseek-v4-flash',
  timeoutMs: 60_000,
  maxRetries: 2,
};

/**
 * Selects the appropriate model based on context
 * @param context - The context for model selection
 * @param config - Optional model configuration override
 * @returns The selected model name
 */
export function selectModel(
  context: ModelSelectionContext,
  config: ModelConfig = DEFAULT_CONFIG
): string {
  // For simple queries, always use fast model
  if (context.type === 'simple_query') {
    return config.fastModel;
  }

  // For urgent requests, use fast model
  if (context.isUrgent) {
    return config.fastModel;
  }

  // Complexidade e prioridade não trocam de modelo: o fallback só pode ser
  // acionado pelo cliente após uma falha real do Hy3.
  return config.defaultModel;
}

/**
 * Gets the model configuration
 * @returns ModelConfig
 */
export function getModelConfig(): ModelConfig {
  // Allow override via environment variable
  const defaultModel = 'deepseek/deepseek-v4-flash';
  const fallbackModel = 'tencent/hy3-preview';

  return {
    ...DEFAULT_CONFIG,
    defaultModel,
    fallbackModel,
  };
}

/**
 * Determines if we should retry with fallback model
 * @param error - The error that occurred
 * @param currentModel - The model that failed
 * @param config - Model configuration
 * @returns True if should retry with fallback
 */
export function shouldFallback(
  error: Error,
  currentModel: string,
  config: ModelConfig = DEFAULT_CONFIG
): boolean {
  // Don't fallback if already using fallback model
  if (currentModel === config.fallbackModel) {
    return false;
  }

  // Fallback on rate limits or model unavailability
  const errorMessage = error.message.toLowerCase();
  if (
    errorMessage.includes('rate limit') ||
    errorMessage.includes('unavailable') ||
    errorMessage.includes('timeout') ||
    errorMessage.includes('overloaded')
  ) {
    return true;
  }

  return false;
}

/**
 * Example usage in AI client:
 * 
 * ```typescript
 * import { selectModel, getModelConfig, shouldFallback } from './openrouter_config.js';
 * 
 * async function generateResponse(messages, context: ModelSelectionContext) {
 *   const config = getModelConfig();
 *   let model = selectModel(context, config);
 *   
 *   try {
 *     return await chatCompletion(messages, { model });
 *   } catch (error) {
 *     if (shouldFallback(error, model, config)) {
 *       model = config.fallbackModel;
 *       return await chatCompletion(messages, { model });
 *     }
 *     throw error;
 *   }
 * }
 * ```
 */
