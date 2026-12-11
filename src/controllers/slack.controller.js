'use strict';
const { escapeSlack, toSlackMrkdwn, splitMessage, ephemeral, inChannel } = require('../utils/responseFormatter');

const USAGE = 'Usage: `/teamreply [your question]`  e.g. `/teamreply Explain REST APIs.`';

function createSlackController({ config, claudeService, slackService, logger }) {
  const inFlight = new Set();
  const seenTriggers = new Map(); // trigger_id -> expiry (dedupe retries)
  const userHits = new Map(); // user key -> [timestamps]

  function rateLimited(key) {
    const now = Date.now();
    const recent = (userHits.get(key) || []).filter((t) => now - t < 60000);
    if (recent.length >= config.userRateLimitPerMin) {
      userHits.set(key, recent);
      return true;
    }
    recent.push(now);
    userHits.set(key, recent);
    return false;
  }

  function alreadySeen(triggerId) {
    const now = Date.now();
    for (const [k, exp] of seenTriggers) if (exp < now) seenTriggers.delete(k);
    if (!triggerId) return false;
    if (seenTriggers.has(triggerId)) return true;
    seenTriggers.set(triggerId, now + 10 * 60000);
    return false;
  }

  async function deliver(responseUrl, question, userId) {
    try {
      const { text, truncated } = await claudeService.ask(question);
      let body = toSlackMrkdwn(text);
      if (truncated) body += '\n\n_(Answer was cut off at the length limit. Ask me to continue.)_';

      let chunks = splitMessage(body, config.maxSlackChunk);
      if (chunks.length > config.maxSlackMessages) {
        chunks = chunks.slice(0, config.maxSlackMessages);
        chunks[chunks.length - 1] += '\n\n_(Answer shortened to fit Slack. Ask a narrower question for more detail.)_';
      }
      const header = `*<@${userId}> asked:* ${escapeSlack(question.length > 300 ? question.slice(0, 300) + '…' : question)}\n\n`;
      chunks[0] = header + chunks[0];

      for (const chunk of chunks) {
        await slackService.postToResponseUrl(responseUrl, inChannel(chunk, { replace_original: false }));
      }
    } catch (err) {
      if (err && err.name === 'SlackDeliveryError') {
        logger.error('Could not deliver answer to Slack', { status: err.status });
        return; // response_url is unusable; nothing else we can do
      }
      const userMessage = (err && err.userMessage) || 'Something went wrong. Please try again.';
      if (!err || err.name !== 'ClaudeError') logger.error('Unexpected failure while answering', { error: err });
      try {
        await slackService.postToResponseUrl(responseUrl, { ...ephemeral(`:warning: ${userMessage}`), replace_original: false });
      } catch (deliveryErr) {
        logger.error('Could not deliver error message to Slack', { status: deliveryErr.status });
      }
    }
  }

  async function handleCommand(req, res) {
    // Slack retries if our ack was slow; never process the same command twice.
    if (req.get('x-slack-retry-num') || alreadySeen(req.body.trigger_id)) {
      return res.status(200).end();
    }

    const { command, text, response_url: responseUrl, user_id: userId, team_id: teamId } = req.body || {};

    if (command !== config.slashCommand) {
      return res.json(ephemeral(`Unsupported command. ${USAGE}`));
    }
    const question = typeof text === 'string' ? text.trim() : '';
    if (!question) return res.json(ephemeral(USAGE));
    if (question.length > config.maxInputChars) {
      return res.json(ephemeral(`Your question is too long (${question.length} characters). Please keep it under ${config.maxInputChars}.`));
    }
    if (!responseUrl || !slackService.isValidResponseUrl(responseUrl)) {
      logger.warn('Rejected command with invalid response_url');
      return res.status(400).json({ error: 'invalid_response_url' });
    }
    if (rateLimited(`${teamId || ''}:${userId || ''}`)) {
      return res.json(ephemeral('You are asking too quickly. Please wait a minute and try again.'));
    }

    // Acknowledge inside Slack's 3-second window, then work asynchronously.
    res.json(ephemeral(':hourglass_flowing_sand: TeamReply AI is thinking…'));

    const job = deliver(responseUrl, question, userId || 'unknown').finally(() => inFlight.delete(job));
    inFlight.add(job);
  }

  /** Resolves when all background jobs finish (used by tests and graceful shutdown). */
  async function whenIdle() {
    while (inFlight.size) await Promise.allSettled([...inFlight]);
  }

  return { handleCommand, whenIdle };
}

module.exports = { createSlackController, USAGE };
