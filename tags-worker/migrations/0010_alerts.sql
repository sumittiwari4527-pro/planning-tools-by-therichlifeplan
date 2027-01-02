-- "Ask owner to move car" alerts: push notification, backup email and WhatsApp. Only adds things.
-- Until this runs, scan pages and accounts work as before and nothing about alerts is shown.

-- Where owners can turn alerts on. Turning one off later doesn't switch off anyone who already has them.
ALTER TABLE markets ADD COLUMN alerts INTEGER NOT NULL DEFAULT 0;
-- WhatsApp costs money per message and the price differs by country. Off here = no more WhatsApp messages there.
ALTER TABLE markets ADD COLUMN whatsapp_alerts INTEGER NOT NULL DEFAULT 0;
UPDATE markets SET alerts = 1, whatsapp_alerts = 1 WHERE country = 'IN';

-- One row per sticker. Counts only while user_id is still the sticker's owner, so a handover turns alerts off.
CREATE TABLE alert_settings (
  tag_id            TEXT PRIMARY KEY REFERENCES tags(id) ON DELETE CASCADE,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  push              INTEGER NOT NULL DEFAULT 0,
  email             INTEGER NOT NULL DEFAULT 0,
  whatsapp          INTEGER NOT NULL DEFAULT 0,
  whatsapp_verified TEXT NOT NULL DEFAULT '',  -- number that answered a test alert. No other number gets real ones.
  whatsapp_until    INTEGER,                   -- end of the included year. Stays with the sticker after a handover.
  -- Who sees Call, WhatsApp and Email on the scan page. Obeyed only once a test alert has worked (tested_at).
  privacy           TEXT NOT NULL DEFAULT 'everyone' CHECK (privacy IN ('everyone', 'no_reply', 'nobody')),
  tested_at         INTEGER,
  muted_until       INTEGER,
  wrong_tries       INTEGER NOT NULL DEFAULT 0, -- wrong number plate digits since wrong_since
  wrong_since       INTEGER NOT NULL DEFAULT 0,
  updated_at        INTEGER NOT NULL
);

-- Phones and computers where someone tapped "Allow".
CREATE TABLE push_devices (
  id          TEXT PRIMARY KEY,                -- SHA-256 of the endpoint
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX push_devices_user ON push_devices(user_id, created_at);

-- Nothing about the person who scanned is stored. Deleted after 90 days (src/alerts.ts).
CREATE TABLE alerts (
  id           TEXT PRIMARY KEY,               -- secret: lets the person who scanned see the reply
  reply_key    TEXT NOT NULL UNIQUE,           -- secret: lets the owner reply without signing in
  tag_id       TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason       TEXT NOT NULL,                  -- keys in src/alert-rules.ts, or 'test'
  created_at   INTEGER NOT NULL,
  reply        TEXT,
  replied_at   INTEGER,
  reminded_at  INTEGER,
  thanked_at   INTEGER,
  reported_at  INTEGER,
  failed       INTEGER NOT NULL DEFAULT 0,     -- 1 = no channel accepted it
  push_sent    INTEGER NOT NULL DEFAULT 0,
  emails_sent  INTEGER NOT NULL DEFAULT 0,
  wa_sent      INTEGER NOT NULL DEFAULT 0,     -- messages, for the monthly cap and your costs
  wa_id        TEXT                            -- WhatsApp's ID of the newest message
);
CREATE INDEX alerts_tag ON alerts(tag_id, created_at);
CREATE INDEX alerts_user ON alerts(user_id, created_at);
CREATE INDEX alerts_created ON alerts(created_at);
CREATE INDEX alerts_wa ON alerts(wa_id) WHERE wa_id IS NOT NULL;

-- Proof of each yes or no to WhatsApp alerts. Separate from offers (consents): these are about the owner's own car.
CREATE TABLE alert_consents (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  granted     INTEGER NOT NULL,
  address     TEXT NOT NULL,
  wording     TEXT NOT NULL,
  source      TEXT NOT NULL,                   -- account | whatsapp (replied STOP)
  created_at  INTEGER NOT NULL
);
CREATE INDEX alert_consents_user ON alert_consents(user_id, id);
CREATE INDEX alert_settings_wa ON alert_settings(whatsapp_verified) WHERE whatsapp_verified != '';

-- Another year of WhatsApp alerts, in the country's currency (smallest unit). 0 = no renewals sold there. Push and email stay free.
ALTER TABLE markets ADD COLUMN whatsapp_year INTEGER NOT NULL DEFAULT 0;
UPDATE markets SET whatsapp_year = 4900 WHERE country = 'IN';

-- Every paid row adds one year, once. Unpaid rows are kept, so a late payment still counts.
CREATE TABLE whatsapp_payments (
  order_id      TEXT PRIMARY KEY,
  tag_id        TEXT NOT NULL REFERENCES tags(id),
  user_id       TEXT NOT NULL REFERENCES users(id),
  amount        INTEGER NOT NULL,
  currency      TEXT NOT NULL,
  amount_inr    INTEGER,
  refunded_inr  INTEGER NOT NULL DEFAULT 0,
  payment_id    TEXT,
  created_at    INTEGER NOT NULL,
  paid_at       INTEGER
);
CREATE INDEX whatsapp_payments_tag ON whatsapp_payments(tag_id, created_at);
CREATE INDEX whatsapp_payments_payment ON whatsapp_payments(payment_id) WHERE payment_id IS NOT NULL;

-- Emails saying the WhatsApp year is ending. One of each kind per year, so nobody gets the same one twice.
CREATE TABLE whatsapp_reminders (
  tag_id    TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  until     INTEGER NOT NULL,
  stage     TEXT NOT NULL CHECK (stage IN ('soon', 'ended')),
  attempts  INTEGER NOT NULL DEFAULT 1,
  tried_at  INTEGER NOT NULL,
  sent_at   INTEGER,
  PRIMARY KEY (tag_id, until, stage)
);
CREATE INDEX whatsapp_reminders_sent ON whatsapp_reminders(sent_at);
CREATE INDEX alert_settings_until ON alert_settings(whatsapp_until) WHERE whatsapp = 1;
