'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, sendCommand } = require('./helpers');

test('valid signature is accepted', async () => {
  const ctx = await startApp();
  const res = await sendCommand(ctx.base, {});
  assert.equal(res.status, 200);
  await ctx.app.locals.whenIdle();
  await ctx.close();
});

test('invalid signature is rejected with 401', async () => {
  const ctx = await startApp();
  const res = await sendCommand(ctx.base, {}, { secret: 'wrong-secret' });
  assert.equal(res.status, 401);
  assert.equal(ctx.posts.length, 0);
  await ctx.close();
});

test('missing signature headers are rejected', async () => {
  const ctx = await startApp();
  const res = await sendCommand(ctx.base, {}, { sign: false });
  assert.equal(res.status, 401);
  await ctx.close();
});

test('expired timestamp (replay) is rejected', async () => {
  const ctx = await startApp();
  const old = Math.floor(Date.now() / 1000) - 60 * 10;
  const res = await sendCommand(ctx.base, {}, { timestamp: old });
  assert.equal(res.status, 401);
  await ctx.close();
});

test('tampered body fails verification', async () => {
  const ctx = await startApp();
  const ts = Math.floor(Date.now() / 1000);
  const { signSlackRequest } = require('../src/middleware/verifySlackSignature');
  const sig = signSlackRequest('test-signing-secret', ts, 'text=original');
  const res = await fetch(`${ctx.base}/slack/commands`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-slack-request-timestamp': String(ts), 'x-slack-signature': sig },
    body: 'text=tampered',
  });
  assert.equal(res.status, 401);
  await ctx.close();
});
