-- Emails telling someone their free period is ending. One row per sticker, owner and stage, so nobody
-- gets the same one twice. A new owner after a handover gets their own.
CREATE TABLE reminders (
  tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stage       TEXT NOT NULL CHECK (stage IN ('week', 'last_day', 'pausing')),
  attempts    INTEGER NOT NULL DEFAULT 1,
  sent_at     INTEGER,                   -- NULL = not accepted by the email service yet
  tried_at    INTEGER NOT NULL,
  PRIMARY KEY (tag_id, user_id, stage)
);
CREATE INDEX reminders_sent ON reminders(sent_at);
CREATE INDEX tags_free_until ON tags(free_until) WHERE free_until IS NOT NULL AND paid_at IS NULL;
