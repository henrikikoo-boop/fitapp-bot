import { createHash, randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { db, unwrap, type ChannelKind } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

/**
 * Fotos de progresso.
 *
 * Ficam num bucket **privado** do Supabase Storage. Foto de progresso é dado
 * sensível de saúde: nada aqui pode ser servido por URL pública, e o acesso
 * do coach acontece por link assinado de vida curta.
 */

export const PROGRESS_BUCKET = 'progress-photos';

/**
 * Bucket privado com as fotos-guia de avaliação (frente, costas, lateral
 * esquerda e lateral direita) e a evolução corporal completa do aluno.
 */
export const BODY_EVOLUTION_BUCKET = 'body_evolution';

/** Caminhos fixos das fotos de referência de pose, dentro do bucket. */
export const BODY_GUIDE_LABELS = ['frente', 'costas', 'lateral-esquerda', 'lateral-direita'] as const;
export type BodyGuideLabel = (typeof BODY_GUIDE_LABELS)[number];

export function bodyGuidePath(label: BodyGuideLabel): string {
  return `guides/${label}.jpg`;
}

/** Limite defensivo: foto de celular raramente passa disso, e evita abuso. */
const MAX_BYTES = 8 * 1024 * 1024;

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic']);

async function fetchMedia(url: string, init: RequestInit = {}): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (![408, 425, 429].includes(response.status) && response.status < 500) return response;
      if (attempt === 2) return response;
      await response.arrayBuffer();
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    } catch (error) {
      lastError = error;
      if (attempt === 2) throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('media request failed');
}

async function readLimitedBody(response: Response, maxBytes: number): Promise<Buffer> {
  const contentLength = Number(response.headers.get('content-length') ?? 0);
  if (contentLength > maxBytes) throw new DomainError('Essa imagem é muito grande. Manda uma com até 8 MB.');
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) throw new DomainError('Essa imagem é muito grande. Manda uma com até 8 MB.');
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      const chunk = Buffer.from(next.value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new DomainError('Essa imagem é muito grande. Manda uma com até 8 MB.');
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

/**
 * Baixa um arquivo do Telegram.
 *
 * A Bot API entrega em dois passos: getFile devolve um caminho temporário,
 * e só então o binário pode ser buscado.
 */
async function downloadFromTelegram(fileId: string): Promise<{ buffer: Buffer; mime: string }> {
  const infoRes = await fetchMedia(
    `${config.TELEGRAM_API_BASE}/bot${config.TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`,
  );
  const info = (await infoRes.json()) as {
    ok: boolean;
    result?: { file_path?: string };
    description?: string;
  };

  if (!info.ok || !info.result?.file_path) {
    throw new DomainError(`Não consegui baixar a imagem: ${info.description ?? 'erro'}`);
  }

  const fileRes = await fetchMedia(
    `${config.TELEGRAM_API_BASE}/file/bot${config.TELEGRAM_BOT_TOKEN}/${info.result.file_path}`,
  );
  if (!fileRes.ok) throw new DomainError('Não consegui baixar a imagem.');

  const buffer = await readLimitedBody(fileRes, MAX_BYTES);
  const mime = fileRes.headers.get('content-type') ?? guessMimeFromPath(info.result.file_path);
  return { buffer, mime };
}

/** WhatsApp Cloud API: também dois passos, mas a URL exige o token no header. */
async function downloadFromWhatsApp(mediaId: string): Promise<{ buffer: Buffer; mime: string }> {
  const auth = { Authorization: `Bearer ${config.WHATSAPP_ACCESS_TOKEN}` };

  const infoRes = await fetchMedia(`https://graph.facebook.com/v21.0/${mediaId}`, { headers: auth });
  const info = (await infoRes.json()) as { url?: string; mime_type?: string };
  if (!info.url) throw new DomainError('Não consegui baixar a imagem.');

  const fileRes = await fetchMedia(info.url, { headers: auth });
  if (!fileRes.ok) throw new DomainError('Não consegui baixar a imagem.');

  return {
    buffer: await readLimitedBody(fileRes, MAX_BYTES),
    mime: info.mime_type ?? fileRes.headers.get('content-type') ?? 'image/jpeg',
  };
}

function guessMimeFromPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase();
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
}

