import pino from 'pino';
import { config, isProd } from '../config.js';

/**
 * Campos que nunca podem chegar ao log. Tokens de bot e chaves de API vazam
 * com facilidade em objetos de erro do axios/fetch, e log costuma ir para
 * disco ou para um agregador de terceiros.
 */
const REDACT = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-telegram-bot-api-secret-token"]',
  'req.headers["stripe-signature"]',
  '*.access_token',
  '*.api_key',
  '*.apiKey',
  '*.password',
  '*.token',
];

export const logger = pino({
  level: config.LOG_LEVEL,
  redact: { paths: REDACT, censor: '[redigido]' },
  transport: isProd ? undefined : { target: 'pino-pretty', options: { colorize: true } },
});

export type Logger = typeof logger;
