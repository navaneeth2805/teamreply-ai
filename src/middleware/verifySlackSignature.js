'use strict';
const crypto = require('node:crypto');

const MAX_AGE_SECONDS = 60 * 5;

/**
 * Verifies Slack's v0 HMAC-SHA256 signature over the RAW request body.
 * Requires express body parser configured with `verify` to populate req.rawBody.
 */
function verifySlackSignature({ signingSecret, logger, now = () => Date.now() }) {
  return function (req, res, next) {
    const timestamp = req.get('x-slack-request-timestamp');
    const signature = req.get('x-slack-signature');

    if (!timestamp || !signature || !req.rawBody) {
      logger.warn('Slack request rejected: missing signature headers or body');
      return res.status(401).json({ error: 'invalid_request' });
    }

    const ts = Number(timestamp);
    if (!Number.isInteger(ts) || Math.abs(Math.floor(now() / 1000) - ts) > MAX_AGE_SECONDS) {
      logger.warn('Slack request rejected: stale or invalid timestamp');
      return res.status(401).json({ error: 'stale_request' });
    }

    const base = `v0:${timestamp}:${req.rawBody.toString('utf8')}`;
    const expected = 'v0=' + crypto.createHmac('sha256', signingSecret).update(base).digest('hex');

    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      logger.warn('Slack request rejected: signature mismatch');
      return res.status(401).json({ error: 'invalid_signature' });
    }
    next();
  };
}

/** Helper used by tests (and handy for local curl testing). */
function signSlackRequest(secret, timestamp, body) {
  return 'v0=' + crypto.createHmac('sha256', secret).update(`v0:${timestamp}:${body}`).digest('hex');
}

module.exports = { verifySlackSignature, signSlackRequest, MAX_AGE_SECONDS };