/**
 * Descobre o formato real pelo magic bytes.
 *
 * O Telegram entrega o binário com `Content-Type: application/octet-stream` na
 * maioria das vezes, e o WhatsApp pode variar entre `image/jpeg`, `image/webp`
 * e `application/octet-stream`. Confiar só no header reprova fotos JPG válidas
 * ("Só consigo guardar imagem..."); os bytes não mentem.
 */
function sniffImageMime(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.length >= 8 && buffer.readUInt32BE(0) === 0x89504e47) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('latin1', 0, 4) === 'RIFF' &&
    buffer.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.length >= 12 && buffer.toString('latin1', 4, 8) === 'ftyp') {
    const brand = buffer.toString('latin1', 8, 12);
    if (brand === 'heic' || brand === 'heix' || brand === 'mif1' || brand === 'hevc') {
      return 'image/heic';
    }
  }
  return null;
}

/** MIME efetivo: bytes mandam, header serve só de reforço. */
export function resolveImageMime(buffer: Buffer, headerMime: string): string | null {
  const sniffed = sniffImageMime(buffer);
  if (sniffed) return sniffed;
  const header = headerMime.split(';')[0]!.trim().toLowerCase();
  return header.startsWith('image/') ? header : null;
}

export interface StoredPhoto {
  path: string;
  /** sha256 do arquivo — usado para cache de análise de IA (cache.md §4.1):
   * a mesma foto reenviada (retry, usuário mandando de novo) não deve gerar
   * nova chamada nem cobrar cota de novo. */
  hash: string;
}

/**
 * Baixa a foto do canal de origem e guarda no bucket privado.
 * Devolve o caminho no Storage, que é o que fica em `measurements.photo_paths`,
 * e o hash do conteúdo, para quem precisar de cache por mídia repetida.
 */
export async function storeProgressPhoto(
  studentId: string,
  channel: ChannelKind,
  providerId: string,
): Promise<StoredPhoto> {
  const { buffer, mime } = channel === 'telegram'
    ? await downloadFromTelegram(providerId)
    : await downloadFromWhatsApp(providerId);

  if (buffer.byteLength > MAX_BYTES) {
    throw new DomainError('Essa imagem é muito grande. Manda uma com até 8 MB.');
  }
  const effectiveMime = resolveImageMime(buffer, mime);
  if (!effectiveMime || !ALLOWED_MIME.has(effectiveMime)) {
    throw new DomainError('Só consigo guardar imagem (JPG, PNG ou WEBP).');
  }

  const hash = createHash('sha256').update(buffer).digest('hex');
  const ext = effectiveMime.includes('png') ? 'png' : effectiveMime.includes('webp') ? 'webp' : effectiveMime.includes('heic') ? 'heic' : 'jpg';
  // O id do aluno como pasta mantém a organização e simplifica a exclusão.
  const path = `${studentId}/${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`;

  const { error } = await db.storage
    .from(PROGRESS_BUCKET)
    .upload(path, buffer, { contentType: effectiveMime, upsert: false });

  if (error) {
    logger.error({ err: error, studentId }, 'falha ao guardar foto de progresso');
    throw new DomainError('Não consegui guardar a foto agora. Tenta de novo em instantes.');
  }

  return { path, hash };
}

/**
 * Baixa áudio/arquivo do canal de origem (reuso dos passos de getFile/getMedia
 * usados em fotos). O WhatsApp do adapter Cloud API às vezes entrega já a URL
 * assinada em vez do id — os dois casos caem aqui.
 */
