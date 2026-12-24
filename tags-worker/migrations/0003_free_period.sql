-- Free giveaway stickers with an end date, then one payment to keep using them.
-- Only adds things. Until this runs, stickers simply have no end date.

ALTER TABLE batches ADD COLUMN free_months INTEGER NOT NULL DEFAULT 0;   -- 0 = no end date
ALTER TABLE batches ADD COLUMN keep_price INTEGER NOT NULL DEFAULT 0;    -- paise, one payment after the free period

-- Copied from the batch when the sticker is first activated, so later batch edits never change
-- what a customer agreed to. A handover to someone else keeps the same dates.
ALTER TABLE tags ADD COLUMN free_until INTEGER;
ALTER TABLE tags ADD COLUMN keep_price INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tags ADD COLUMN paid_at INTEGER;

-- One Razorpay order per sticker, so nobody can pay twice for the same one.
CREATE TABLE tag_payments (
  tag_id      TEXT PRIMARY KEY REFERENCES tags(id),
  order_id    TEXT NOT NULL UNIQUE,
  amount      INTEGER NOT NULL,
  payment_id  TEXT,
  created_at  INTEGER NOT NULL,
  paid_at     INTEGER
);
