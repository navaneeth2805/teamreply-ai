'use strict';
const express = require('express');
const { createClaudeService } = require('./services/claude.service');
const { createSlackService } = require('./services/slack.service');
const { createSlackController } = require('./controllers/slack.controller');
const healthRoutes = require('./routes/health.routes');
const slackRoutes = require('./routes/slack.routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

/**
 * Builds the Express app. Services are injectable so tests never touch the network.
 */
function createApp({ config, logger, claudeService, slackService, trustProxy = true }) {
  const claude = claudeService || createClaudeService({ config, logger });
  const slack = slackService || createSlackService({ config, logger });
  const controller = createSlackController({ config, claudeService: claude, slackService: slack, logger });

  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1); // Render sits behind a proxy

  app.use(healthRoutes());
  app.use(slackRoutes({ config, controller, logger }));
  app.use(notFound);
  app.use(errorHandler(logger));

  app.locals.whenIdle = controller.whenIdle;
  return app;
}

module.exports = { createApp };
