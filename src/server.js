'use strict';
const { loadConfig } = require('./config/environment');
const { createLogger } = require('./utils/logger');
const { createApp } = require('./app');

const logger = createLogger();

let config;
try {
  config = loadConfig();
} catch (err) {
  logger.error(err.message);
  process.exit(1);
}

const app = createApp({ config, logger });
const server = app.listen(config.port, () => {
  logger.info('TeamReply AI listening', { port: config.port, env: config.nodeEnv, model: config.claudeModel });
});

function shutdown(signal) {
  logger.info(`${signal} received, shutting down`);
  server.close(async () => {
    await app.locals.whenIdle();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 30000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
