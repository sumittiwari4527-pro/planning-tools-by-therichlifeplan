-- Refunds made in Razorpay. Only adds things.
CREATE TABLE refunds (
  id           TEXT PRIMARY KEY,          -- rfnd_…: a refund is only ever applied once
  payment_id   TEXT NOT NULL,
  order_id     TEXT NOT NULL,
  tag_id       TEXT,                      -- set when it was a payment to keep one sticker
  amount       INTEGER NOT NULL,
  currency     TEXT NOT NULL,
  amount_inr   INTEGER NOT NULL DEFAULT 0,
  full         INTEGER NOT NULL,          -- 1 = the whole payment has now been returned
  created_at   INTEGER NOT NULL
);
CREATE INDEX refunds_payment ON refunds(payment_id);

ALTER TABLE orders ADD COLUMN refunded_inr INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tag_payments ADD COLUMN refunded_inr INTEGER NOT NULL DEFAULT 0;
CREATE INDEX orders_payment ON orders(payment_id);
CREATE INDEX tag_payments_payment ON tag_payments(payment_id);

-- Set when a sticker's payment was fully returned. Cleared when someone pays for it again.
ALTER TABLE tags ADD COLUMN refunded_at INTEGER;
