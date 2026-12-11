'use strict';

// Minimal structured logger that redacts sensitive values.
const SENSITIVE_KEYS = /(key|secret|token|response_url|signature|authorization)/i;
const SLACK_HOOK = /https:\/\/hooks\.slack\.com\/[^\s"']+/g;
const ANTHROPIC_KEY = /sk-ant-[A-Za-z0-9_-]+/g;

function redactString(s) {
  return String(s).replace(SLACK_HOOK, '[redacted-response-url]').replace(ANTHROPIC_KEY, '[redacted-key]');
}

function redact(value) {
  if (value instanceof Error) return redactString(value.message);
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEYS.test(k) ? '[redacted]' : redact(v);
    }
    return out;
  }
  return value;
}

function createLogger({ silent = false } = {}) {
  const emit = (level, msg, meta) => {
    if (silent) return;
    const line = JSON.stringify({ time: new Date().toISOString(), level, msg: redactString(msg), ...(meta ? redact(meta) : {}) });
    (level === 'error' ? console.error : console.log)(line);
  };
  return {
    info: (msg, meta) => emit('info', msg, meta),
    warn: (msg, meta) => emit('warn', msg, meta),
    error: (msg, meta) => emit('error', msg, meta),
  };
}

module.exports = { createLogger, redact };
