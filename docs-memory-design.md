# Future: Conversation Memory Design (NOT enabled in v1)

Opt-in via `MEMORY_ENABLED=true` and `DATABASE_URL`. Disabled by default; v1 stores nothing.

```sql
CREATE TABLE conversations (
  id            BIGSERIAL PRIMARY KEY,
  workspace_id  TEXT NOT NULL,          -- Slack team_id
  user_id       TEXT NOT NULL,          -- Slack user_id
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)        -- one private thread per user per workspace
);

CREATE TABLE messages (
  id               BIGSERIAL PRIMARY KEY,
  conversation_id  BIGINT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role             TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content          TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON messages (conversation_id, created_at);
```

Rules: every query filters by BOTH workspace_id and user_id (no cross-user mixing);
`/teamreply reset` deletes the caller's conversation; a nightly job deletes messages older than
`MEMORY_RETENTION_DAYS`; only the last N messages are sent to Claude. Add a `memory.service.js`
and pass history into `claudeService.ask(question, { history })`. No new Slack scopes are required.
