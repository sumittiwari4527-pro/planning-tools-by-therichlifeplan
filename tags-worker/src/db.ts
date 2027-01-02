// The only file that talks to D1. Moving to another database means rewriting this file.
import type { Consent, ConsentState, Channel } from "./consent";
import { periodOf, type Terms } from "./free-period";
import { DEFAULT_MARKETS, PRODUCT_IDS, type Market } from "./markets";
import { now, randomId } from "./util";

export type User = { id: string; google_sub: string; email: string; name: string | null; /** Missing until migration 0004 has run. */ country?: string };

export type TagStatus = "unactivated" | "active" | "disabled";

export type Tag = {
  id: string;
  type: string;
  status: TagStatus;
  owner_id: string | null;
  order_id: string | null;
  batch_id: string | null;
  theme: string;
  token_version: number;
  display_name: string;
  phone: string;
  email: string;
  vehicle_no: string;
  show_call: number;
  show_email: number;
  whatsapp_enabled: number;
  whatsapp_phone: string;
  emergency_enabled: number;
  emergency_name: string;
  emergency_phone: string;
  activated_at: number | null;
  /** Turned off by the admin team. Missing until migration 0002 has run. */
  blocked_at?: number | null;
  /** Free giveaway stickers: end of the free period, price to keep it, when it was paid. Missing until migration 0003 has run. */
  free_until?: number | null;
  /** Missing until migration 0009 has run. */
  extra_days?: number;
  keep_price?: number;
  paid_at?: number | null;
  /** Missing until migration 0004 has run. */
  keep_currency?: string;
  country?: string;
  time_zone?: string;
  /** The payment was returned. Cleared by paying again. Missing until migration 0006 has run. */
  refunded_at?: number | null;
  created_at: number;
  updated_at: number;
};

export type TagDetails = Pick<
  Tag,
  | "display_name"
  | "phone"
  | "email"
  | "vehicle_no"
  | "show_call"
  | "show_email"
  | "whatsapp_enabled"
  | "whatsapp_phone"
  | "emergency_enabled"
  | "emergency_name"
  | "emergency_phone"
>;

export type Order = {
  id: string;
  payment_id: string;
  delivery: "digital" | "physical";
  theme: string;
  quantity: number;
  amount: number;
  buyer_phone: string;
  open_activation: number;
  created_at: number;
  /** Missing until migration 0006 has run. */
  refunded_inr?: number;
};

export type TagPayment = { tag_id: string; order_id: string; amount: number; payment_id: string | null; created_at: number; paid_at: number | null; currency?: string };

/** Set for orders placed since countries were added. */
export type OrderPlace = { country: string; currency: string; amount_inr: number | null };
const missingSchema = (error: unknown) => /no such (table|column)/i.test(String(error));

export type OrderSummary = Order & { total: number; set_up: number; /** Fully refunded. */ refunded?: boolean };

export const SCAN_ACTIONS = ["view", "call", "whatsapp", "email", "emergency"] as const;
export type ScanAction = (typeof SCAN_ACTIONS)[number];

const DETAIL_COLUMNS = `display_name = ?, phone = ?, email = ?, vehicle_no = ?,
  show_call = ?, show_email = ?, whatsapp_enabled = ?, whatsapp_phone = ?,
  emergency_enabled = ?, emergency_name = ?, emergency_phone = ?`;

const detailValues = (d: TagDetails) => [
  d.display_name,
  d.phone,
  d.email,
  d.vehicle_no,
  d.show_call,
  d.show_email,
  d.whatsapp_enabled,
  d.whatsapp_phone,
  d.emergency_enabled,
  d.emergency_name,
  d.emergency_phone,
];

