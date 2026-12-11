'use strict';

class SlackDeliveryError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'SlackDeliveryError';
    this.status = status;
  }
}

function createSlackService({ config, logger, fetchImpl = globalThis.fetch }) {
  /** response_url is a capability URL: only accept https URLs on Slack's own hosts (prevents SSRF). */
  function isValidResponseUrl(raw) {
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' && config.allowedResponseHosts.includes(u.hostname);
    } catch {
      return false;
    }
  }

  async function postToResponseUrl(responseUrl, payload) {
    let res;
    try {
      res = await fetchImpl(responseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
    } catch (err) {
      logger.error('Slack delivery network failure', { error: err });
      throw new SlackDeliveryError('network error');
    }
    if (!res.ok) {
      logger.error('Slack delivery rejected', { status: res.status });
      throw new SlackDeliveryError('slack rejected delivery', res.status);
    }
  }

  return { isValidResponseUrl, postToResponseUrl };
}

module.exports = { createSlackService, SlackDeliveryError };
