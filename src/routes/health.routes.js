'use strict';
const express = require('express');

module.exports = function healthRoutes() {
  const router = express.Router();
  router.get('/health', (req, res) => res.json({ status: 'ok', uptime: Math.round(process.uptime()) }));
  router.get('/', (req, res) => res.type('text/plain').send('TeamReply AI is running.'));
  return router;
};
