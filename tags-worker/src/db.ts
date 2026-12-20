// The only file that talks to D1. Moving to another database means rewriting this file.
import { now, randomId } from "./util";

export type User = { id: string; google_sub: string; email: string; name: string | null };

export type Tag = {
  id: string;
  type: string;
  status: "active" | "disabled";
  owner_id: string | null;
  claim_hash: string | null;
  order_id: string | null;
  delivery: string | null;
  theme: string | null;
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
  email_claim_hash: string | null;
  order_email_sent_at: number | null;
  created_at: number;
  updated_at: number;
};

export type TagContactUpdate = Pick<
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

export const SCAN_ACTIONS = ["view", "call", "whatsapp", "email", "emergency"] as const;
export type ScanAction = (typeof SCAN_ACTIONS)[number];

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

  // ---------- tags ----------
  async getTag(id: string) {
    return db.prepare("SELECT * FROM tags WHERE id = ?").bind(id).first<Tag>();
  },

  async getTagByOrder(orderId: string) {
    return db.prepare("SELECT * FROM tags WHERE order_id = ?").bind(orderId).first<Tag>();
  },

  async listOwnerTags(ownerId: string) {
    const { results } = await db
      .prepare("SELECT * FROM tags WHERE owner_id = ? ORDER BY created_at DESC")
      .bind(ownerId)
      .all<Tag>();
    return results;
  },

  /** Creates the tag for a paid order. Safe to call twice: the UNIQUE order_id keeps one tag per order. */
  async createTagForOrder(input: {
    orderId: string;
    delivery: string;
    theme: string;
    claimHash: string;
    display_name: string;
    phone: string;
    email: string;
    vehicle_no: string;
  }): Promise<{ tag: Tag; created: boolean }> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = randomId();
      const ts = now();
      const result = await db
        .prepare(
          `INSERT INTO tags (id, order_id, delivery, theme, claim_hash, display_name, phone, email, vehicle_no, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT DO NOTHING`
        )
        .bind(
          id,
          input.orderId,
          input.delivery,
          input.theme,
          input.claimHash,
          input.display_name,
          input.phone,
          input.email,
          input.vehicle_no,
          ts,
          ts
        )
        .run();
      if (result.meta.changes === 1) return { tag: (await this.getTag(id))!, created: true };
      // Either the order already has a tag, or the random ID collided. Check which.
      const existing = await this.getTagByOrder(input.orderId);
      if (existing) return { tag: existing, created: false };
    }
    throw new Error("Could not allocate a tag ID.");
  },

  async setClaimHash(tagId: string, claimHash: string) {
    await db
      .prepare("UPDATE tags SET claim_hash = ?, updated_at = ? WHERE id = ? AND owner_id IS NULL")
      .bind(claimHash, now(), tagId)
      .run();
  },

  /** Atomically gives an unclaimed tag to the user if either claim token (order page or email) matches. */
  async claimTag(tagId: string, tokenHash: string, ownerId: string) {
    const result = await db
      .prepare(
        `UPDATE tags SET owner_id = ?, claim_hash = NULL, email_claim_hash = NULL, updated_at = ?
         WHERE id = ? AND owner_id IS NULL AND (claim_hash = ? OR email_claim_hash = ?)`
      )
      .bind(ownerId, now(), tagId, tokenHash, tokenHash)
      .run();
    return result.meta.changes === 1;
  },

  /** Remembers the emails seen on the order so the buyer's account can find the sticker later. */
  async addTagEmails(tagId: string, emails: string[]) {
    if (!emails.length) return;
    await db.batch(
      emails.map((email) =>
        db.prepare("INSERT OR IGNORE INTO tag_emails (tag_id, email) VALUES (?, ?)").bind(tagId, email.toLowerCase())
      )
    );
  },

  /** Adds every unclaimed sticker bought with this (Google-verified) email to the user's account. */
  async linkTagsByEmail(ownerId: string, email: string) {
    const result = await db
      .prepare(
        `UPDATE tags SET owner_id = ?, claim_hash = NULL, email_claim_hash = NULL, updated_at = ?
         WHERE owner_id IS NULL AND id IN (SELECT tag_id FROM tag_emails WHERE email = ?)`
      )
      .bind(ownerId, now(), email.toLowerCase())
      .run();
    return result.meta.changes;
  },

  /**
   * Reserves the one-time order email (so a page refresh can't send it twice) and stores the
   * claim token that goes in it. Returns false if the email was already sent.
   */
  async reserveOrderEmail(tagId: string, emailClaimHash: string | null) {
    const result = await db
      .prepare(
        `UPDATE tags SET order_email_sent_at = ?, email_claim_hash = COALESCE(?, email_claim_hash)
         WHERE id = ? AND order_email_sent_at IS NULL`
      )
      .bind(now(), emailClaimHash, tagId)
      .run();
    return result.meta.changes === 1;
  },

  /** Lets a failed send be retried on the next order-page load. */
  async releaseOrderEmail(tagId: string) {
    await db.prepare("UPDATE tags SET order_email_sent_at = NULL WHERE id = ?").bind(tagId).run();
  },

  async updateTagContact(tagId: string, ownerId: string, c: TagContactUpdate) {
    const result = await db
      .prepare(
        `UPDATE tags SET display_name = ?, phone = ?, email = ?, vehicle_no = ?,
           show_call = ?, show_email = ?, whatsapp_enabled = ?, whatsapp_phone = ?,
           emergency_enabled = ?, emergency_name = ?, emergency_phone = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`
      )
      .bind(
        c.display_name,
        c.phone,
        c.email,
        c.vehicle_no,
        c.show_call,
        c.show_email,
        c.whatsapp_enabled,
        c.whatsapp_phone,
        c.emergency_enabled,
        c.emergency_name,
        c.emergency_phone,
        now(),
        tagId,
        ownerId
      )
      .run();
    return result.meta.changes === 1;
  },

  async setTagStatus(tagId: string, ownerId: string, status: "active" | "disabled") {
    const result = await db
      .prepare("UPDATE tags SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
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
