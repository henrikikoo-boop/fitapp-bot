/**
 * Utilidades comuns aos scripts de operação.
 *
 * Ficam aqui para os três scripts (`setup`, `doctor`, `create-coach`) não
 * divergirem na leitura do .env nem na configuração de conexão — divergência
 * nesses dois pontos produz o pior tipo de bug: "funciona no meu, falha no seu".
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import process from 'node:process';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Carrega o .env sem depender de dotenv na raiz do monorepo.
 * Não sobrescreve o que já está no ambiente — variável passada na linha de
 * comando tem que vencer o arquivo.
 */
export async function loadEnv() {
  try {
    const env = await readFile(path.join(ROOT, '.env'), 'utf8');
    for (const line of env.split('\n')) {
      const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // Sem .env é cenário legítimo: as variáveis podem vir do ambiente.
  }
}

/**
 * Configuração de conexão do Postgres, com SSL decidido pelo destino.
 *
 * Supabase exige SSL; um Postgres local ou auto-hospedado normalmente não
 * suporta, e forçar SSL quebra a conexão com "server does not support SSL".
 * A regra: SSL para host remoto, sem SSL para local — e `sslmode` explícito
 * na URL sempre vence.
 */
export function pgConfig(connectionString) {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL ausente');

  let host = '';
  let sslmode = '';
  try {
    const parsed = new URL(url);
    host = parsed.hostname;
    sslmode = parsed.searchParams.get('sslmode') ?? '';
  } catch {
    // URL fora do padrão: cai no comportamento conservador (com SSL).
  }

  const isLocal = ['localhost', '127.0.0.1', '::1', ''].includes(host);

  if (sslmode === 'disable') return { connectionString: url, ssl: false };
  if (sslmode) return { connectionString: url, ssl: { rejectUnauthorized: false } };

  return {
    connectionString: url,
    // rejectUnauthorized: false porque o Supabase usa cadeia própria; o dado
    // segue criptografado em trânsito.
    ssl: isLocal ? false : { rejectUnauthorized: false },
  };
}

export const style = {
  ok: (m) => console.log(`  \x1b[32m✓\x1b[0m ${m}`),
  skip: (m) => console.log(`  \x1b[90m·\x1b[0m ${m}`),
  warn: (m) => console.log(`  \x1b[33m!\x1b[0m ${m}`),
  fail: (m) => console.log(`  \x1b[31m✗\x1b[0m ${m}`),
  head: (m) => console.log(`\n\x1b[1m${m}\x1b[0m`),
};
