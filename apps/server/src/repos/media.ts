import { randomUUID } from 'node:crypto';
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

/** Limite defensivo: foto de celular raramente passa disso, e evita abuso. */
const MAX_BYTES = 8 * 1024 * 1024;

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic']);

/**
 * Baixa um arquivo do Telegram.
 *
 * A Bot API entrega em dois passos: getFile devolve um caminho temporário,
 * e só então o binário pode ser buscado.
 */
async function downloadFromTelegram(fileId: string): Promise<{ buffer: Buffer; mime: string }> {
  const infoRes = await fetch(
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

  const fileRes = await fetch(
    `${config.TELEGRAM_API_BASE}/file/bot${config.TELEGRAM_BOT_TOKEN}/${info.result.file_path}`,
  );
  if (!fileRes.ok) throw new DomainError('Não consegui baixar a imagem.');

  const buffer = Buffer.from(await fileRes.arrayBuffer());
  const mime = fileRes.headers.get('content-type') ?? guessMimeFromPath(info.result.file_path);
  return { buffer, mime };
}

/** WhatsApp Cloud API: também dois passos, mas a URL exige o token no header. */
async function downloadFromWhatsApp(mediaId: string): Promise<{ buffer: Buffer; mime: string }> {
  const auth = { Authorization: `Bearer ${config.WHATSAPP_ACCESS_TOKEN}` };

  const infoRes = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, { headers: auth });
  const info = (await infoRes.json()) as { url?: string; mime_type?: string };
  if (!info.url) throw new DomainError('Não consegui baixar a imagem.');

  const fileRes = await fetch(info.url, { headers: auth });
  if (!fileRes.ok) throw new DomainError('Não consegui baixar a imagem.');

  return {
    buffer: Buffer.from(await fileRes.arrayBuffer()),
    mime: info.mime_type ?? fileRes.headers.get('content-type') ?? 'image/jpeg',
  };
}

function guessMimeFromPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase();
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
}

/**
 * Baixa a foto do canal de origem e guarda no bucket privado.
 * Devolve o caminho no Storage, que é o que fica em `measurements.photo_paths`.
 */
export async function storeProgressPhoto(
  studentId: string,
  channel: ChannelKind,
  providerId: string,
): Promise<string> {
  const { buffer, mime } = channel === 'telegram'
    ? await downloadFromTelegram(providerId)
    : await downloadFromWhatsApp(providerId);

  if (buffer.byteLength > MAX_BYTES) {
    throw new DomainError('Essa imagem é muito grande. Manda uma com até 8 MB.');
  }
  if (!ALLOWED_MIME.has(mime.split(';')[0]!.trim())) {
    throw new DomainError('Só consigo guardar imagem (JPG, PNG ou WEBP).');
  }

  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
  // O id do aluno como pasta mantém a organização e simplifica a exclusão.
  const path = `${studentId}/${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`;

  const { error } = await db.storage
    .from(PROGRESS_BUCKET)
    .upload(path, buffer, { contentType: mime, upsert: false });

  if (error) {
    logger.error({ err: error, studentId }, 'falha ao guardar foto de progresso');
    throw new DomainError('Não consegui guardar a foto agora. Tenta de novo em instantes.');
  }

  return path;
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
    const fileRes = await fetch(providerId, {
      headers: { Authorization: `Bearer ${config.WHATSAPP_ACCESS_TOKEN}` },
    });
    if (!fileRes.ok) throw new DomainError('Não consegui baixar a mídia.');
    return {
      buffer: Buffer.from(await fileRes.arrayBuffer()),
      mime: fileRes.headers.get('content-type') ?? 'application/octet-stream',
    };
  }
  return downloadFromWhatsApp(providerId);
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
 * Link temporário para o coach ver a foto no painel.
 * Uma hora é suficiente para abrir a ficha do aluno e não deixa URL válida
 * circulando por aí.
 */
export async function signedPhotoUrl(path: string, expiresInSeconds = 3600): Promise<string | null> {
  const { data, error } = await db.storage
    .from(PROGRESS_BUCKET)
    .createSignedUrl(path, expiresInSeconds);

  if (error) {
    logger.warn({ err: error, path }, 'não consegui assinar a URL da foto');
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
