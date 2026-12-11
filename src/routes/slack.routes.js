'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const { verifySlackSignature } = require('../middleware/verifySlackSignature');

module.exports = function slackRoutes({ config, controller, logger }) {
  const router = express.Router();

  // Coarse per-IP limit; per-user limit lives in the controller.
  const ipLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: 'rate_limited' }),
  });

  router.post(
    '/slack/commands',
    ipLimiter,
    express.urlencoded({
      extended: false,
      limit: '50kb',
      verify: (req, res, buf) => {
        req.rawBody = buf; // exact bytes Slack signed
      },
    }),
    verifySlackSignature({ signingSecret: config.slackSigningSecret, logger }),
    controller.handleCommand,
  );
  return router;
};
