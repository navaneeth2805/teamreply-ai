'use strict';

function notFound(req, res) {
  res.status(404).json({ error: 'not_found' });
}

function errorHandler(logger) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'payload_too_large' });
    }
    if (err.type === 'entity.parse.failed' || err.status === 400) {
      return res.status(400).json({ error: 'bad_request' });
    }
    logger.error('Unhandled error', { error: err });
    res.status(500).json({ error: 'internal_error' });
  };
}

module.exports = { notFound, errorHandler };
