-- Smart tags: ID-based QR stickers with owner dashboard.
-- Plain SQLite SQL so it can move to Turso/Postgres later with minimal edits.

CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  google_sub  TEXT NOT NULL UNIQUE,
  email       TEXT NOT NULL,
  name        TEXT,
  created_at  INTEGER NOT NULL
);

-- id = SHA-256 of the session token stored in the cookie (raw token is never stored).
CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE tags (
  id                 TEXT PRIMARY KEY,           -- 8-char random ID printed in the QR
  type               TEXT NOT NULL DEFAULT 'car',
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  owner_id           TEXT REFERENCES users(id),  -- NULL until the buyer signs in and claims it
  claim_hash         TEXT,                       -- SHA-256 of the one-time claim token
  order_id           TEXT UNIQUE,                -- Razorpay order ID (NULL for pre-printed batches later)
  delivery           TEXT,                       -- 'digital' | 'physical'
  theme              TEXT,

  -- Contact details shown on the scan page (same fields as the old sticker)
  display_name       TEXT NOT NULL DEFAULT '',
  phone              TEXT NOT NULL DEFAULT '',
  email              TEXT NOT NULL DEFAULT '',
  vehicle_no         TEXT NOT NULL DEFAULT '',

  -- Owner-controlled switches
  show_call          INTEGER NOT NULL DEFAULT 1,
  show_email         INTEGER NOT NULL DEFAULT 1,
  whatsapp_enabled   INTEGER NOT NULL DEFAULT 0,
  whatsapp_phone     TEXT NOT NULL DEFAULT '',   -- empty = use the main phone
  emergency_enabled  INTEGER NOT NULL DEFAULT 0,
  emergency_name     TEXT NOT NULL DEFAULT '',
  emergency_phone    TEXT NOT NULL DEFAULT '',

  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);
CREATE INDEX tags_owner ON tags(owner_id);

-- Lightweight scan log. No IP addresses or device data are stored.
CREATE TABLE scans (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  action      TEXT NOT NULL,   -- view | call | whatsapp | email | emergency
  created_at  INTEGER NOT NULL
);
CREATE INDEX scans_tag_time ON scans(tag_id, created_at);
