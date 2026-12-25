-- Free trials counted in days, next to the ones counted in months.
ALTER TABLE batches ADD COLUMN free_days INTEGER;                          -- NULL = use free_months. 0 = pay before using it
-- How long everything keeps working after the free period. Trials in months have 7 extra days, trials in days have none.
ALTER TABLE tags ADD COLUMN extra_days INTEGER NOT NULL DEFAULT 7;

-- One more email: "start", the day after someone saved their details but didn't pay (0 days). SQLite can't
-- change the list of allowed stages, so the table is copied into one with the longer list.
CREATE TABLE reminders_new (
  tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stage       TEXT NOT NULL CHECK (stage IN ('week', 'last_day', 'pausing', 'start')),
  attempts    INTEGER NOT NULL DEFAULT 1,
  sent_at     INTEGER,                   -- NULL = not accepted by the email service yet
  tried_at    INTEGER NOT NULL,
  PRIMARY KEY (tag_id, user_id, stage)
);
INSERT INTO reminders_new (tag_id, user_id, stage, attempts, sent_at, tried_at) SELECT tag_id, user_id, stage, attempts, sent_at, tried_at FROM reminders;
DROP TABLE reminders;
ALTER TABLE reminders_new RENAME TO reminders;
CREATE INDEX reminders_sent ON reminders(sent_at);
CREATE INDEX tags_waiting ON tags(activated_at) WHERE free_until = 1 AND paid_at IS NULL;
