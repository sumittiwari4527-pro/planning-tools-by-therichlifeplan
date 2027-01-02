// Database queries for the admin dashboard. Kept apart from db.ts so customer pages never depend on them.
import type { PartnerPaid } from "./partner-account";
import type { Tag } from "./db";
import type { Consent } from "./consent";
import { PRODUCT_IDS, type Market } from "./markets";
import { now, randomId } from "./util";

export const CHANNELS = ["stock", "amazon", "shop", "society", "free", "website", "other"] as const;
export type Channel = (typeof CHANNELS)[number];
/** What can be created now. Shops and societies are partners; the older types stay so past batches keep their rules. */
export const NEW_CHANNELS = ["stock", "amazon", "free", "website"] as const satisfies readonly Channel[];
/** What was agreed when stickers were given to a partner, and the channel their batch gets. */
export const DEALS = { now: "shop_paid", later: "shop", free: "free" } as const;
export type Deal = keyof typeof DEALS;

/** When a sticker in a batch counts as sold. */
export const saleRule = (channel: string): "report" | "activation" | "upfront" | "none" =>
  channel === "amazon" ? "report" : channel === "shop" ? "activation" : channel === "free" || channel === "website" || channel === "stock" ? "none" : "upfront";

export type Batch = {
  id: string;
  name: string;
  channel: string;
  theme: string;
  quantity: number;
  created_at: number;
  contact_name: string;
  contact_phone: string;
  note: string;
  customer_price: number;
  my_price: number;
  sold: number;
  returned: number;
  created_by: string;
  free_months: number;
  /** Trial in days. null = free_months counts. 0 = the customer pays before using it. */
  free_days: number | null;
  keep_price: number;
  keep_currency: string;
  partner_id: string | null;
  commission: number;
};
type BatchCounts = { activated: number; blocked: number; received: number; on_free: number; kept: number; ended: number; kept_amount: number };
export type KeepPayment = { tag_id: string; amount: number; currency: string; amount_inr: number | null; payment_id: string; paid_at: number };
export type BatchStats = Batch & BatchCounts & { counted: number; earned: number; due: number; /** What we owe the partner for free stickers. */ commission_earned: number; /** Sales or money exist, so the price can't change any more. */ locked: boolean };
export type Partner = { id: string; name: string; kind: "shop" | "salesperson" | "other"; phone: string; email: string; note: string; active: number; created_by: string; created_at: number };
export type PartnerInput = Pick<Partner, "name" | "kind" | "phone" | "email" | "note">;
/** key is "p12" from partner_payments or "b5" from batch_payments (Paid now deals). */
export type PartnerPayment = { key: string; direction: "in" | "out"; amount: number; note: string; created_by: string; created_at: number; cancelled_at: number | null };
export type PartnerActivity = { month: number; latest: { serial: number; activated_at: number }[] };
export type NumberRange = { key: string; first: number; last: number };
export type RangeTag = { serial: number; blocked: number; activated: number; channel: string; batch: string; partner: string | null };
export type BatchInput = Pick<Batch, "name" | "contact_name" | "contact_phone" | "note" | "customer_price" | "my_price" | "free_months" | "free_days" | "keep_price" | "keep_currency">;
export type Payment = { id: number; batch_id: string; amount: number; note: string; created_by: string; created_at: number; cancelled_at: number | null };
export type Staff = { email: string; role: "admin" | "manager"; can_create: number; can_money: number; can_stickers: number; added_by: string; created_at: number };
export type Refund = { id: string; payment_id: string; order_id: string; tag_id: string | null; amount: number; currency: string; amount_inr: number; full: number; created_at: number; /** A WhatsApp renewal, not a payment to keep a sticker. */ whatsapp?: number | null };
export type AdminOrder = { refunded_inr: number; refund_state: number | null; country: string; currency: string; amount_inr: number | null; id: string; payment_id: string; delivery: string; theme: string; quantity: number; amount: number; buyer_phone: string; created_at: number; emails: string | null; set_up: number; total: number };
export type AdminTag = Tag & { blocked_at: number | null; serial: number | null; batch_name?: string | null };
export type Customer = {
  /** Account ID, or an order ID for a buyer who has never signed in. */
  key: string;
  user_id: string | null;
  name: string;
  email: string;
  since: number;
  phone: string;
  stickers: number;
  active: number;
  on_free: number;
  unpaid: number;
  paid: number;
  country: string;
  /** Newest answer about offers: 1 yes, 0 no, null never answered. */
  email_ok: number | null;
  whatsapp_ok: number | null;
};
export type CustomerTag = AdminTag & { batch_name: string | null; last_scan: number | null; scans_30: number; kept_amount: number | null; kept_currency: string | null; reminders: string | null; payment_id: string | null };
export const CUSTOMER_FILTERS = { all: "1", stickers: "stickers > 0", free: "on_free > 0", unpaid: "unpaid > 0", none: "stickers = 0", email: "email_ok = 1", whatsapp: "whatsapp_ok = 1" } as const;
export type CustomerFilter = keyof typeof CUSTOMER_FILTERS;

// An owner or a setup date means someone activated it, even if it was handed on and is waiting for the new owner.
const ACTIVATED = "(tags.owner_id IS NOT NULL OR tags.activated_at IS NOT NULL)";

