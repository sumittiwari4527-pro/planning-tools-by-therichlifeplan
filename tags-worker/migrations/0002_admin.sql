-- Admin dashboard: who gets each batch, money, team members and an activity log.
-- Only adds things. Scanning, activation and customer accounts work with or without it.

-- Money is in paise. customer_price: what the end customer pays. my_price: what we get per sticker.
ALTER TABLE batches ADD COLUMN contact_name TEXT NOT NULL DEFAULT '';
ALTER TABLE batches ADD COLUMN contact_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE batches ADD COLUMN note TEXT NOT NULL DEFAULT '';
ALTER TABLE batches ADD COLUMN customer_price INTEGER NOT NULL DEFAULT 0;
ALTER TABLE batches ADD COLUMN my_price INTEGER NOT NULL DEFAULT 0;
-- Typed in from Amazon's reports.
ALTER TABLE batches ADD COLUMN sold INTEGER NOT NULL DEFAULT 0;
ALTER TABLE batches ADD COLUMN returned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE batches ADD COLUMN created_by TEXT NOT NULL DEFAULT '';

-- Turned off by the admin team (lost, stolen or returned stock). The owner can't undo it.
ALTER TABLE tags ADD COLUMN blocked_at INTEGER;

-- Money received for a batch. Mistakes are cancelled, never deleted.
CREATE TABLE batch_payments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id      TEXT NOT NULL REFERENCES batches(id),
  amount        INTEGER NOT NULL,
  note          TEXT NOT NULL DEFAULT '',
  created_by    TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  cancelled_at  INTEGER
);
CREATE INDEX batch_payments_batch ON batch_payments(batch_id);

-- People the owner lets in. The owner is set with the OWNER_EMAIL secret, not here.
CREATE TABLE staff (
  email         TEXT PRIMARY KEY,       -- lowercase Google account
  role          TEXT NOT NULL CHECK (role IN ('admin', 'manager')),
  can_create    INTEGER NOT NULL DEFAULT 0,
  can_money     INTEGER NOT NULL DEFAULT 0,
  can_stickers  INTEGER NOT NULL DEFAULT 0,
  added_by      TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE admin_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL,
  action      TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
