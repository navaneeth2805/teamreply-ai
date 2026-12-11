'use strict';

/** Escape the three characters Slack treats specially in mrkdwn. */
function escapeSlack(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Convert common Markdown to Slack mrkdwn (headings, bold, links), leaving code blocks intact. */
function toSlackMrkdwn(markdown) {
  const parts = String(markdown).split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith('```')) return part;
      return part
        .replace(/^#{1,6}\s+(.+)$/gm, '*$1*')
        .replace(/\*\*(.+?)\*\*/g, '*$1*')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<$2|$1>');
    })
    .join('');
}

/** Split text into chunks <= max chars, preferring paragraph/line boundaries. Keeps code fences balanced. */
function splitMessage(text, max) {
  const chunks = [];
  let rest = String(text).trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n\n', max);
    if (cut < max * 0.4) cut = rest.lastIndexOf('\n', max);
    if (cut < max * 0.4) cut = rest.lastIndexOf(' ', max);
    if (cut < max * 0.4) cut = max;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) chunks.push(rest);

  // Re-balance code fences across chunk boundaries.
  let open = false;
  return chunks.map((chunk) => {
    let c = chunk;
    if (open) c = '```\n' + c;
    const fences = (c.match(/```/g) || []).length;
    open = fences % 2 === 1;
    if (open) c += '\n```';
    return c;
  });
}

const ephemeral = (text) => ({ response_type: 'ephemeral', text });
const inChannel = (text, extra = {}) => ({ response_type: 'in_channel', text, ...extra });

module.exports = { escapeSlack, toSlackMrkdwn, splitMessage, ephemeral, inChannel };
