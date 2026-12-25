-- One running account per partner. Money goes both ways: they pay for stickers sold, we pay commission.
-- batch_payments stays for everything else, and for "Paid now" deals.
CREATE TABLE partner_payments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  partner_id    TEXT NOT NULL REFERENCES partners(id),
  direction     TEXT NOT NULL CHECK (direction IN ('in', 'out')),  -- in: they paid us, out: we paid them
  amount        INTEGER NOT NULL CHECK (amount > 0),
  currency      TEXT NOT NULL DEFAULT 'INR',
  note          TEXT NOT NULL DEFAULT '',                          -- the partner can read this
  created_by    TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  cancelled_at  INTEGER
);
CREATE INDEX partner_payments_partner ON partner_payments(partner_id);
