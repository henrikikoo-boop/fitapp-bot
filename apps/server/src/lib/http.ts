import http from 'node:http';
import https from 'node:https';

/**
 * Fetch HTTP(S) com resolução IPv4 explícita.
 * O VPS anuncia IPv6 sem rota externa; o fetch nativo tenta esse endereço,
 * espera timeout e só então falha. A resolução abaixo mantém o SNI original
 * para HTTPS e força a conexão por IPv4.
 */
export function fetchIpv4(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(input);
  const transport = url.protocol === 'https:' ? https : http;
  const headers = new Headers(init.headers);
  const body = typeof init.body === 'string' ? init.body : init.body ? Buffer.from(init.body as ArrayBuffer) : undefined;

  return new Promise<Response>((resolve, reject) => {
    const request = transport.request(url, {
      method: init.method ?? 'GET',
      headers: Object.fromEntries(headers.entries()),
      family: 4,
      ...(url.protocol === 'https:' ? { servername: url.hostname } : {}),
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => resolve(new Response(Buffer.concat(chunks), {
        status: response.statusCode ?? 0,
        headers: response.headers as Record<string, string>,
      })));
      response.on('error', reject);
    });
    request.on('error', reject);
    if (init.signal) {
      if (init.signal.aborted) request.destroy(new Error('Request aborted'));
      init.signal.addEventListener('abort', () => request.destroy(new Error('Request aborted')), { once: true });
    }
    if (body) request.write(body);
    request.end();
  });
}

/** Retries only transient provider failures and applies a hard request timeout. */
export async function fetchIpv4WithRetry(
  input: string | URL,
  init: RequestInit = {},
  options: { retries?: number; timeoutMs?: number } = {},
): Promise<Response> {
  const retries = options.retries ?? 2;
  const timeoutMs = options.timeoutMs ?? 15_000;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const abort = () => controller.abort();
    if (init.signal) {
      if (init.signal.aborted) controller.abort();
      else init.signal.addEventListener('abort', abort, { once: true });
    }
    try {
      const response = await fetchIpv4(input, { ...init, signal: controller.signal });
      if (!isTransientStatus(response.status) || attempt === retries) return response;
      await response.arrayBuffer();
      await backoff(attempt);
    } catch (error) {
      lastError = error;
      if (attempt === retries) throw error;
      await backoff(attempt);
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', abort);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('HTTP request failed');
}

function isTransientStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function backoff(attempt: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.min(2_000, 250 * 2 ** attempt)));
}
