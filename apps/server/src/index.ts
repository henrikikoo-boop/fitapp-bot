import dns from 'node:dns';
import { config, features, loadVaultSecrets, refreshFeatures } from './config.js';
import { logger } from './lib/logger.js';
import { buildServer } from './server.js';
import { closeTelegramMessageQueues, registerTelegramCommands, registerTelegramWebhook } from './messaging/telegram.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';
import { assertWebhookDedupAvailable } from './repos/phase4.js';
import { closeConversationLock } from './repos/conversation.js';
import { closeServerMessageQueues } from './server.js';
import { closeDrizzleConnection, getDrizzleConnection } from './db/drizzle/client.js';
import { closePdfRenderer } from './lib/pdf-from-html.js';

// O VPS anuncia IPv6 para Telegram, mas não possui rota IPv6 de saída.
// Sem isto o Undici tenta IPv6 primeiro, expira e o webhook recebe 200 sem
// conseguir enviar a resposta ao usuário.
dns.setDefaultResultOrder('ipv4first');

async function main(): Promise<void> {
  await loadVaultSecrets();
  refreshFeatures();
  if (config.DATABASE_URL) getDrizzleConnection();
  if (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') {
    await assertWebhookDedupAvailable();
  }
  const app = await buildServer();

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  logger.info({ port: config.PORT, features }, 'servidor no ar');

  if (features.telegram) {
    try {
      await registerTelegramWebhook();
      await registerTelegramCommands();
    } catch (err) {
      // Não derruba o processo: o servidor continua servindo a API e o painel
      // mesmo que a Telegram esteja fora no momento do boot.
      logger.error({ err }, 'não consegui registrar o webhook/comandos do Telegram');
    }
  }

  startScheduler();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'encerrando');
    stopScheduler();
    await app.close();
    await Promise.all([closeServerMessageQueues(), closeTelegramMessageQueues(), closeConversationLock(), closeDrizzleConnection(), closePdfRenderer()]);
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err }, 'falha fatal na inicialização');
  process.exit(1);
});
