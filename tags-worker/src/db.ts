// The only file that talks to D1. Moving to another database means rewriting this file.
import { now, randomId } from "./util";

export type User = { id: string; google_sub: string; email: string; name: string | null };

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
  created_at: number;
};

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
  async createOrder(order: Omit<Order, "created_at">, emails: string[], stickerCount: number) {
    const ts = now();
    const statements = [
      db
        .prepare(
          `INSERT INTO orders (id, payment_id, delivery, theme, quantity, amount, buyer_phone, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(order.id, order.payment_id, order.delivery, order.theme, order.quantity, order.amount, order.buyer_phone, ts),
      ...emails.map((email) =>
        db.prepare("INSERT OR IGNORE INTO order_emails (order_id, email) VALUES (?, ?)").bind(order.id, email.toLowerCase())
      ),
      ...Array.from({ length: stickerCount }, (_, i) =>
        db
          .prepare("INSERT INTO tags (id, order_id, theme, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
          .bind(randomId(), order.id, order.theme, ts + i, ts + i) // + i keeps a stable display order
      ),
    ];

    if (!(await this.getOrder(order.id))) {
      try {
        // One batch = one transaction: the order and all its stickers are saved together, or nothing is.
        await db.batch(statements);
      } catch (error) {
        // A parallel request may have saved the same order a moment earlier; that's fine.
        if (!(await this.getOrder(order.id))) throw error;
      }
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
        `SELECT tags.* FROM tags JOIN order_emails ON order_emails.order_id = tags.order_id
         WHERE order_emails.email = ? AND tags.status = 'unactivated'
         ORDER BY tags.created_at DESC`
      )
      .bind(email.toLowerCase())
      .all<Tag>();
    return results;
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

  /** Atomically activates a sticker. Fails if someone else activated it first. */
  async activateTag(tagId: string, ownerId: string, d: TagDetails) {
    const ts = now();
    const result = await db
      .prepare(
        `UPDATE tags SET ${DETAIL_COLUMNS}, owner_id = ?, status = 'active', activated_at = ?, updated_at = ?
         WHERE id = ? AND status = 'unactivated'`
      )
      .bind(...detailValues(d), ownerId, ts, ts, tagId)
      .run();
    return result.meta.changes === 1;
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
