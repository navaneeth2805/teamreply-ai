'use strict';
const Anthropic = require('@anthropic-ai/sdk');

class ClaudeError extends Error {
  constructor(kind, userMessage, cause) {
    super(kind);
    this.name = 'ClaudeError';
    this.kind = kind;
    this.userMessage = userMessage;
    this.cause = cause;
  }
}

function classify(err) {
  const status = err && err.status;
  const name = err && err.name;
  if (name === 'APIConnectionTimeoutError' || name === 'AbortError') {
    return new ClaudeError('timeout', 'Claude took too long to answer. Please try again, or ask a shorter question.', err);
  }
  if (status === 401 || status === 403) {
    return new ClaudeError('auth', 'The assistant is misconfigured (AI credentials rejected). Please contact the workspace admin.', err);
  }
  if (status === 429) {
    return new ClaudeError('rate_limit', 'Claude is receiving too many requests right now. Please try again in a minute.', err);
  }
  if (status === 400 || status === 404) {
    return new ClaudeError('bad_request', 'The AI service rejected this request. Please try rephrasing, or contact the workspace admin.', err);
  }
  if (status >= 500 || name === 'APIConnectionError') {
    return new ClaudeError('upstream', 'Claude is temporarily unavailable. Please try again shortly.', err);
  }
  return new ClaudeError('unknown', 'Something went wrong while generating an answer.', err);
}

/**
 * @param {object} opts
 * @param {object} opts.config  validated config
 * @param {object} [opts.client] injectable Anthropic client (for tests)
 * @param {object} opts.logger
 */
function createClaudeService({ config, client, logger }) {
  const anthropic =
    client || new Anthropic({ apiKey: config.anthropicApiKey, maxRetries: 1, timeout: config.claudeTimeoutMs });

  async function ask(question, { systemPrompt = config.systemPrompt } = {}) {
    let message;
    try {
      message = await anthropic.messages.create(
        {
          model: config.claudeModel,
          max_tokens: config.maxTokens,
          system: systemPrompt,
          messages: [{ role: 'user', content: question }],
        },
        { timeout: config.claudeTimeoutMs },
      );
    } catch (err) {
      const wrapped = classify(err);
      logger.error('Claude request failed', { kind: wrapped.kind, status: err && err.status, error: err });
      throw wrapped;
    }

    if (message.usage) {
      logger.info('Claude usage', {
        model: message.model,
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        stopReason: message.stop_reason,
      });
    }

    const text = (message.content || [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    if (!text) {
      throw new ClaudeError('empty', 'Claude returned an empty answer. Please try rephrasing your question.');
    }
    return { text, truncated: message.stop_reason === 'max_tokens' };
  }

  return { ask };
}

module.exports = { createClaudeService, ClaudeError, classify };
