import { config } from '../config.js';

const TRANSCRIPTIONS_PATH = '/audio/transcriptions';

export interface WhisperInput { readonly audio: Buffer; readonly mimeType: string; readonly durationSeconds: number; }
export interface WhisperResult { readonly text: string; readonly model: string; readonly durationSeconds: number; }
export class WhisperNotConfiguredError extends Error { readonly code = 'provider_not_configured'; constructor() { super('Whisper provider is not configured.'); this.name = 'WhisperNotConfiguredError'; } }
export class WhisperInputError extends Error { readonly code = 'invalid_audio'; constructor(message = 'Invalid audio input.') { super(message); this.name = 'WhisperInputError'; } }
export function isWhisperConfigured(): boolean { return Boolean(config.OPENROUTER_API_KEY && config.WHISPER_MODEL); }
function allowedMimeTypes(): Set<string> { return new Set(config.WHISPER_ALLOWED_MIME_TYPES.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean)); }
function validateInput(input: WhisperInput): void {
  if (!Buffer.isBuffer(input.audio) || input.audio.length === 0) throw new WhisperInputError('Audio buffer is empty.');
  if (input.audio.length > config.WHISPER_MAX_BYTES) throw new WhisperInputError('Audio file is too large.');
  if (!allowedMimeTypes().has(input.mimeType.trim().toLowerCase())) throw new WhisperInputError('Audio MIME type is not allowed.');
  if (!Number.isFinite(input.durationSeconds) || input.durationSeconds <= 0 || input.durationSeconds > config.WHISPER_MAX_DURATION_SECONDS) throw new WhisperInputError('Audio duration is invalid.');
}
/**
 * Transcrição via OpenRouter (modelo openai/whisper-1 da OpenAI).
 * Sem infraestrutura local: basta a OPENROUTER_API_KEY já usada pela IA.
 */
export async function transcribeWhisper(input: WhisperInput): Promise<WhisperResult> {
  if (!isWhisperConfigured()) throw new WhisperNotConfiguredError();
  validateInput(input);
  const token = config.OPENROUTER_API_KEY;
  const configuredModel = config.WHISPER_MODEL;
  const endpoint = `${config.OPENROUTER_BASE_URL}${TRANSCRIPTIONS_PATH}`;
  if (token == null || configuredModel == null) throw new WhisperNotConfiguredError();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.WHISPER_TIMEOUT_MS);
  try {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(input.audio)], { type: input.mimeType }), 'audio');
    form.append('model', configuredModel);
    let response: Response;
    try { response = await fetch(endpoint, { method: 'POST', signal: controller.signal, headers: { Authorization: 'Bearer ' + token }, body: form }); }
    catch (error) { if (error instanceof DOMException && error.name === 'AbortError') throw new Error('Whisper provider timeout.'); throw new Error('Whisper provider request failed.'); }
    if (!response.ok) throw new Error('Whisper provider request failed.');
    let body: unknown;
    try { body = await response.json(); } catch { throw new Error('Whisper provider returned invalid JSON.'); }
    if (!body || typeof body !== 'object' || typeof (body as { text?: unknown }).text !== 'string' || !(body as { text: string }).text.trim()) throw new Error('Whisper provider returned an invalid response.');
    const model = (body as { model?: unknown }).model;
    return { text: (body as { text: string }).text.trim(), model: typeof model === 'string' && model.trim() ? model : configuredModel, durationSeconds: input.durationSeconds };
  } finally { clearTimeout(timer); }
}
