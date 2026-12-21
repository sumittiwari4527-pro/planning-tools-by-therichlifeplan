-- Smart tags: buy first, activate later.
-- Plain SQLite SQL so it can move to Turso/Postgres later with minimal edits.

CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  google_sub  TEXT NOT NULL UNIQUE,
  email       TEXT NOT NULL,          -- lowercase, verified by Google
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

-- Paid website orders (Razorpay order ID).
CREATE TABLE orders (
  id           TEXT PRIMARY KEY,
  payment_id   TEXT NOT NULL,
  delivery     TEXT NOT NULL,          -- digital | physical
  theme        TEXT NOT NULL,
  quantity     INTEGER NOT NULL,
  amount       INTEGER NOT NULL,       -- paise
  buyer_phone  TEXT NOT NULL DEFAULT '',
  -- 1 = anyone who scans one of this order's stickers can set it up (default for 6+ stickers).
  -- 0 = only the buyer or people they send a link to.
  open_activation INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

-- Emails on the order. Signing in with one of these lets you activate the order's stickers.
CREATE TABLE order_emails (
  order_id  TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  email     TEXT NOT NULL,             -- lowercase
  PRIMARY KEY (order_id, email)
);
CREATE INDEX order_emails_email ON order_emails(email);

-- Printed stock (shops, Amazon, societies, posted website orders).
CREATE TABLE batches (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  channel     TEXT NOT NULL DEFAULT '',
  theme       TEXT NOT NULL,
  quantity    INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE tags (
  id                 TEXT PRIMARY KEY,           -- 8-char random ID in the QR
  type               TEXT NOT NULL DEFAULT 'car',
  status             TEXT NOT NULL DEFAULT 'unactivated' CHECK (status IN ('unactivated', 'active', 'disabled')),
  owner_id           TEXT REFERENCES users(id),  -- NULL until someone signs in (stickers set up on the order page join the buyer's account at sign-in)
  order_id           TEXT REFERENCES orders(id), -- website digital orders: only the buyer (or their share link) can activate
  batch_id           TEXT REFERENCES batches(id),-- printed stock: first person to scan and sign in activates
  theme              TEXT NOT NULL DEFAULT 'dark',
  token_version      INTEGER NOT NULL DEFAULT 0, -- bumped on every handover; cancels old share/transfer links

  display_name       TEXT NOT NULL DEFAULT '',
  phone              TEXT NOT NULL DEFAULT '',
  email              TEXT NOT NULL DEFAULT '',
  vehicle_no         TEXT NOT NULL DEFAULT '',

  show_call          INTEGER NOT NULL DEFAULT 1,
  show_email         INTEGER NOT NULL DEFAULT 0,
  whatsapp_enabled   INTEGER NOT NULL DEFAULT 0,
  whatsapp_phone     TEXT NOT NULL DEFAULT '',
  emergency_enabled  INTEGER NOT NULL DEFAULT 0,
  emergency_name     TEXT NOT NULL DEFAULT '',
  emergency_phone    TEXT NOT NULL DEFAULT '',

  activated_at       INTEGER,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);
CREATE INDEX tags_owner ON tags(owner_id);
CREATE INDEX tags_order ON tags(order_id);
CREATE INDEX tags_batch ON tags(batch_id);

-- Lightweight scan log. No IP addresses or device data.
CREATE TABLE scans (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  action      TEXT NOT NULL,   -- view | call | whatsapp | email | emergency
  created_at  INTEGER NOT NULL
);
CREATE INDEX scans_tag_time ON scans(tag_id, created_at);