export async function downloadMedia(
  channel: ChannelKind,
  providerId: string,
): Promise<{ buffer: Buffer; mime: string }> {
  if (channel === 'telegram') return downloadFromTelegram(providerId);

  if (/^https?:\/\//.test(providerId)) {
    const fileRes = await fetchMedia(providerId, {
      headers: { Authorization: `Bearer ${config.WHATSAPP_ACCESS_TOKEN}` },
    });
    if (!fileRes.ok) throw new DomainError('Não consegui baixar a mídia.');
    return {
      buffer: await readLimitedBody(fileRes, MAX_BYTES),
      mime: fileRes.headers.get('content-type') ?? 'application/octet-stream',
    };
  }
  return downloadFromWhatsApp(providerId);
}

export const STRATEGY_IMPORT_BUCKET = 'strategy-imports';
const MAX_STRATEGY_IMPORT_BYTES = 12 * 1024 * 1024;

/**
 * Baixa e guarda o material de importação de estratégia (cadia-refactor.md
 * §6) — foto ou PDF de um plano que o aluno já segue. Bucket próprio,
 * privado: pode conter nome de profissional e dado de saúde.
 */
export async function storeStrategyImportFile(
  studentId: string,
  channel: ChannelKind,
  providerId: string,
  kind: 'image' | 'pdf',
): Promise<{ path: string; buffer: Buffer; mime: string }> {
  const { buffer, mime } = await downloadMedia(channel, providerId);

  if (buffer.byteLength > MAX_STRATEGY_IMPORT_BYTES) {
    throw new DomainError('Esse arquivo é muito grande. Manda um com até 12 MB.');
  }

  let effectiveMime: string;
  let ext: string;
  if (kind === 'pdf') {
    if (!mime.includes('pdf') && buffer.subarray(0, 4).toString('latin1') !== '%PDF') {
      throw new DomainError('Esse arquivo não parece ser um PDF.');
    }
    effectiveMime = 'application/pdf';
    ext = 'pdf';
  } else {
    const resolved = resolveImageMime(buffer, mime);
    if (!resolved || !ALLOWED_MIME.has(resolved)) {
      throw new DomainError('Só consigo ler imagem (JPG, PNG ou WEBP) ou PDF.');
    }
    effectiveMime = resolved;
    ext = resolved.includes('png') ? 'png' : resolved.includes('webp') ? 'webp' : resolved.includes('heic') ? 'heic' : 'jpg';
  }

  const path = `${studentId}/${randomUUID()}.${ext}`;
  const { error } = await db.storage
    .from(STRATEGY_IMPORT_BUCKET)
    .upload(path, buffer, { contentType: effectiveMime, upsert: false });

  if (error) {
    logger.error({ err: error, studentId }, 'falha ao guardar material de importação de estratégia');
    throw new DomainError('Não consegui guardar o arquivo agora. Tenta de novo em instantes.');
  }

  return { path, buffer, mime: effectiveMime };
}

/**
 * Anexa a foto à medição de hoje, ou cria uma medição só para ela.
 *
 * Agrupar por dia evita uma linha de medição por foto — quem manda três
 * ângulos no mesmo dia registrou um progresso, não três.
 */
export async function attachPhotoToToday(studentId: string, path: string): Promise<number> {
  const since = new Date();
  since.setHours(0, 0, 0, 0);

  const { data: existing } = await db
    .from('measurements')
    .select('id, photo_paths')
    .eq('student_id', studentId)
    .gte('measured_at', since.toISOString())
    .order('measured_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing) {
    const row = existing as { id: string; photo_paths: string[] | null };
    const paths = [...(row.photo_paths ?? []), path];
    unwrap(
      await db.from('measurements').update({ photo_paths: paths }).eq('id', row.id).select('id').single(),
    );
    return paths.length;
  }

  unwrap(
    await db
      .from('measurements')
      .insert({ student_id: studentId, photo_paths: [path] })
      .select('id')
      .single(),
  );
  return 1;
}

