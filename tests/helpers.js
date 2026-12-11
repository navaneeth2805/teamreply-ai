'use strict';
const { loadConfig } = require('../src/config/environment');
const { createLogger } = require('../src/utils/logger');
const { createApp } = require('../src/app');
const { signSlackRequest } = require('../src/middleware/verifySlackSignature');

const SECRET = 'test-signing-secret';
const HOOK = 'https://hooks.slack.com/commands/T1/123/abc';

function makeConfig(extra = {}) {
  return { ...loadConfig({ SLACK_SIGNING_SECRET: SECRET, ANTHROPIC_API_KEY: 'test-key', CLAUDE_MODEL: 'test-model' }), ...extra };
}

async function startApp({ claude, slack, config } = {}) {
  const cfg = config || makeConfig();
  const posts = [];
  const claudeService = claude || { ask: async () => ({ text: 'Hello from Claude', truncated: false }) };
  const slackService = slack || {
    isValidResponseUrl: (u) => u.startsWith('https://hooks.slack.com/'),
    postToResponseUrl: async (url, payload) => { posts.push({ url, payload }); },
  };
  const app = createApp({ config: cfg, logger: createLogger({ silent: true }), claudeService, slackService });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { app, server, base, posts, close: () => new Promise((r) => server.close(r)) };
}

async function sendCommand(base, fields, { secret = SECRET, timestamp = Math.floor(Date.now() / 1000), headers = {}, sign = true } = {}) {
  const body = new URLSearchParams({
    command: '/teamreply', text: 'Explain artificial intelligence.', response_url: HOOK,
    user_id: 'U1', team_id: 'T1', trigger_id: String(Math.random()), ...fields,
  }).toString();
  const h = { 'content-type': 'application/x-www-form-urlencoded', ...headers };
  if (sign) {
    h['x-slack-request-timestamp'] = String(timestamp);
    h['x-slack-signature'] = signSlackRequest(secret, timestamp, body);
  }
  return fetch(`${base}/slack/commands`, { method: 'POST', headers: h, body });
}

module.exports = { SECRET, HOOK, makeConfig, startApp, sendCommand };
