'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createClaudeService } = require('../src/services/claude.service');
const { loadConfig } = require('../src/config/environment');
const { makeConfig } = require('./helpers');

const logger = { info() {}, warn() {}, error() {} };
const clientReturning = (msg) => ({ messages: { create: async (params, opts) => { clientReturning.last = { params, opts }; return msg; } } });
const clientThrowing = (err) => ({ messages: { create: async () => { throw err; } } });

test('success: sends model, system prompt, user question and extracts text', async () => {
  const config = makeConfig();
  const client = clientReturning({ content: [{ type: 'text', text: 'Hi' }, { type: 'text', text: 'there' }], usage: { input_tokens: 5, output_tokens: 2 }, stop_reason: 'end_turn', model: 'test-model' });
  const svc = createClaudeService({ config, client, logger });
  const out = await svc.ask('Hello?');
  assert.equal(out.text, 'Hi\nthere');
  assert.equal(out.truncated, false);
  const { params, opts } = clientReturning.last;
  assert.equal(params.model, 'test-model');
  assert.equal(params.system, config.systemPrompt);
  assert.deepEqual(params.messages, [{ role: 'user', content: 'Hello?' }]);
  assert.equal(opts.timeout, config.claudeTimeoutMs);
});

test('max_tokens stop reason marks the answer truncated', async () => {
  const client = clientReturning({ content: [{ type: 'text', text: 'partial' }], stop_reason: 'max_tokens' });
  const out = await createClaudeService({ config: makeConfig(), client, logger }).ask('q');
  assert.equal(out.truncated, true);
});

test('error mapping: 401, 429, 500, timeout', async () => {
  const cases = [
    [{ status: 401, name: 'AuthenticationError' }, 'auth'],
    [{ status: 429, name: 'RateLimitError' }, 'rate_limit'],
    [{ status: 500, name: 'InternalServerError' }, 'upstream'],
    [{ name: 'APIConnectionTimeoutError' }, 'timeout'],
  ];
  for (const [err, kind] of cases) {
    const svc = createClaudeService({ config: makeConfig(), client: clientThrowing(Object.assign(new Error('x sk-ant-secret123'), err)), logger });
    await assert.rejects(() => svc.ask('q'), (e) => e.kind === kind && !/sk-ant/.test(e.userMessage));
  }
});

test('empty Claude answer raises a friendly error', async () => {
  const svc = createClaudeService({ config: makeConfig(), client: clientReturning({ content: [] }), logger });
  await assert.rejects(() => svc.ask('q'), (e) => e.kind === 'empty');
});

test('config validation reports every missing variable', () => {
  assert.throws(() => loadConfig({}), /SLACK_SIGNING_SECRET[\s\S]*ANTHROPIC_API_KEY[\s\S]*CLAUDE_MODEL/);
  assert.throws(() => loadConfig({ SLACK_SIGNING_SECRET: 'a', ANTHROPIC_API_KEY: 'b', CLAUDE_MODEL: 'c', PORT: 'abc' }), /PORT/);
});

test('logger redacts secrets and response URLs', () => {
  const { redact } = require('../src/utils/logger');
  const out = redact({ response_url: 'https://hooks.slack.com/x', note: 'key sk-ant-abc123 and https://hooks.slack.com/commands/1/2/3', apiKey: 'z' });
  assert.equal(out.response_url, '[redacted]');
  assert.equal(out.apiKey, '[redacted]');
  assert.doesNotMatch(out.note, /sk-ant|hooks\.slack/);
});