export const createDb = (db: D1Database) => ({
  // ---------- users & sessions ----------
  async upsertGoogleUser(sub: string, email: string, name: string | null): Promise<User> {
    const existing = await db.prepare("SELECT * FROM users WHERE google_sub = ?").bind(sub).first<User>();
    if (existing) {
      await db.prepare("UPDATE users SET email = ?, name = ? WHERE id = ?").bind(email, name, existing.id).run();
      return { ...existing, email, name };
    }
    const user: User = { id: crypto.randomUUID(), google_sub: sub, email, name };
    await db
      .prepare("INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(user.id, sub, email, name, now())
      .run();
    return user;
  },

  async createSession(sessionHash: string, userId: string, expiresAt: number) {
    await db
      .prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .bind(sessionHash, userId, expiresAt, now())
      .run();
  },

  async getSessionUser(sessionHash: string): Promise<User | null> {
    return db
      .prepare(
        `SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
         WHERE sessions.id = ? AND sessions.expires_at > ?`
      )
      .bind(sessionHash, now())
      .first<User>();
  },

  async deleteSession(sessionHash: string) {
    await db.prepare("DELETE FROM sessions WHERE id = ?").bind(sessionHash).run();
  },

  // ---------- orders ----------
  async getOrder(id: string) {
    return db.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<Order>();
  },

  async orderTags(orderId: string) {
    const { results } = await db
      .prepare("SELECT * FROM tags WHERE order_id = ? ORDER BY created_at, id")
      .bind(orderId)
      .all<Tag>();
    return results;
  },

  /**
   * Records a paid order once and creates its stickers (digital orders only; printed orders
   * are posted from stock). Safe to call again for the same order: returns what exists.
   */
  async createOrder(order: Omit<Order, "created_at">, emails: string[], stickerCount: number, place: OrderPlace) {
    const ts = now();
    const statements = [
      db
        .prepare(
          `INSERT INTO orders (id, payment_id, delivery, theme, quantity, amount, buyer_phone, open_activation, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(order.id, order.payment_id, order.delivery, order.theme, order.quantity, order.amount, order.buyer_phone, order.open_activation, ts),
      ...emails.map((email) =>
        db.prepare("INSERT OR IGNORE INTO order_emails (order_id, email) VALUES (?, ?)").bind(order.id, email.toLowerCase())
      ),
      ...Array.from({ length: stickerCount }, (_, i) =>
        db
          .prepare("INSERT INTO tags (id, order_id, theme, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
          .bind(randomId(), order.id, order.theme, ts + i, ts + i) // + i keeps a stable display order
      ),
    ];

    const where = db.prepare("UPDATE orders SET country = ?, currency = ?, amount_inr = ? WHERE id = ?").bind(place.country, place.currency, place.amount_inr, order.id);
    // Foreign currency must be saved with the order. Rupee orders also work before migration 0004.
    const inRupees = place.currency === "INR";
    if (!inRupees) statements.push(where);

    if (!(await this.getOrder(order.id))) {
      try {
        // One batch = one transaction: the order and all its stickers are saved together, or nothing is.
        await db.batch(statements);
      } catch (error) {
        // A parallel request may have saved the same order a moment earlier; that's fine.
        if (!(await this.getOrder(order.id))) throw error;
      }
      if (inRupees) await where.run().catch((error) => { if (!missingSchema(error)) console.error("Order country not saved", order.id, error); });
    }

    return { order: (await this.getOrder(order.id))!, tags: await this.orderTags(order.id) };
  },

  async isOrderEmail(orderId: string, email: string) {
    const row = await db
      .prepare("SELECT 1 AS ok FROM order_emails WHERE order_id = ? AND email = ?")
      .bind(orderId, email.toLowerCase())
      .first<{ ok: number }>();
    return !!row;
  },

  /** Stickers from orders bought with this email that nobody has activated yet. */
  async pendingTagsForEmail(email: string) {
    const { results } = await db
      .prepare(
        // CROSS JOIN keeps SQLite starting from this person's orders instead of every unused sticker.
        `SELECT tags.* FROM order_emails CROSS JOIN tags ON tags.order_id = order_emails.order_id
         WHERE order_emails.email = ? AND tags.status = 'unactivated' AND tags.owner_id IS NULL
         ORDER BY tags.created_at DESC`
      )
      .bind(email.toLowerCase())
      .all<Tag>();
    return results;
  },

  /** Orders bought with this email, with how many of their stickers are set up. */
  async ordersForEmail(email: string) {
    const { results } = await db
      .prepare(
        `SELECT orders.*, COUNT(tags.id) AS total, SUM(tags.status != 'unactivated') AS set_up
         FROM order_emails CROSS JOIN orders ON orders.id = order_emails.order_id
         LEFT JOIN tags ON tags.order_id = orders.id
         WHERE order_emails.email = ?
         GROUP BY orders.id ORDER BY orders.created_at DESC`
      )
      .bind(email.toLowerCase())
      .all<OrderSummary>();
    // Asked separately so accounts keep working before migration 0006.
    const refunded = results.some((o) => o.refunded_inr)
      ? new Set((await db.prepare("SELECT order_id FROM refunds WHERE full = 1 AND order_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(results.map((o) => o.id))).all<{ order_id: string }>()).results.map((r) => r.order_id))
      : new Set<string>();
    return results.map((o) => ({ ...o, refunded: refunded.has(o.id) }));
  },

  /** Quick check that the database is reachable and its tables exist. */
  async ping() {
    await db.prepare("SELECT id FROM orders LIMIT 1").first();
  },

  /** Lets the buyer cancel links shared for a sticker nobody has set up yet. */
  async cancelPendingLinks(tagId: string, buyerEmail: string) {
    const result = await db
      .prepare(
        `UPDATE tags SET token_version = token_version + 1, updated_at = ?
         WHERE id = ? AND status = 'unactivated' AND owner_id IS NULL
           AND order_id IN (SELECT order_id FROM order_emails WHERE email = ?)`
      )
      .bind(now(), tagId, buyerEmail.toLowerCase())
      .run();
    return result.meta.changes === 1;
  },

  /** Same, for every sticker in an order that nobody has set up yet. */
  async cancelOrderLinks(orderId: string) {
    await db
      .prepare(
        `UPDATE tags SET token_version = token_version + 1, updated_at = ?
         WHERE order_id = ? AND status = 'unactivated' AND owner_id IS NULL`
      )
      .bind(now(), orderId)
      .run();
  },

  async setOpenActivation(orderId: string, open: boolean) {
    await db.prepare("UPDATE orders SET open_activation = ? WHERE id = ?").bind(open ? 1 : 0, orderId).run();
  },

  /**
   * Stickers set up on the order page (no sign-in) belong to nobody yet. When the buyer signs in
   * with an email from the order, they join that account so the buyer can edit them later.
   */
  async adoptOrderStickers(ownerId: string, email: string) {
    const result = await db
      .prepare(
        `UPDATE tags SET owner_id = ?, updated_at = ?
         WHERE +owner_id IS NULL AND status != 'unactivated' -- the + stops it reading every sticker without an owner
           AND order_id IN (SELECT order_id FROM order_emails WHERE email = ?)`
      )
      .bind(ownerId, now(), email.toLowerCase())
      .run();
    return result.meta.changes;
  },

  // ---------- tags ----------
  async getTag(id: string) {
    return db.prepare("SELECT * FROM tags WHERE id = ?").bind(id).first<Tag>();
  },

  async listOwnerTags(ownerId: string) {
    const { results } = await db
      .prepare("SELECT * FROM tags WHERE owner_id = ? ORDER BY activated_at DESC")
      .bind(ownerId)
      .all<Tag>();
    return results;
  },

  /** The offer on a sticker nobody has activated yet, or null if it has no end date. */
  async freeTerms(tag: Tag): Promise<Terms | null> {
    if (!tag.batch_id || tag.free_until || tag.paid_at) return null;
    const batch = await db.prepare("SELECT * FROM batches WHERE id = ?").bind(tag.batch_id).first<{ free_months?: number; free_days?: number | null; keep_price?: number; keep_currency?: string }>();
    const period = batch && periodOf(batch);
    return period && batch.keep_price ? { ...period, price: batch.keep_price, currency: batch.keep_currency ?? "INR" } : null;
  },

  /**
   * Atomically sets up a sticker. Fails if someone else set it up first, or if it now belongs to
   * someone else. ownerId is null when the buyer sets it up on the order page without signing in.
   */
  async activateTag(tagId: string, ownerId: string | null, d: TagDetails, free?: { until: number; price: number; currency: string; days: number | null }) {
    const ts = now();
    const result = await db
      .prepare(
        `UPDATE tags SET ${DETAIL_COLUMNS}, owner_id = COALESCE(?, owner_id), status = 'active',
           token_version = token_version + 1, activated_at = ?, updated_at = ?${free ? `, free_until = ?, keep_price = ?${free.currency === "INR" ? "" : ", keep_currency = ?"}${free.days === null ? "" : ", extra_days = 0"}` : ""}
         WHERE id = ? AND status = 'unactivated' AND (owner_id IS NULL OR owner_id = ?)`
      )
      .bind(...detailValues(d), ownerId, ts, ts, ...(free ? [free.until, free.price, ...(free.currency === "INR" ? [] : [free.currency])] : []), tagId, ownerId)
      .run();
    return result.meta.changes === 1;
  },

  /**
   * Hands a sticker to a new owner: clears the old owner's details, puts it back to "not set up"
   * for the new owner, and cancels any older links. Only succeeds if the link's version still matches.
   */
  async transferTag(tagId: string, fromOwnerId: string, toOwnerId: string, tokenVersion: number) {
    const result = await db
      .prepare(
        `UPDATE tags SET owner_id = ?, status = 'unactivated', token_version = token_version + 1,
           display_name = '', phone = '', email = '', vehicle_no = '', show_call = 1, show_email = 0,
           whatsapp_enabled = 0, whatsapp_phone = '', emergency_enabled = 0, emergency_name = '',
           emergency_phone = '', activated_at = NULL, updated_at = ?
         WHERE id = ? AND owner_id = ? AND token_version = ?`
      )
      .bind(toOwnerId, now(), tagId, fromOwnerId, tokenVersion)
      .run();
    return result.meta.changes === 1;
  },

  /** Cancels any share or transfer link already handed out for this sticker. */
  async cancelLinks(tagId: string, ownerId: string) {
    await db
      .prepare("UPDATE tags SET token_version = token_version + 1, updated_at = ? WHERE id = ? AND owner_id = ?")
      .bind(now(), tagId, ownerId)
      .run();
  },

  async updateTagDetails(tagId: string, ownerId: string, d: TagDetails) {
    const result = await db
      .prepare(`UPDATE tags SET ${DETAIL_COLUMNS}, updated_at = ? WHERE id = ? AND owner_id = ?`)
      .bind(...detailValues(d), now(), tagId, ownerId)
      .run();
    return result.meta.changes === 1;
  },

  async setTagStatus(tagId: string, ownerId: string, status: "active" | "disabled") {
    const result = await db
      .prepare("UPDATE tags SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND status != 'unactivated'")
      .bind(status, now(), tagId, ownerId)
      .run();
    return result.meta.changes === 1;
  },

  // ---------- paying to keep a free sticker ----------
  async tagPayment(tagId: string) {
    return db.prepare("SELECT * FROM tag_payments WHERE tag_id = ?").bind(tagId).first<TagPayment>();
  },
  /** Null for every other kind of order, and before migration 0003 has run. Other errors are thrown so Razorpay retries. */
  async tagPaymentByOrder(orderId: string) {
    try {
      return await db.prepare("SELECT * FROM tag_payments WHERE order_id = ?").bind(orderId).first<TagPayment>();
    } catch (error) {
      if (/no such table/i.test(String(error))) return null;
      throw error;
    }
  },
  /** Saves the order for a sticker. If two taps race, the first one wins and both get the same order. */
  async saveTagOrder(tagId: string, orderId: string, amount: number, currency: string, replaces?: string) {
    await db
      .prepare(
        `INSERT INTO tag_payments (tag_id, order_id, amount, created_at${currency === "INR" ? "" : ", currency"}) VALUES (?1, ?2, ?3, ?4${currency === "INR" ? "" : ", ?6"})
         ON CONFLICT (tag_id) DO UPDATE SET order_id = ?2, amount = ?3, created_at = ?4 WHERE paid_at IS NULL AND order_id = ?5`
      )
      .bind(tagId, orderId, amount, now(), replaces ?? "", ...(currency === "INR" ? [] : [currency]))
      .run();
    return (await this.tagPayment(tagId))!;
  },
  /** Safe to call more than once for the same payment. */
  async markTagPaid(p: TagPayment, paymentId: string, amountInr: number | null) {
    const ts = now();
    const wasRefunded = !!(await this.getTag(p.tag_id))?.refunded_at;
    await db.batch([
      db.prepare("UPDATE tag_payments SET payment_id = ?, paid_at = ? WHERE order_id = ? AND paid_at IS NULL").bind(paymentId, ts, p.order_id),
      db.prepare(`UPDATE tags SET paid_at = ?, updated_at = ?${wasRefunded ? ", refunded_at = NULL" : ""} WHERE id = ? AND paid_at IS NULL`).bind(ts, ts, p.tag_id),
      ...((p.currency ?? "INR") === "INR" ? [] : [db.prepare("UPDATE tag_payments SET amount_inr = ? WHERE order_id = ?").bind(amountInr, p.order_id)]),
    ]);
  },

  // ---------- countries ----------
  async listMarkets(): Promise<Market[]> {
    try {
      const [m, p] = await db.batch([db.prepare("SELECT * FROM markets"), db.prepare("SELECT * FROM market_products")]);
      const products = p.results as { country: string; product: string; enabled: number; price: number }[];
      return (m.results as { country: string; currency: string; alerts?: number; whatsapp_alerts?: number; whatsapp_year?: number }[]).map((row) => ({
        country: row.country,
        currency: row.currency,
        ...(row.alerts === undefined ? {} : { alerts: !!row.alerts, whatsapp_alerts: !!row.whatsapp_alerts, whatsapp_year: row.whatsapp_year ?? 0 }),
        products: Object.fromEntries(
          PRODUCT_IDS.map((id) => {
            const found = products.find((x) => x.country === row.country && x.product === id);
            return [id, { on: !!found?.enabled && found.price > 0, price: found?.price ?? 0 }];
          })
        ) as Market["products"],
      }));
    } catch (error) {
      if (missingSchema(error)) return DEFAULT_MARKETS;
      throw error;
    }
  },
  /** Best effort: a missing country or time zone never stops an activation. */
  async rememberPlace(at: { userId?: string; tagId?: string }, country: string, timeZone: string) {
    try {
      if (at.tagId) await db.prepare("UPDATE tags SET country = ?, time_zone = ? WHERE id = ?").bind(country, timeZone, at.tagId).run();
      if (at.userId && country) await db.prepare("UPDATE users SET country = ? WHERE id = ? AND country = ''").bind(country, at.userId).run();
    } catch (error) {
      if (!missingSchema(error)) console.error("Country not saved", error);
    }
  },

  // ---------- permission to send offers ----------
  async consentState(userId: string): Promise<ConsentState | null> {
    try {
      const { results } = await db
        .prepare("SELECT * FROM consents WHERE id IN (SELECT MAX(id) FROM consents WHERE user_id = ? GROUP BY channel)")
        .bind(userId)
        .all<Consent>();
      return Object.fromEntries(results.map((r) => [r.channel, r]));
    } catch (error) {
      if (missingSchema(error)) return null;
      throw error;
    }
  },
  async addConsents(userId: string, answers: { channel: Channel; granted: boolean; address: string; wording: string }[], source: string, country: string) {
    if (!answers.length) return;
    await db.batch(
      answers.map((a) =>
        db
          .prepare("INSERT INTO consents (user_id, channel, granted, address, wording, source, country, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(userId, a.channel, a.granted ? 1 : 0, a.address, a.wording, source, country, now())
      )
    );
  },
  async userExists(id: string) {
    return !!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(id).first());
  },
  /** The newest number with a country code on this person's own stickers. */
  async ownPhone(userId: string) {
    const row = await db
      .prepare("SELECT CASE WHEN whatsapp_phone LIKE '+%' THEN whatsapp_phone ELSE phone END AS phone FROM tags WHERE owner_id = ? AND (whatsapp_phone LIKE '+%' OR phone LIKE '+%') ORDER BY updated_at DESC LIMIT 1")
      .bind(userId)
      .first<{ phone: string }>();
    return row?.phone ?? "";
  },

  // ---------- scans ----------
  async logScan(tagId: string, action: ScanAction) {
    await db.prepare("INSERT INTO scans (tag_id, action, created_at) VALUES (?, ?, ?)").bind(tagId, action, now()).run();
  },

  async scanSummary(tagId: string, sinceMs: number) {
    const { results } = await db
      .prepare("SELECT action, COUNT(*) AS n FROM scans WHERE tag_id = ? AND created_at >= ? GROUP BY action")
      .bind(tagId, sinceMs)
      .all<{ action: string; n: number }>();
    const last = await db
      .prepare("SELECT created_at FROM scans WHERE tag_id = ? AND action = 'view' ORDER BY created_at DESC LIMIT 1")
      .bind(tagId)
      .first<{ created_at: number }>();
    return {
      counts: Object.fromEntries(results.map((r) => [r.action, r.n])) as Record<string, number>,
      lastViewAt: last?.created_at ?? null,
    };
  },
});

export type Db = ReturnType<typeof createDb>;
