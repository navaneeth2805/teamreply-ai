# TeamReply AI

A Claude-powered Slack assistant. Type `/teamreply Explain REST APIs.` in any channel and Claude's answer is posted back into the conversation.

- **Slack scope needed:** `commands` only (no bot token, no `chat:write`). Answers are delivered through the slash command's `response_url`.
- **Stack:** Node.js 18+, Express, official `@anthropic-ai/sdk` (Messages API), `express-rate-limit`. Tests use Node's built-in test runner (no extra dependencies).

## How it works

```
Slack ──POST /slack/commands──▶ verify signature ──▶ validate ──▶ ack (< 3 s)
                                                          │
                                         background job ──┴─▶ Claude Messages API
                                                                   │
                      Slack channel ◀── response_url POST ◀── format / split
```

1. Slack signs each request (HMAC-SHA256 over the raw body). `verifySlackSignature` checks it in constant time and rejects timestamps older than 5 minutes (replay protection).
2. The controller validates the command, text length, `response_url` host (must be `hooks.slack.com`), and a per-user rate limit, then immediately answers Slack with a private "thinking…" message.
3. In the background the Claude service asks the model and the result is converted to Slack formatting, split into ≤3,500-char messages (max 4, leaving one `response_url` use spare for errors), and posted `in_channel`. Errors are posted privately (`ephemeral`).

```
src/
  app.js  server.js
  config/environment.js        # env validation
  controllers/slack.controller.js
  services/claude.service.js   # Anthropic SDK, error mapping, usage logging
  services/slack.service.js    # response_url delivery
  middleware/verifySlackSignature.js  errorHandler.js
  routes/health.routes.js  slack.routes.js
  utils/logger.js (redacting)  responseFormatter.js
tests/                          # 22 automated tests, all external calls mocked
```

## Local setup

```bash
npm install
cp .env.example .env     # then fill in the values
npm test
npm start                # http://localhost:3000/health
```

Environment variables (see `.env.example`): `SLACK_SIGNING_SECRET`, `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` (required); `PORT`, `SYSTEM_PROMPT`, `CLAUDE_MAX_TOKENS`, `CLAUDE_TIMEOUT_MS`, `MAX_INPUT_CHARS`, `USER_RATE_LIMIT_PER_MIN` (optional). The app refuses to start if a required value is missing.

`.env` is not loaded automatically. Run `node --env-file=.env src/server.js` locally (Node 20.6+), or export the variables. On Render you set them in the dashboard.

**Model name:** set `CLAUDE_MODEL` to an identifier from <https://docs.claude.com/en/docs/about-claude/models/overview>. The example uses `claude-sonnet-5-5`; confirm it is still current on that page before deploying. If it is wrong, Slack users will see a "request rejected" message and the server log will show a 400/404.

## Step-by-step: Slack + Render

Steps marked 🔐 need your own login or authorization. They cannot be done for you.

1. 🔐 Push this folder to a new **GitHub** repository (`.env` is git-ignored).
2. 🔐 In **Render** choose *New → Blueprint* (uses `render.yaml`) or *New → Web Service*: build `npm ci`, start `npm start`, health check `/health`.
3. 🔐 Add env vars in Render: `ANTHROPIC_API_KEY` (from console.anthropic.com), `CLAUDE_MODEL`, and a temporary `SLACK_SIGNING_SECRET=placeholder` (so it can boot). Deploy. Note your URL, e.g. `https://teamreply-ai.onrender.com`. Check `https://YOUR-DOMAIN/health` returns `{"status":"ok"}`.
4. 🔐 Open <https://api.slack.com/apps> → **Create New App → From scratch**. Name it `TeamReply AI`, pick your sandbox workspace. (Shortcut: *From a manifest* and paste `slack-app-manifest.yaml` after replacing `YOUR-DOMAIN`; then skip to step 8.)
5. **Basic Information → Display Information:** paste the short description from the project brief, upload `assets/icon.png`, set background color `#5834c4`.
6. **OAuth & Permissions → Scopes → Bot Token Scopes:** add `commands` only. (Slack adds it automatically when you create a slash command.) Purpose: lets the app register slash commands. Nothing else is requested.
7. **Slash Commands → Create New Command:** Command `/teamreply`, Request URL `https://YOUR-DOMAIN/slack/commands`, Short description `Ask Claude AI anything.`, Usage hint `[your question]`. Leave "Escape channels, users, and links" **off**. Save.
8. **Basic Information → App Credentials → Signing Secret → Show/Copy.** 🔐 Paste it into Render as `SLACK_SIGNING_SECRET` (replace the placeholder) and let Render redeploy.
9. 🔐 **Install App → Install to Workspace → Allow.**
10. In Slack, type `/teamreply Explain artificial intelligence.` Expected: a private "thinking…" note within 3 seconds, then Claude's answer posted in the channel under `@you asked: …`.

Render's free plan sleeps when idle; the first request after a nap can exceed Slack's 3-second limit and show `operation_timeout`. Retry once, or use a paid plan / uptime pinger.

## Testing

`npm test` covers: valid/invalid/missing signature, expired timestamp, tampered body, valid / empty / unsupported / oversized commands, `response_url` host validation, Claude success and error mapping (401/429/5xx/timeout/empty), Slack delivery failure, Slack retry de-duplication, message splitting, per-user rate limiting, config validation, log redaction, and the health endpoint.

Manual checks: `/teamreply` (empty → usage), `/teamreply Write a Python program to calculate factorial.` (code block), a very long question (rejected), and `curl -X POST https://YOUR-DOMAIN/slack/commands -d text=hi` (must return 401).

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `dispatch_failed` / `operation_timeout` | Wrong Request URL, service asleep, or deploy failed. Open `/health` in a browser. |
| Slack shows 401 in logs, no answer | `SLACK_SIGNING_SECRET` wrong, or a proxy altered the body. |
| "assistant is misconfigured" | Anthropic key invalid. Check `ANTHROPIC_API_KEY`. |
| "request rejected" | `CLAUDE_MODEL` invalid. Check the models page. |
| Thinking message but no answer | Claude error or `response_url` expired (30 min / 5 uses). Check logs. |
| Server exits at startup | The log lists the missing env vars. |

## Security checklist

- [x] HMAC-SHA256 verification on raw body, constant-time compare, 5-minute replay window
- [x] Secrets only in environment variables; `.env` git-ignored; startup validation
- [x] `response_url` restricted to `https://hooks.slack.com` (SSRF guard) and never logged (logger redacts it and `sk-ant-…` keys)
- [x] Body limit 50 KB, input limit 4,000 chars, per-IP and per-user rate limits
- [x] Claude and Slack calls have timeouts; user-facing errors are generic, details stay in server logs
- [x] Slack retries de-duplicated; no duplicate answers
- [x] Least privilege: `commands` scope only
- [ ] You: enable GitHub secret scanning, rotate keys if ever exposed, set an Anthropic spend limit

Note: the rate limiters are in-memory, so they reset on restart and are per-instance. Use Redis if you scale horizontally.

## Roadmap

1. Conversation memory (opt-in, design in `docs-memory-design.md`, no new scopes needed).
2. Sub-commands / modes (`/teamreply code …`, `write`, `summarize`, `plan`) using per-mode system prompts: add a `modes/` map and pass `systemPrompt` to `claudeService.ask`.
3. Streaming-style updates, `/teamreply reset`, usage dashboards, Redis rate limiting.
4. @mention and DM support (would add `app_mentions:read` + `chat:write`; only when you choose to).
