'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, sendCommand, makeConfig, HOOK } = require('./helpers');

test('health endpoint returns ok', async () => {
  const ctx = await startApp();
  const res = await fetch(`${ctx.base}/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
  await ctx.close();
});

test('valid command acks immediately and delivers Claude answer in channel', async () => {
  const asked = [];
  const ctx = await startApp({ claude: { ask: async (q) => { asked.push(q); return { text: 'AI is **intelligence** shown by machines.', truncated: false }; } } });
  const res = await sendCommand(ctx.base, {});
  const ack = await res.json();
  assert.equal(res.status, 200);
  assert.equal(ack.response_type, 'ephemeral');
  await ctx.app.locals.whenIdle();
  assert.deepEqual(asked, ['Explain artificial intelligence.']);
  assert.equal(ctx.posts.length, 1);
  assert.equal(ctx.posts[0].url, HOOK);
  assert.equal(ctx.posts[0].payload.response_type, 'in_channel');
  assert.match(ctx.posts[0].payload.text, /\*intelligence\*/);
  assert.match(ctx.posts[0].payload.text, /<@U1> asked/);
  await ctx.close();
});

test('empty command returns ephemeral usage and does not call Claude', async () => {
  let called = false;
  const ctx = await startApp({ claude: { ask: async () => { called = true; return { text: 'x' }; } } });
  const res = await sendCommand(ctx.base, { text: '   ' });
  const body = await res.json();
  assert.equal(body.response_type, 'ephemeral');
  assert.match(body.text, /Usage/);
  await ctx.app.locals.whenIdle();
  assert.equal(called, false);
  await ctx.close();
});

test('unsupported command is rejected', async () => {
  const ctx = await startApp();
  const res = await sendCommand(ctx.base, { command: '/other' });
  const body = await res.json();
  assert.match(body.text, /Unsupported command/);
  await ctx.close();
});

test('oversized question is rejected privately', async () => {
  const ctx = await startApp();
  const res = await sendCommand(ctx.base, { text: 'a'.repeat(5000) });
  assert.match((await res.json()).text, /too long/);
  await ctx.close();
});

test('response_url on a non-Slack host is rejected (SSRF guard)', async () => {
  const { createSlackService } = require('../src/services/slack.service');
  const config = makeConfig();
  const slack = createSlackService({ config, logger: { error() {}, warn() {}, info() {} }, fetchImpl: async () => ({ ok: true }) });
  const ctx = await startApp({ slack });
  const res = await sendCommand(ctx.base, { response_url: 'https://evil.example.com/hook' });
  assert.equal(res.status, 400);
  await ctx.close();
});

test('Claude failure sends a friendly ephemeral error', async () => {
  const { ClaudeError } = require('../src/services/claude.service');
  const ctx = await startApp({ claude: { ask: async () => { throw new ClaudeError('timeout', 'Claude took too long.'); } } });
  await sendCommand(ctx.base, {});
  await ctx.app.locals.whenIdle();
  assert.equal(ctx.posts.length, 1);
  assert.equal(ctx.posts[0].payload.response_type, 'ephemeral');
  assert.match(ctx.posts[0].payload.text, /took too long/);
  await ctx.close();
});

test('Slack delivery failure does not crash or send duplicates', async () => {
  const { SlackDeliveryError } = require('../src/services/slack.service');
  let attempts = 0;
  const slack = { isValidResponseUrl: () => true, postToResponseUrl: async () => { attempts++; throw new SlackDeliveryError('down', 500); } };
  const ctx = await startApp({ slack });
  const res = await sendCommand(ctx.base, {});
  assert.equal(res.status, 200);
  await ctx.app.locals.whenIdle();
  assert.equal(attempts, 1);
  await ctx.close();
});

test('long answers are split across multiple messages', async () => {
  const long = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} ` + 'word '.repeat(150)).join('\n\n');
  const ctx = await startApp({ claude: { ask: async () => ({ text: long, truncated: false }) } });
  await sendCommand(ctx.base, {});
  await ctx.app.locals.whenIdle();
  assert.ok(ctx.posts.length > 1 && ctx.posts.length <= 4);
  for (const p of ctx.posts) assert.ok(p.payload.text.length < 4000);
  await ctx.close();
});

test('Slack retries are acknowledged but not processed twice', async () => {
  let calls = 0;
  const ctx = await startApp({ claude: { ask: async () => { calls++; return { text: 'ok' }; } } });
  await sendCommand(ctx.base, {}, { headers: { 'x-slack-retry-num': '1' } });
  await ctx.app.locals.whenIdle();
  assert.equal(calls, 0);
  await ctx.close();
});

test('per-user rate limit blocks bursts', async () => {
  const ctx = await startApp({ config: makeConfig({ userRateLimitPerMin: 2 }) });
  const bodies = [];
  for (let i = 0; i < 3; i++) bodies.push(await (await sendCommand(ctx.base, {})).json());
  assert.match(bodies[2].text, /too quickly/);
  await ctx.app.locals.whenIdle();
  await ctx.close();
});
