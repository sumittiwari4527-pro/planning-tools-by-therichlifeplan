-- Sell by country, and keep proof of who agreed to receive offers. Only adds things.
-- Until this runs the website sells as before (₹99 download everywhere, ₹399 printed in India).

-- One row per country with its own settings. '*' = every country without a row of its own.
CREATE TABLE markets (
  country     TEXT PRIMARY KEY,          -- ISO code, e.g. IN, US, or '*'
  currency    TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);
-- A new product is a new product key here, not a new table.
CREATE TABLE market_products (
  country  TEXT NOT NULL REFERENCES markets(country) ON DELETE CASCADE,
  product  TEXT NOT NULL,                -- keys in src/markets.ts
  enabled  INTEGER NOT NULL DEFAULT 0,
  price    INTEGER NOT NULL DEFAULT 0,   -- smallest unit of the country's currency (paise, cents)
  PRIMARY KEY (country, product)
);
INSERT INTO markets VALUES ('IN', 'INR', 0), ('*', 'INR', 0);
INSERT INTO market_products VALUES ('IN', 'digital', 1, 9900), ('IN', 'physical', 1, 39900), ('*', 'digital', 1, 9900), ('*', 'physical', 0, 0);

-- amount stays in the currency the customer paid. amount_inr is what Razorpay converts it to.
ALTER TABLE orders ADD COLUMN country TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN currency TEXT NOT NULL DEFAULT 'INR';
ALTER TABLE orders ADD COLUMN amount_inr INTEGER;
ALTER TABLE tag_payments ADD COLUMN currency TEXT NOT NULL DEFAULT 'INR';
ALTER TABLE tag_payments ADD COLUMN amount_inr INTEGER;
ALTER TABLE batches ADD COLUMN keep_currency TEXT NOT NULL DEFAULT 'INR';
ALTER TABLE tags ADD COLUMN keep_currency TEXT NOT NULL DEFAULT 'INR';

-- Where the customer was when they activated. Used for dates in their own time zone.
ALTER TABLE tags ADD COLUMN country TEXT NOT NULL DEFAULT '';
ALTER TABLE tags ADD COLUMN time_zone TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN country TEXT NOT NULL DEFAULT '';

-- Every choice is a new row and is never edited: the newest row per channel is the current answer.
CREATE TABLE consents (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel     TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  granted     INTEGER NOT NULL,
  address     TEXT NOT NULL,             -- the email or number they agreed for
  wording     TEXT NOT NULL,             -- exactly what they were shown
  source      TEXT NOT NULL,             -- activation | account | unsubscribe
  country     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX consents_user ON consents(user_id, channel, id);

-- Keep pages quick (and inside Cloudflare's daily read limit) as customers grow.
CREATE INDEX users_email ON users(email);
CREATE INDEX orders_created ON orders(created_at);