/**
 * Remove todas as fotos de um aluno do Storage.
 *
 * Usado na exclusão de dados: o `delete` em cascata do banco apaga a linha de
 * `measurements`, mas não o arquivo. Falhar aqui não pode abortar a exclusão —
 * é melhor apagar o banco e registrar o arquivo órfão do que deixar tudo.
 */
export async function deleteAllPhotos(studentId: string): Promise<void> {
  const { data, error } = await db.storage.from(PROGRESS_BUCKET).list(studentId);

  if (error) {
    logger.warn({ err: error, studentId }, 'não consegui listar fotos para exclusão');
    return;
  }
  if (!data?.length) return;

  const paths = data.map((f) => `${studentId}/${f.name}`);
  const { error: removeError } = await db.storage.from(PROGRESS_BUCKET).remove(paths);

  if (removeError) {
    logger.error(
      { err: removeError, studentId, count: paths.length },
      'ARQUIVOS ÓRFÃOS: fotos não removidas na exclusão do aluno',
    );
    return;
  }
  logger.info({ studentId, count: paths.length }, 'fotos de progresso removidas');
}

/**
 * Guarda uma foto-guia de pose (referência para o aluno imitar) no bucket
 * `body_evolution`, sempre no caminho fixo `guides/<label>.jpg`.
 */
export async function storeBodyGuidePhoto(
  channel: ChannelKind,
  providerId: string,
  label: BodyGuideLabel,
): Promise<void> {
  const { buffer, mime } = channel === 'telegram'
    ? await downloadFromTelegram(providerId)
    : await downloadFromWhatsApp(providerId);

  if (buffer.byteLength > MAX_BYTES) {
    throw new DomainError('Essa imagem é muito grande. Manda uma com até 8 MB.');
  }
  const effectiveMime = resolveImageMime(buffer, mime);
  if (!effectiveMime || !ALLOWED_MIME.has(effectiveMime)) {
    throw new DomainError('Só consigo guardar imagem (JPG, PNG ou WEBP).');
  }

  const path = bodyGuidePath(label);
  const { error } = await db.storage
    .from(BODY_EVOLUTION_BUCKET)
    .upload(path, buffer, { contentType: effectiveMime, upsert: true });

  if (error) {
    logger.error({ err: error, path }, 'falha ao guardar foto-guia de avaliação');
    throw new DomainError('Não consegui guardar a foto-guia agora. Tenta de novo em instantes.');
  }
}

/**
 * Link temporário para o coach ver a foto no painel.
 * Uma hora é suficiente para abrir a ficha do aluno e não deixa URL válida
 * circulando por aí.
 */
export async function signedPhotoUrl(
  path: string,
  expiresInSeconds = 3600,
  bucket: string = PROGRESS_BUCKET,
): Promise<string | null> {
  const { data, error } = await db.storage
    .from(bucket)
    .createSignedUrl(path, expiresInSeconds);

  if (error) {
    logger.warn({ err: error, path, bucket }, 'não consegui assinar a URL da foto');
    return null;
  }
  return data?.signedUrl ?? null;
}

/** Creates a one-use upload token for a path generated by the server. */
export async function createProgressPhotoUpload(
  studentId: string,
  mimeType: string,
): Promise<{ path: string; token: string }> {
  if (!ALLOWED_MIME.has(mimeType)) throw new DomainError('Formato de imagem não permitido.');
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : mimeType === 'image/heic' ? 'heic' : 'jpg';
  const path = `${studentId}/${randomUUID()}.${extension}`;
  const { data, error } = await db.storage.from(PROGRESS_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.token) {
    logger.error({ err: error, studentId }, 'falha ao criar upload assinado de foto');
    throw new DomainError('Não consegui preparar o upload agora.');
  }
  return { path, token: data.token };
}

export async function removeProgressPhoto(path: string): Promise<void> {
  const { error } = await db.storage.from(PROGRESS_BUCKET).remove([path]);
  if (error) logger.warn({ err: error, path }, 'arquivo de foto já indisponível ao excluir');
}
