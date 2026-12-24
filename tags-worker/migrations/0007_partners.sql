-- Stock that is printed first and handed out later. Everything here is added; no existing sticker changes.
CREATE TABLE partners (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('shop', 'salesperson', 'other')),
  phone       TEXT NOT NULL DEFAULT '',
  email       TEXT NOT NULL DEFAULT '',  -- lowercase Google account, for their own page later
  note        TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,
  created_by  TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX partners_email ON partners(email) WHERE email != '';

-- Small number printed on bulk stickers. The counter only goes up, so a number is never used twice,
-- even after a batch is deleted.
CREATE TABLE sticker_counter (id INTEGER PRIMARY KEY CHECK (id = 1), last INTEGER NOT NULL);
INSERT INTO sticker_counter VALUES (1, 0);
ALTER TABLE tags ADD COLUMN serial INTEGER;
ALTER TABLE tags ADD COLUMN print_batch TEXT;    -- the batch it was printed in; batch_id is who has it now
CREATE UNIQUE INDEX tags_serial ON tags(serial) WHERE serial IS NOT NULL;
CREATE INDEX tags_print_batch ON tags(print_batch) WHERE print_batch IS NOT NULL;

-- Giving stickers to a partner makes a batch with their deal and moves the stickers into it.
ALTER TABLE batches ADD COLUMN partner_id TEXT;
ALTER TABLE batches ADD COLUMN commission INTEGER NOT NULL DEFAULT 0;      -- free stickers: per customer who pays to keep one
ALTER TABLE batches ADD COLUMN currency TEXT NOT NULL DEFAULT 'INR';       -- of customer_price, my_price and commission
CREATE INDEX batches_partner ON batches(partner_id) WHERE partner_id IS NOT NULL;
