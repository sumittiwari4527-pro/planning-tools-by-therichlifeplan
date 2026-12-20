-- Link purchases to accounts by email, and keep a claim link that is safe to email.

-- Every email we saw on the order (email on sticker, shipping email, Razorpay checkout email).
-- When someone signs in with Google using one of these, the sticker is added to their account.
CREATE TABLE tag_emails (
  tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  email   TEXT NOT NULL,          -- lowercase
  PRIMARY KEY (tag_id, email)
);
CREATE INDEX tag_emails_email ON tag_emails(email);

-- Claim token sent in the order email. Unlike claim_hash (refreshed each time the order
-- page reloads), this one never changes, so the emailed link keeps working.
ALTER TABLE tags ADD COLUMN email_claim_hash TEXT;
ALTER TABLE tags ADD COLUMN order_email_sent_at INTEGER;
