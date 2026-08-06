import dns from 'node:dns';
import { config, features, loadVaultSecrets, refreshFeatures } from './config.js';
import { logger } from './lib/logger.js';
import { buildServer } from './server.js';
import { registerTelegramWebhook } from './messaging/telegram.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';

// O VPS anuncia IPv6 para Telegram, mas não possui rota IPv6 de saída.
// Sem isto o Undici tenta IPv6 primeiro, expira e o webhook recebe 200 sem
// conseguir enviar a resposta ao usuário.
dns.setDefaultResultOrder('ipv4first');

async function main(): Promise<void> {
  await loadVaultSecrets();
  refreshFeatures();
  const app = await buildServer();

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  logger.info({ port: config.PORT, features }, 'servidor no ar');

  if (features.telegram) {
    try {
      await registerTelegramWebhook();
    } catch (err) {
      // Não derruba o processo: o servidor continua servindo a API e o painel
      // mesmo que a Telegram esteja fora no momento do boot.
      logger.error({ err }, 'não consegui registrar o webhook do Telegram');
    }
  }

  startScheduler();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'encerrando');
    stopScheduler();
    await app.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err }, 'falha fatal na inicialização');
  process.exit(1);
});