const withMoney = (b: Batch & BatchCounts): BatchStats => {
  const rule = saleRule(b.channel);
  const counted = rule === "report" ? Math.max(0, b.sold - b.returned) : rule === "activation" ? b.activated : rule === "upfront" ? b.quantity : 0;
  const earned = counted * b.my_price;
  const locked = b.channel === "free" ? b.kept > 0 : b.my_price > 0 && (rule === "upfront" ? b.received > 0 : counted > 0);
  return { ...b, counted, earned, due: earned - b.received, commission_earned: b.kept * b.commission, locked };
};

/** Rupee value of a row in orders or tag_payments, whatever currency was paid, minus what was refunded. */
const INR = (t: string) => `(COALESCE(${t}.amount_inr, CASE WHEN ${t}.currency = 'INR' THEN ${t}.amount ELSE 0 END) - ${t}.refunded_inr)`;

/** Batches with their counts: all of them, one, or one partner's (the ID is then bound twice). */
const batchSelect = (only?: "one" | "partner") => `SELECT batches.*, COALESCE(c.activated, 0) AS activated, COALESCE(c.blocked, 0) AS blocked, COALESCE(c.on_free, 0) AS on_free,
    COALESCE(c.ended, 0) AS ended, COALESCE(c.kept, 0) AS kept, COALESCE(c.kept_amount, 0) AS kept_amount,
    (SELECT COALESCE(SUM(amount), 0) FROM batch_payments WHERE batch_id = batches.id AND cancelled_at IS NULL) AS received
  FROM batches LEFT JOIN (
    SELECT tags.batch_id, SUM(${ACTIVATED}) AS activated, SUM(tags.blocked_at IS NOT NULL) AS blocked,
      SUM(COALESCE(tags.free_until, 0) > unixepoch() * 1000 AND tags.paid_at IS NULL AND tags.refunded_at IS NULL) AS on_free,
      SUM(tags.paid_at IS NULL AND (tags.refunded_at IS NOT NULL OR (tags.free_until IS NOT NULL AND tags.free_until <= unixepoch() * 1000))) AS ended,
      SUM(tags.paid_at IS NOT NULL) AS kept, SUM(CASE WHEN p.paid_at IS NOT NULL THEN ${INR("p")} ELSE 0 END) AS kept_amount
    FROM tags LEFT JOIN tag_payments p ON p.tag_id = tags.id WHERE ${only === "one" ? "tags.batch_id = ?" : only ? "tags.batch_id IN (SELECT id FROM batches WHERE partner_id = ?)" : "tags.batch_id IS NOT NULL"} GROUP BY tags.batch_id
  ) c ON c.batch_id = batches.id ${only === "one" ? "WHERE batches.id = ?" : only ? "WHERE batches.partner_id = ?" : ""}`;

/** Turns stickers into ranges such as 31 to 60. Neighbouring numbers with the same key join up.
 * CROSS JOIN makes the database start from the few matching batches instead of reading every sticker. */
const rangesOf = (key: string, where: string) => `SELECT key, MIN(serial) AS first, MAX(serial) AS last FROM (
    SELECT ${key} AS key, tags.serial, tags.serial - ROW_NUMBER() OVER (PARTITION BY ${key} ORDER BY tags.serial) AS run
    FROM batches CROSS JOIN tags ON tags.batch_id = batches.id WHERE tags.serial IS NOT NULL AND ${where}
  ) GROUP BY key, run ORDER BY first`;

/**
 * Everyone with an account, plus website buyers who have never signed in (matched by order email).
 * Each table is read once and grouped, so the cost grows in line with the number of customers.
 * Looking things up per customer instead makes it grow with the square: test/budget.test.mjs guards this.
 */
const CUSTOMERS = `WITH mail AS (
    SELECT DISTINCT e.order_id, u.id AS key FROM order_emails e JOIN users u ON u.email = e.email
  ), guest AS (
    SELECT o.id, COALESCE((SELECT MIN(email) FROM order_emails WHERE order_id = o.id), '') AS email FROM orders o WHERE o.id NOT IN (SELECT order_id FROM mail)
  ), owned AS (
    SELECT order_id, key, '' AS email, 0 AS is_guest FROM mail
    UNION ALL
    SELECT id, MIN(id) OVER (PARTITION BY CASE WHEN email = '' THEN id ELSE email END), email, 1 FROM guest
  ), bought AS (
    SELECT w.key, w.is_guest, w.email, SUM(${INR("o")}) AS paid, MIN(o.created_at) AS first_at, MAX(o.country) AS country, MAX(o.buyer_phone) AS phone
    FROM owned w JOIN orders o ON o.id = w.order_id GROUP BY w.key
  ), holds AS (
    SELECT owner_id AS key, id AS tag_id FROM tags WHERE owner_id IS NOT NULL
    UNION ALL
    SELECT w.key, t.id FROM owned w JOIN tags t ON t.order_id = w.order_id WHERE +t.owner_id IS NULL AND t.status != 'unactivated'
  ), has AS (
    -- phone comes from the newest sticker that has one (SQLite takes it from the MAX row)
    SELECT h.key, t.phone, MAX(CASE WHEN t.phone != '' THEN t.updated_at END), COUNT(*) AS stickers,
      SUM(t.status = 'active' AND t.blocked_at IS NULL AND t.refunded_at IS NULL AND (t.paid_at IS NOT NULL OR t.free_until IS NULL OR t.free_until + t.extra_days * 86400000 > unixepoch() * 1000)) AS active,
      SUM(t.paid_at IS NULL AND t.refunded_at IS NULL AND COALESCE(t.free_until, 0) > unixepoch() * 1000) AS on_free,
      SUM(t.paid_at IS NULL AND (t.refunded_at IS NOT NULL OR (t.free_until IS NOT NULL AND t.free_until <= unixepoch() * 1000))) AS unpaid,
      SUM(CASE WHEN k.paid_at IS NOT NULL THEN ${INR("k")} ELSE 0 END) AS kept
    FROM holds h JOIN tags t ON t.id = h.tag_id LEFT JOIN tag_payments k ON k.tag_id = t.id GROUP BY h.key
  ), said_email AS (SELECT user_id, granted, MAX(id) FROM consents WHERE channel = 'email' GROUP BY user_id
  ), said_whatsapp AS (SELECT user_id, granted, MAX(id) FROM consents WHERE channel = 'whatsapp' GROUP BY user_id
  ), people AS (
    SELECT id AS key, id AS user_id, COALESCE(name, '') AS name, email, created_at AS since, country FROM users
    UNION ALL
    SELECT key, NULL, '', email, first_at, country FROM bought WHERE is_guest = 1
  ), customers AS (
    SELECT p.key, p.user_id, p.name, p.email, p.since, COALESCE(NULLIF(p.country, ''), b.country, '') AS country,
      COALESCE(NULLIF(h.phone, ''), b.phone, '') AS phone,
      COALESCE(h.stickers, 0) AS stickers, COALESCE(h.active, 0) AS active, COALESCE(h.on_free, 0) AS on_free, COALESCE(h.unpaid, 0) AS unpaid,
      COALESCE(b.paid, 0) + COALESCE(h.kept, 0) AS paid, e.granted AS email_ok, w.granted AS whatsapp_ok
    FROM people p LEFT JOIN bought b ON b.key = p.key LEFT JOIN has h ON h.key = p.key
      LEFT JOIN said_email e ON e.user_id = p.user_id LEFT JOIN said_whatsapp w ON w.user_id = p.user_id
  )`;

