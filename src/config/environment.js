'use strict';

const DEFAULT_SYSTEM_PROMPT =
  'You are TeamReply AI, an intelligent, professional, helpful AI assistant working inside Slack. ' +
  'Answer questions accurately and clearly. Help users with programming, technology, business, writing, ' +
  'education, research, and productivity. Explain complex subjects in understandable language. ' +
  'Use structured formatting and practical examples when useful. ' +
  'If you are uncertain, communicate uncertainty rather than inventing information.';

function intFrom(value, fallback, name) {
  if (value === undefined || value === '') return fallback;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive integer`);
  return n;
}

/**
 * Reads and validates configuration. Throws one error listing every problem.
 */
function loadConfig(env = process.env) {
  const problems = [];
  const required = ['SLACK_SIGNING_SECRET', 'ANTHROPIC_API_KEY', 'CLAUDE_MODEL'];
  for (const key of required) {
    if (!env[key] || !String(env[key]).trim()) problems.push(`${key} is missing`);
  }

  let numbers = {};
  try {
    numbers = {
      port: intFrom(env.PORT, 3000, 'PORT'),
      maxTokens: intFrom(env.CLAUDE_MAX_TOKENS, 1500, 'CLAUDE_MAX_TOKENS'),
      claudeTimeoutMs: intFrom(env.CLAUDE_TIMEOUT_MS, 25000, 'CLAUDE_TIMEOUT_MS'),
      maxInputChars: intFrom(env.MAX_INPUT_CHARS, 4000, 'MAX_INPUT_CHARS'),
      userRateLimitPerMin: intFrom(env.USER_RATE_LIMIT_PER_MIN, 5, 'USER_RATE_LIMIT_PER_MIN'),
    };
  } catch (err) {
    problems.push(err.message);
  }

  if (problems.length) {
    throw new Error(`Invalid environment configuration:\n - ${problems.join('\n - ')}`);
  }

  return {
    nodeEnv: env.NODE_ENV || 'development',
    slackSigningSecret: env.SLACK_SIGNING_SECRET.trim(),
    anthropicApiKey: env.ANTHROPIC_API_KEY.trim(),
    claudeModel: env.CLAUDE_MODEL.trim(),
    slashCommand: (env.SLACK_COMMAND || '/teamreply').trim(),
    systemPrompt: env.SYSTEM_PROMPT && env.SYSTEM_PROMPT.trim() ? env.SYSTEM_PROMPT : DEFAULT_SYSTEM_PROMPT,
    allowedResponseHosts: ['hooks.slack.com'],
    maxSlackChunk: 3500,
    maxSlackMessages: 4, // Slack allows 5 response_url uses; keep one spare for errors
    ...numbers,
  };
}

module.exports = { loadConfig, DEFAULT_SYSTEM_PROMPT };