// One customer's own orders and stickers, for their page. p has key, user_id and email.
const MY_ORDERS = "o.id IN (SELECT p.key UNION SELECT order_id FROM order_emails WHERE email = p.email AND p.email != '')";
const MY_TAGS = `t.id IN (SELECT id FROM tags WHERE owner_id = p.user_id
    UNION SELECT x.id FROM orders o JOIN tags x ON x.order_id = o.id WHERE ${MY_ORDERS} AND +x.owner_id IS NULL AND x.status != 'unactivated')`;

export const createAdminDb = (db: D1Database) => ({
  // ---------- team ----------
  async getStaff(email: string) {
    return db.prepare("SELECT * FROM staff WHERE email = ?").bind(email.toLowerCase()).first<Staff>();
  },
  async listStaff() {
    return (await db.prepare("SELECT * FROM staff ORDER BY role, email").all<Staff>()).results;
  },
  async saveStaff(s: Omit<Staff, "created_at">) {
    await db
      .prepare(
        `INSERT INTO staff (email, role, can_create, can_money, can_stickers, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (email) DO UPDATE SET role = excluded.role, can_create = excluded.can_create,
           can_money = excluded.can_money, can_stickers = excluded.can_stickers`
      )
      .bind(s.email, s.role, s.can_create, s.can_money, s.can_stickers, s.added_by, now())
      .run();
  },
  async removeStaff(email: string) {
    await db.prepare("DELETE FROM staff WHERE email = ?").bind(email).run();
  },
  async log(email: string, action: string) {
    await db.prepare("INSERT INTO admin_log (email, action, created_at) VALUES (?, ?, ?)").bind(email, action, now()).run();
  },
  async recentLog(limit = 40) {
    return (await db.prepare("SELECT * FROM admin_log ORDER BY id DESC LIMIT ?").bind(limit).all<{ email: string; action: string; created_at: number }>()).results;
  },

  // ---------- summary ----------
  async totals(monthStart: number) {
    const [tags, orders, received, kept] = await db.batch<Record<string, number>>([
      db
        .prepare(
          `SELECT COUNT(*) AS total, COALESCE(SUM(${ACTIVATED}), 0) AS activated,
             COALESCE(SUM(tags.blocked_at IS NOT NULL), 0) AS blocked,
             COALESCE(SUM(NOT ${ACTIVATED} AND tags.blocked_at IS NULL), 0) AS waiting,
             COALESCE(SUM(tags.activated_at >= ?), 0) AS activated_month,
             COALESCE(SUM(tags.order_id IS NOT NULL), 0) AS web_total,
             COALESCE(SUM(tags.order_id IS NOT NULL AND ${ACTIVATED}), 0) AS web_activated
           FROM tags`
        )
        .bind(monthStart),
      db
        .prepare(
          `SELECT COUNT(*) AS orders, COALESCE(SUM(${INR("orders")}), 0) AS amount, COALESCE(SUM(quantity), 0) AS stickers,
             COALESCE(SUM(CASE WHEN created_at >= ? THEN ${INR("orders")} END), 0) AS amount_month FROM orders`
        )
        .bind(monthStart),
      db
        .prepare(
          `SELECT (SELECT COALESCE(SUM(amount), 0) FROM batch_payments WHERE cancelled_at IS NULL AND created_at >= ?1)
             + (SELECT COALESCE(SUM(amount), 0) FROM partner_payments WHERE direction = 'in' AND cancelled_at IS NULL AND created_at >= ?1) AS month`
        )
        .bind(monthStart),
      db.prepare(`SELECT COALESCE(SUM(${INR("tag_payments")}), 0) AS total, COALESCE(SUM(CASE WHEN paid_at >= ? THEN ${INR("tag_payments")} END), 0) AS month FROM tag_payments WHERE paid_at IS NOT NULL`).bind(monthStart),
    ]);
    // Asked separately so the overview keeps working before migration 0010.
    const renewals = await db
      .prepare(`SELECT COALESCE(SUM(${INR("whatsapp_payments")}), 0) AS total, COALESCE(SUM(CASE WHEN paid_at >= ? THEN ${INR("whatsapp_payments")} END), 0) AS month, COUNT(*) AS n FROM whatsapp_payments WHERE paid_at IS NOT NULL`)
      .bind(monthStart)
      .first<{ total: number; month: number; n: number }>()
      .catch((error) => { if (/no such table/i.test(String(error))) return null; throw error; });
    return { tags: tags.results[0], orders: orders.results[0], receivedMonth: received.results[0].month, kept: kept.results[0], renewals: renewals ?? { total: 0, month: 0, n: 0 } };
  },
  async listRefunds() {
    const plain = "SELECT * FROM refunds ORDER BY created_at DESC LIMIT 20";
    try {
      return (await db.prepare("SELECT r.*, (SELECT 1 FROM whatsapp_payments w WHERE w.order_id = r.order_id) AS whatsapp FROM refunds r ORDER BY created_at DESC LIMIT 20").all<Refund>()).results;
    } catch (error) {
      if (/no such table/i.test(String(error))) return (await db.prepare(plain).all<Refund>()).results; // before migration 0010
      throw error;
    }
  },
  async refundTotal() {
    return (await db.prepare("SELECT COALESCE(SUM(amount_inr), 0) AS n FROM refunds").first<{ n: number }>())!.n;
  },
  async listOrders(limit: number, offset: number) {
    const { results } = await db
      .prepare(
        `SELECT orders.*, (SELECT MAX(full) FROM refunds WHERE payment_id = orders.payment_id) AS refund_state, (SELECT GROUP_CONCAT(email, ', ') FROM order_emails WHERE order_id = orders.id) AS emails,
           (SELECT COUNT(*) FROM tags WHERE tags.order_id = orders.id) AS total,
           (SELECT COUNT(*) FROM tags WHERE tags.order_id = orders.id AND ${ACTIVATED}) AS set_up
         FROM orders ORDER BY created_at DESC LIMIT ? OFFSET ?`
      )
      .bind(limit, offset)
      .all<AdminOrder>();
    return results;
  },

  /** For the overview: is anyone waiting for a reminder, and is sending going wrong? */
  async reminderHealth() {
    return (await db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM tags WHERE free_until > ?1 AND paid_at IS NULL) AS on_free,
           (SELECT COUNT(*) FROM reminders WHERE sent_at > ?2) AS sent_30,
           (SELECT COUNT(*) FROM reminders WHERE sent_at IS NULL AND tried_at > ?3) AS failing`
      )
      .bind(now(), now() - 30 * 86_400_000, now() - 2 * 86_400_000)
      .first<{ on_free: number; sent_30: number; failing: number }>())!;
  },

  // ---------- customers ----------
  /** q matches name, email, phone, vehicle number or sticker ID. */
  async listCustomers(q: string, filter: CustomerFilter, country: string, limit: number, offset: number) {
    const text = q.toLowerCase();
    const compact = q.replace(/[\s-]/g, "").toLowerCase();
    const digits = /^[+\d\s()-]{4,}$/.test(q) ? q.replace(/\D/g, "") : "";
    const { results } = await db
      .prepare(
        `${CUSTOMERS} SELECT * FROM customers WHERE ${CUSTOMER_FILTERS[filter]} AND (?6 = '' OR country = ?6) AND (?1 = ''
           OR INSTR(LOWER(name), ?1) OR INSTR(LOWER(email), ?1)
           OR (?3 != '' AND (INSTR(phone, ?3)
             OR key IN (SELECT w.key FROM owned w JOIN orders o ON o.id = w.order_id WHERE INSTR(o.buyer_phone, ?3))
             OR key IN (SELECT h.key FROM holds h JOIN tags t ON t.id = h.tag_id WHERE INSTR(t.phone, ?3) OR INSTR(t.whatsapp_phone, ?3))))
           OR key IN (SELECT h.key FROM holds h JOIN tags t ON t.id = h.tag_id WHERE t.id = ?2
             OR (t.vehicle_no != '' AND INSTR(LOWER(REPLACE(REPLACE(t.vehicle_no, ' ', ''), '-', '')), ?2))))
         ORDER BY since DESC, key LIMIT ?4 OFFSET ?5`
      )
      .bind(text, compact, digits, limit, offset, country)
      .all<Customer>();
    return results;
  },
  async customerCountries() {
    const { results } = await db.prepare("SELECT country, COUNT(*) AS n FROM users WHERE country != '' GROUP BY country ORDER BY n DESC").all<{ country: string; n: number }>();
    return results;
  },
  /** People whose newest answer is yes, with the address they agreed for. */
  async listOfferYes(channel: "email" | "whatsapp") {
    const { results } = await db
      .prepare(
        `SELECT c.*, COALESCE(u.name, '') AS name, COALESCE(NULLIF(u.country, ''), c.country) AS country FROM consents c JOIN users u ON u.id = c.user_id
         WHERE c.id IN (SELECT MAX(id) FROM consents WHERE channel = ? GROUP BY user_id) AND c.granted = 1 ORDER BY c.id`
      )
      .bind(channel)
      .all<Consent & { name: string }>();
    return results;
  },
  async customerCounts(monthStart: number) {
    return (await db
      .prepare(
        `${CUSTOMERS} SELECT COUNT(*) AS total, COALESCE(SUM(since >= ?), 0) AS month, COALESCE(SUM(active > 0), 0) AS active, COALESCE(SUM(unpaid > 0), 0) AS unpaid FROM customers`
      )
      .bind(monthStart)
      .first<Record<"total" | "month" | "active" | "unpaid", number>>())!;
  },
  async getCustomer(key: string) {
    return db.prepare(`${CUSTOMERS} SELECT * FROM customers WHERE key = ?`).bind(key).first<Customer>();
  },
  async customerDetails(c: Customer) {
    const person = "WITH p AS (SELECT ?1 AS key, ?2 AS user_id, ?3 AS email)";
    const [tags, orders, consents] = await db.batch([
      db
        .prepare(
          `${person} SELECT t.*, b.name AS batch_name, k.amount AS kept_amount, k.currency AS kept_currency, k.payment_id,
             (SELECT GROUP_CONCAT(stage || ':' || COALESCE(sent_at, 0)) FROM reminders WHERE tag_id = t.id AND user_id = t.owner_id) AS reminders,
             (SELECT MAX(created_at) FROM scans WHERE tag_id = t.id AND action = 'view') AS last_scan,
             (SELECT COUNT(*) FROM scans WHERE tag_id = t.id AND action = 'view' AND created_at >= ?4) AS scans_30
           FROM p JOIN tags t ON ${MY_TAGS} LEFT JOIN batches b ON b.id = t.batch_id
             LEFT JOIN tag_payments k ON k.tag_id = t.id AND k.paid_at IS NOT NULL
           ORDER BY t.activated_at DESC LIMIT 200`
        )
        .bind(c.key, c.user_id, c.email, now() - 30 * 86_400_000),
      db
        .prepare(
          `${person} SELECT o.*, (SELECT MAX(full) FROM refunds WHERE payment_id = o.payment_id) AS refund_state, (SELECT GROUP_CONCAT(email, ', ') FROM order_emails WHERE order_id = o.id) AS emails,
             (SELECT COUNT(*) FROM tags WHERE tags.order_id = o.id) AS total,
             (SELECT COUNT(*) FROM tags WHERE tags.order_id = o.id AND ${ACTIVATED}) AS set_up
           FROM p JOIN orders o ON ${MY_ORDERS} ORDER BY o.created_at DESC LIMIT 200`
        )
        .bind(c.key, c.user_id, c.email),
      db.prepare("SELECT * FROM consents WHERE user_id = ? ORDER BY id DESC LIMIT 50").bind(c.user_id),
    ]);
    return { tags: tags.results as CustomerTag[], orders: orders.results as AdminOrder[], consents: consents.results as Consent[] };
  },

  // ---------- countries ----------
  async saveMarket(m: Market) {
    await db.batch([
      db
        .prepare("INSERT INTO markets (country, currency, updated_at) VALUES (?, ?, ?) ON CONFLICT (country) DO UPDATE SET currency = excluded.currency, updated_at = excluded.updated_at")
        .bind(m.country, m.currency, now()),
      ...PRODUCT_IDS.map((id) =>
        db
          .prepare("INSERT INTO market_products (country, product, enabled, price) VALUES (?, ?, ?, ?) ON CONFLICT (country, product) DO UPDATE SET enabled = excluded.enabled, price = excluded.price")
          .bind(m.country, id, m.products[id].on ? 1 : 0, m.products[id].price)
      ),
    ]);
  },
  /** Before migration 0010 the page doesn't show these, so this isn't called. */
  async saveMarketAlerts(country: string, alerts: boolean, whatsapp: boolean, year: number) {
    await db.prepare("UPDATE markets SET alerts = ?, whatsapp_alerts = ?, whatsapp_year = ? WHERE country = ?").bind(alerts ? 1 : 0, whatsapp ? 1 : 0, year, country).run();
  },
  async removeMarket(country: string) {
    await db.batch([db.prepare("DELETE FROM market_products WHERE country = ?").bind(country), db.prepare("DELETE FROM markets WHERE country = ?").bind(country)]);
  },
  /** Website sales per country. Orders from before countries were recorded have ''. */
  async salesByCountry() {
    const { results } = await db.prepare(`SELECT country, COUNT(*) AS orders, SUM(${INR("orders")}) AS amount FROM orders GROUP BY country ORDER BY amount DESC`).all<{ country: string; orders: number; amount: number }>();
    return results;
  },

  // ---------- batches ----------
  async listBatches() {
    const { results } = await db.prepare(`${batchSelect()} ORDER BY batches.created_at DESC`).all<Batch & BatchCounts>();
    return results.map(withMoney);
  },
  async getBatch(id: string) {
    const row = await db.prepare(batchSelect("one")).bind(id, id).first<Batch & BatchCounts>();
    return row ? withMoney(row) : null;
  },
  /** Saves the batch and all its stickers together, or nothing. */
  async createBatch(input: BatchInput & { channel: Channel; theme: string; quantity: number; created_by: string }) {
    const ts = now();
    const id = `b_${new Date(ts).toISOString().slice(0, 10).replace(/-/g, "")}_${randomId(5)}`;
    const ids = new Set<string>();
    while (ids.size < input.quantity) ids.add(randomId());
    await db.batch([
      db
        .prepare(
          `INSERT INTO batches (id, name, channel, theme, quantity, created_at, contact_name, contact_phone, note, customer_price, my_price, created_by, free_months, keep_price, keep_currency, free_days)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, input.name, input.channel, input.theme, input.quantity, ts, input.contact_name, input.contact_phone, input.note, input.customer_price, input.my_price, input.created_by, input.free_months, input.keep_price, input.keep_currency, input.free_days),
      // Takes the next numbers. All of this is one transaction, so two batches can never share one.
      db.prepare("UPDATE sticker_counter SET last = last + ?").bind(input.quantity),
      // One statement for any size: the IDs travel as a JSON list.
      db
        .prepare(
          `INSERT INTO tags (id, batch_id, print_batch, serial, theme, created_at, updated_at)
           SELECT value, ?1, ?1, (SELECT last FROM sticker_counter) - ?2 + key + 1, ?3, ?4, ?4 FROM json_each(?5)`
        )
        .bind(id, input.quantity, input.theme, ts, JSON.stringify([...ids])),
    ]);
    return id;
  },
  async updateBatch(id: string, input: BatchInput & { commission: number }, money: boolean) {
    await db
      .prepare(
        `UPDATE batches SET name = ?, contact_name = ?, contact_phone = ?, note = ?${money ? ", customer_price = ?, my_price = ?, free_months = ?, free_days = ?, keep_price = ?, keep_currency = ?, commission = ?" : ""} WHERE id = ?`
      )
      .bind(input.name, input.contact_name, input.contact_phone, input.note, ...(money ? [input.customer_price, input.my_price, input.free_months, input.free_days, input.keep_price, input.keep_currency, input.commission] : []), id)
      .run();
  },
  async setSold(id: string, sold: number, returned: number) {
    await db.prepare("UPDATE batches SET sold = ?, returned = ? WHERE id = ?").bind(sold, returned, id).run();
  },
  /** Removes a batch and its stickers for good. Does nothing if one was activated or given to a partner, or a sale or payment is recorded. */
  async deleteBatch(id: string) {
    // Checked inside every statement, so a sticker activated at the same moment is never lost.
    const unused = `EXISTS (SELECT 1 FROM batches b WHERE b.id = ?1 AND b.sold = 0 AND b.partner_id IS NULL)
      AND NOT EXISTS (SELECT 1 FROM tags WHERE tags.print_batch = ?1 AND tags.batch_id != ?1)
      AND NOT EXISTS (SELECT 1 FROM tags WHERE tags.batch_id = ?1 AND ${ACTIVATED})
      AND NOT EXISTS (SELECT 1 FROM batch_payments p WHERE p.batch_id = ?1 AND p.cancelled_at IS NULL)`;
    const results = await db.batch([
      db.prepare(`DELETE FROM scans WHERE tag_id IN (SELECT id FROM tags WHERE batch_id = ?1) AND ${unused}`).bind(id),
      db.prepare(`DELETE FROM tags WHERE batch_id = ?1 AND ${unused}`).bind(id),
      db.prepare(`DELETE FROM batch_payments WHERE batch_id = ?1 AND ${unused}`).bind(id),
      db.prepare(`DELETE FROM batches WHERE id = ?1 AND ${unused}`).bind(id),
    ]);
    return results[3].meta.changes > 0;
  },
  async batchTags(id: string) {
    return (await db.prepare("SELECT * FROM tags WHERE batch_id = ? ORDER BY serial, id").bind(id).all<AdminTag>()).results;
  },
  /** Everything printed in this batch, wherever it is now. Batches from before numbers have none. */
  async printedTags(id: string) {
    return (await db.prepare("SELECT * FROM tags WHERE print_batch = ? ORDER BY serial").bind(id).all<AdminTag>()).results;
  },
  /** Turns every sticker nobody has activated off or back on. */
  async blockUnused(id: string, block: boolean) {
    const result = await db
      .prepare(`UPDATE tags SET blocked_at = ?, updated_at = ? WHERE batch_id = ? AND NOT ${ACTIVATED} AND blocked_at IS ${block ? "" : "NOT "}NULL`)
      .bind(block ? now() : null, now(), id)
      .run();
    return result.meta.changes;
  },
  async listPayments(batchId: string) {
    return (await db.prepare("SELECT * FROM batch_payments WHERE batch_id = ? ORDER BY id DESC").bind(batchId).all<Payment>()).results;
  },
  /** Customers who paid to keep a free sticker from this batch. */
  async listKept(batchId: string) {
    return (
      await db
        .prepare("SELECT p.tag_id, p.amount, p.currency, p.amount_inr, p.payment_id, p.paid_at FROM tag_payments p JOIN tags t ON t.id = p.tag_id WHERE t.batch_id = ? AND p.paid_at IS NOT NULL ORDER BY p.paid_at DESC LIMIT 100")
        .bind(batchId)
        .all<KeepPayment>()
    ).results;
  },
  async addPayment(batchId: string, amount: number, note: string, by: string) {
    await db.prepare("INSERT INTO batch_payments (batch_id, amount, note, created_by, created_at) VALUES (?, ?, ?, ?, ?)").bind(batchId, amount, note, by, now()).run();
  },
  async cancelPayment(batchId: string, paymentId: number) {
    const r = await db.prepare("UPDATE batch_payments SET cancelled_at = ? WHERE id = ? AND batch_id = ? AND cancelled_at IS NULL").bind(now(), paymentId, batchId).run();
    return r.meta.changes > 0;
  },

  // ---------- partners ----------
  async listPartners() {
    return (await db.prepare("SELECT * FROM partners ORDER BY active DESC, name COLLATE NOCASE").all<Partner>()).results;
  },
  async getPartner(id: string) {
    return db.prepare("SELECT * FROM partners WHERE id = ?").bind(id).first<Partner>();
  },
  async partnerByEmail(email: string) {
    return db.prepare("SELECT * FROM partners WHERE email = ? AND email != ''").bind(email).first<Partner>();
  },
  async addPartner(p: PartnerInput, by: string) {
    const id = `p_${randomId(8)}`;
    await db.prepare("INSERT INTO partners (id, name, kind, phone, email, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(id, p.name, p.kind, p.phone, p.email, p.note, by, now()).run();
    return id;
  },
  async updatePartner(id: string, p: PartnerInput) {
    await db.prepare("UPDATE partners SET name = ?, kind = ?, phone = ?, email = ?, note = ? WHERE id = ?").bind(p.name, p.kind, p.phone, p.email, p.note, id).run();
  },
  async setPartnerActive(id: string, active: boolean) {
    await db.prepare("UPDATE partners SET active = ? WHERE id = ?").bind(active ? 1 : 0, id).run();
  },
  async partnerBatches(id: string) {
    const { results } = await db.prepare(`${batchSelect("partner")} ORDER BY batches.created_at DESC`).bind(id, id).all<Batch & BatchCounts>();
    return results.map(withMoney);
  },
  async partnerPayments(id: string) {
    return (
      await db
        .prepare(
          `SELECT 'p' || id AS key, direction, amount, note, created_by, created_at, cancelled_at FROM partner_payments WHERE partner_id = ?1
           UNION ALL
           SELECT 'b' || p.id, 'in', p.amount, p.note, p.created_by, p.created_at, p.cancelled_at FROM batches b JOIN batch_payments p ON p.batch_id = b.id WHERE b.partner_id = ?1
           ORDER BY created_at DESC, key DESC`
        )
        .bind(id)
        .all<PartnerPayment>()
    ).results;
  },
  /** Totals from partner_payments only: batches already carry their own payments. */
  paidOf(payments: PartnerPayment[]): PartnerPaid {
    const sum = (d: "in" | "out") => payments.reduce((n, m) => n + (m.key[0] === "p" && m.direction === d && !m.cancelled_at ? m.amount : 0), 0);
    return { in: sum("in"), out: sum("out") };
  },
  /** The same totals for every partner at once. */
  async allPaid() {
    const { results } = await db
      .prepare("SELECT partner_id, SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END) AS paid_in, SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END) AS paid_out FROM partner_payments WHERE cancelled_at IS NULL GROUP BY partner_id")
      .all<{ partner_id: string; paid_in: number; paid_out: number }>();
    return new Map<string, PartnerPaid>(results.map((r) => [r.partner_id, { in: r.paid_in, out: r.paid_out }]));
  },
  async addPartnerPayment(id: string, direction: "in" | "out", amount: number, note: string, by: string) {
    await db.prepare("INSERT INTO partner_payments (partner_id, direction, amount, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, direction, amount, note, by, now()).run();
  },
  async cancelPartnerPayment(id: string, key: string) {
    const n = Number(key.slice(1));
    const r = await (key[0] === "p"
      ? db.prepare("UPDATE partner_payments SET cancelled_at = ? WHERE id = ? AND partner_id = ? AND cancelled_at IS NULL").bind(now(), n, id)
      : db.prepare("UPDATE batch_payments SET cancelled_at = ? WHERE id = ? AND batch_id IN (SELECT id FROM batches WHERE partner_id = ?) AND cancelled_at IS NULL").bind(now(), n, id)
    ).run();
    return r.meta.changes > 0;
  },
  /** Numbers and dates only, because the partner sees this. */
  async partnerActivity(id: string, monthStart: number): Promise<PartnerActivity> {
    const from = "FROM batches CROSS JOIN tags ON tags.batch_id = batches.id WHERE batches.partner_id = ?1 AND tags.serial IS NOT NULL";
    const [month, latest] = await db.batch<{ n: number; serial: number; activated_at: number }>([
      db.prepare(`SELECT COUNT(*) AS n ${from} AND tags.activated_at >= ?2`).bind(id, monthStart),
      db.prepare(`SELECT tags.serial, tags.activated_at ${from} AND tags.activated_at IS NOT NULL ORDER BY tags.activated_at DESC LIMIT 10`).bind(id),
    ]);
    return { month: month.results[0].n, latest: latest.results };
  },
  /** Numbers still with us and ready to give, per design. */
  async readyNumbers() {
    return (await db.prepare(rangesOf("tags.theme", `batches.channel = 'stock' AND tags.blocked_at IS NULL AND NOT ${ACTIVATED}`)).all<NumberRange>()).results;
  },
  /** Numbers in each partner batch. key is the batch ID. */
  async partnerNumbers(partnerId?: string) {
    const q = db.prepare(rangesOf("tags.batch_id", partnerId ? "batches.partner_id = ?" : "batches.partner_id IS NOT NULL"));
    return (await (partnerId ? q.bind(partnerId) : q).all<NumberRange>()).results;
  },
  /** Activated although we never recorded who took them. */
  async activatedStock() {
    return (await db.prepare(`SELECT tags.id, tags.serial FROM batches CROSS JOIN tags ON tags.batch_id = batches.id WHERE batches.channel = 'stock' AND ${ACTIVATED} ORDER BY tags.serial LIMIT 50`).all<{ id: string; serial: number }>()).results;
  },
  async rangeTags(first: number, last: number) {
    return (
      await db
        .prepare(
          `SELECT tags.serial, tags.blocked_at IS NOT NULL AS blocked, ${ACTIVATED} AS activated, b.channel, b.name AS batch, p.name AS partner
           FROM tags JOIN batches b ON b.id = tags.batch_id LEFT JOIN partners p ON p.id = b.partner_id WHERE tags.serial BETWEEN ? AND ? ORDER BY tags.serial`
        )
        .bind(first, last)
        .all<RangeTag>()
    ).results;
  },
  /**
   * Gives a range of stock to a partner: a new batch holds the deal, and the stickers move into it.
   * All or nothing. If any sticker was given, turned off or (for free deals) activated a moment ago, nothing happens.
   */
  async giveStickers(g: { partner: Partner; first: number; last: number; deal: Deal; customer_price: number; my_price: number; commission: number; free_months: number; free_days: number | null; keep_price: number; keep_currency: string; name: string; note: string; by: string }) {
    const ts = now();
    const id = `b_${new Date(ts).toISOString().slice(0, 10).replace(/-/g, "")}_${randomId(5)}`;
    const count = g.last - g.first + 1;
    const made = "EXISTS (SELECT 1 FROM batches WHERE id = ?1)";
    const results = await db.batch([
      db
        .prepare(
          `INSERT INTO batches (id, name, channel, theme, quantity, created_at, contact_name, contact_phone, note, customer_price, my_price, created_by, free_months, keep_price, keep_currency, partner_id, commission, free_days)
           SELECT ?1, ?2, ?3, MIN(tags.theme), COUNT(*), ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?19
           FROM tags JOIN batches b ON b.id = tags.batch_id
           WHERE tags.serial BETWEEN ?16 AND ?17 AND b.channel = 'stock' AND tags.blocked_at IS NULL${g.deal === "free" ? ` AND NOT ${ACTIVATED}` : ""}
           HAVING COUNT(*) = ?18`
        )
        .bind(id, g.name, DEALS[g.deal], ts, g.partner.name, g.partner.phone, g.note, g.customer_price, g.my_price, g.by, g.free_months, g.keep_price, g.keep_currency, g.partner.id, g.commission, g.first, g.last, count, g.free_days),
      db
        .prepare(
          `UPDATE batches SET quantity = quantity - (SELECT COUNT(*) FROM tags WHERE serial BETWEEN ?2 AND ?3 AND batch_id = batches.id)
           WHERE ${made} AND id IN (SELECT batch_id FROM tags WHERE serial BETWEEN ?2 AND ?3)`
        )
        .bind(id, g.first, g.last),
      db.prepare(`UPDATE tags SET batch_id = ?1 WHERE serial BETWEEN ?2 AND ?3 AND ${made}`).bind(id, g.first, g.last),
      ...(g.deal === "now" && g.my_price
        ? [db.prepare(`INSERT INTO batch_payments (batch_id, amount, note, created_by, created_at) SELECT ?1, ?2, 'Paid when taking the stickers', ?3, ?4 WHERE ${made}`).bind(id, g.my_price * count, g.by, ts)]
        : []),
    ]);
    return results[0].meta.changes ? id : null;
  },
  /** Unused stickers go back to the stock they were printed in. Activated ones stay with the partner for good. */
  async takeBack(batchId: string, first: number, last: number) {
    const mine = `tags.batch_id = ?1 AND tags.serial BETWEEN ?2 AND ?3 AND NOT ${ACTIVATED}`;
    const results = await db.batch([
      db
        .prepare(
          `UPDATE batches SET quantity = quantity + (CASE WHEN id = ?1 THEN -1 ELSE 1 END) * (SELECT COUNT(*) FROM tags WHERE ${mine} AND (batches.id = ?1 OR tags.print_batch = batches.id))
           WHERE EXISTS (SELECT 1 FROM batches x WHERE x.id = ?1 AND x.partner_id IS NOT NULL) AND (id = ?1 OR id IN (SELECT print_batch FROM tags WHERE ${mine}))`
        )
        .bind(batchId, first, last),
      db.prepare(`UPDATE tags SET batch_id = print_batch WHERE ${mine} AND EXISTS (SELECT 1 FROM batches x WHERE x.id = ?1 AND x.partner_id IS NOT NULL)`).bind(batchId, first, last),
    ]);
    return results[1].meta.changes;
  },
  /** Turns off lost stickers in a range. Active customers aren't touched. */
  async blockRange(batchId: string, first: number, last: number) {
    const r = await db.prepare(`UPDATE tags SET blocked_at = ?1, updated_at = ?1 WHERE batch_id = ?2 AND serial BETWEEN ?3 AND ?4 AND blocked_at IS NULL AND NOT ${ACTIVATED}`).bind(now(), batchId, first, last).run();
    return r.meta.changes;
  },

  // ---------- stickers ----------
  async findStickers(q: string) {
    const plain = q.replace(/[\s-]/g, "");
    const { results } = await db
      .prepare(`SELECT tags.*, batches.name AS batch_name FROM tags LEFT JOIN batches ON batches.id = tags.batch_id WHERE tags.id = ? OR tags.serial = ? OR (vehicle_no != '' AND REPLACE(REPLACE(vehicle_no, ' ', ''), '-', '') = ?) LIMIT 20`)
      .bind(plain.toLowerCase(), /^\d{1,9}$/.test(plain) ? Number(plain) : null, plain.toUpperCase())
      .all<AdminTag>();
    return results;
  },
  async setBlocked(id: string, blocked: boolean) {
    await db.prepare("UPDATE tags SET blocked_at = ?, updated_at = ? WHERE id = ?").bind(blocked ? now() : null, now(), id).run();
  },
});
export type AdminDb = ReturnType<typeof createAdminDb>;
