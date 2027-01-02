// Database access for alerts. Every read uses an index, so the cost doesn't grow with the number of customers.
import type { AlertSettings, Alert, Privacy } from "./alert-rules";
import { COOLDOWN, INCLUDED_YEAR, KEEP, MAX_DEVICES, MONTH, PER_DAY, WRONG_WINDOW } from "./alert-rules";
import type { Device } from "./push";
import { now, randomToken } from "./util";

const DAY = 86_400_000;
const missing = (error: unknown) => /no such (table|column)/i.test(String(error));

export const createAlertsDb = (db: D1Database) => ({
  /** Null before migration 0010, if never turned on, and after the sticker went to someone else. */
  async settings(tagId: string, ownerId: string | null): Promise<AlertSettings | null> {
    if (!ownerId) return null;
    try {
      return await db.prepare("SELECT * FROM alert_settings WHERE tag_id = ? AND user_id = ?").bind(tagId, ownerId).first<AlertSettings>();
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  },

  async saveSettings(tagId: string, userId: string, s: { push: boolean; email: boolean; whatsapp: boolean; privacy: Privacy }) {
    const ts = now();
    // A new owner starts fresh. Only the WhatsApp year carries over, because it came with the sticker.
    await db
      .prepare(
        `INSERT INTO alert_settings (tag_id, user_id, push, email, whatsapp, privacy, whatsapp_until, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, CASE WHEN ?5 THEN ?7 END, ?8)
         ON CONFLICT (tag_id) DO UPDATE SET push = ?3, email = ?4, whatsapp = ?5, privacy = ?6, updated_at = ?8,
           whatsapp_until = COALESCE(whatsapp_until, excluded.whatsapp_until),
           whatsapp_verified = CASE WHEN user_id = ?2 THEN whatsapp_verified ELSE '' END,
           tested_at = CASE WHEN user_id = ?2 THEN tested_at END,
           muted_until = CASE WHEN user_id = ?2 THEN muted_until END,
           user_id = ?2`
      )
      .bind(tagId, userId, s.push ? 1 : 0, s.email ? 1 : 0, s.whatsapp ? 1 : 0, s.privacy, ts + INCLUDED_YEAR, ts)
      .run();
  },
  async mute(tagId: string, userId: string, until: number | null) {
    await db.prepare("UPDATE alert_settings SET muted_until = ? WHERE tag_id = ? AND user_id = ?").bind(until, tagId, userId).run();
  },
  /** The first alert that reaches the owner proves it works. From then on their number is hidden unless they choose otherwise. */
  async confirmTest(tagId: string, userId: string) {
    await db
      .prepare("UPDATE alert_settings SET privacy = CASE WHEN tested_at IS NULL THEN 'nobody' ELSE privacy END, tested_at = ? WHERE tag_id = ? AND user_id = ?")
      .bind(now(), tagId, userId)
      .run();
  },
  async verifyWhatsApp(tagId: string, userId: string, phone: string) {
    await db.prepare("UPDATE alert_settings SET whatsapp_verified = ? WHERE tag_id = ? AND user_id = ?").bind(phone, tagId, userId).run();
  },
  /** Counts a wrong number plate. Starts again once the window has passed. */
  async wrongTry(tagId: string) {
    const ts = now();
    await db
      .prepare(`UPDATE alert_settings SET wrong_tries = CASE WHEN wrong_since < ?1 THEN 1 ELSE wrong_tries + 1 END, wrong_since = CASE WHEN wrong_since < ?1 THEN ?2 ELSE wrong_since END WHERE tag_id = ?3`)
      .bind(ts - WRONG_WINDOW, ts, tagId)
      .run();
  },

  // ---------- phones ----------
  async devices(userId: string) {
    return (await db.prepare("SELECT * FROM push_devices WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").bind(userId, MAX_DEVICES).all<Device>()).results;
  },
  async addDevice(userId: string, d: Device) {
    await db.batch([
      // The same browser with another account: alerts go to whoever turned them on last.
      db
        .prepare("INSERT INTO push_devices (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (id) DO UPDATE SET user_id = ?2, p256dh = ?4, auth = ?5")
        .bind(d.id, userId, d.endpoint, d.p256dh, d.auth, now()),
      db.prepare("DELETE FROM push_devices WHERE user_id = ?1 AND id NOT IN (SELECT id FROM push_devices WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2)").bind(userId, MAX_DEVICES),
    ]);
  },
  async dropDevice(id: string) {
    await db.prepare("DELETE FROM push_devices WHERE id = ?").bind(id).run();
  },
  async dropDevices(userId: string) {
    await db.prepare("DELETE FROM push_devices WHERE user_id = ?").bind(userId).run();
  },

  // ---------- alerts ----------
  async byId(id: string) {
    return db.prepare("SELECT * FROM alerts WHERE id = ?").bind(id).first<Alert>();
  },
  async byReplyKey(key: string) {
    return db.prepare("SELECT * FROM alerts WHERE reply_key = ?").bind(key).first<Alert>();
  },
  async byWhatsAppId(id: string) {
    return db.prepare("SELECT * FROM alerts WHERE wa_id = ?").bind(id).first<Alert>();
  },
  /**
   * An alert about the same problem in the last few minutes, so a second person sees the same reply instead of sending another.
   * Not once it's sorted: the owner thinks it's over, so a new person has to reach them.
   */
  async current(tagId: string, reason: string) {
    return db.prepare("SELECT * FROM alerts WHERE tag_id = ? AND created_at > ? AND reason = ? AND failed = 0 AND thanked_at IS NULL ORDER BY created_at DESC LIMIT 1").bind(tagId, now() - COOLDOWN, reason).first<Alert>();
  },
  /** Checks the limits and saves in one step, so two taps at once can't send two alerts. Null = not now. */
  async start(tagId: string, userId: string, reason: string) {
    const alert = { id: randomToken(16), reply_key: randomToken(16), at: now() };
    const result = await db
      .prepare(
        `INSERT INTO alerts (id, reply_key, tag_id, user_id, reason, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE NOT EXISTS (SELECT 1 FROM alerts WHERE tag_id = ?3 AND created_at > ?7 AND reason = ?5 AND failed = 0 AND thanked_at IS NULL)
           AND (SELECT COUNT(*) FROM alerts WHERE tag_id = ?3 AND created_at > ?8 AND reason != 'test') < ?9`
      )
      .bind(alert.id, alert.reply_key, tagId, userId, reason, alert.at, alert.at - COOLDOWN, alert.at - DAY, PER_DAY)
      .run();
    return result.meta.changes === 1 ? this.byId(alert.id) : null;
  },
  async startTest(tagId: string, userId: string, perDay: number) {
    const id = randomToken(16);
    const ts = now();
    const result = await db
      .prepare(
        `INSERT INTO alerts (id, reply_key, tag_id, user_id, reason, created_at) SELECT ?1, ?2, ?3, ?4, 'test', ?5
         WHERE (SELECT COUNT(*) FROM alerts WHERE user_id = ?4 AND created_at > ?6 AND reason = 'test') < ?7`
      )
      .bind(id, randomToken(16), tagId, userId, ts, ts - DAY, perDay)
      .run();
    return result.meta.changes === 1 ? this.byId(id) : null;
  },
  async saveSent(id: string, sent: { push: number; email: number; waId: string | null }) {
    await db
      .prepare("UPDATE alerts SET push_sent = push_sent + ?1, emails_sent = emails_sent + ?2, wa_sent = wa_sent + ?3, wa_id = COALESCE(?4, wa_id), failed = CASE WHEN push_sent + emails_sent + wa_sent + ?1 + ?2 + ?3 = 0 THEN 1 ELSE 0 END WHERE id = ?5")
      .bind(sent.push, sent.email, sent.waId ? 1 : 0, sent.waId, id)
      .run();
  },
  async reply(id: string, reply: string) {
    const result = await db.prepare("UPDATE alerts SET reply = ?, replied_at = ? WHERE id = ? AND reported_at IS NULL").bind(reply, now(), id).run();
    return result.meta.changes === 1;
  },
  /** Once per alert. Waits for a fresh reply, because the old one has run out. */
  async remind(id: string) {
    return (await db.prepare("UPDATE alerts SET reminded_at = ?, reply = NULL, replied_at = NULL WHERE id = ? AND reminded_at IS NULL AND reported_at IS NULL AND thanked_at IS NULL").bind(now(), id).run()).meta.changes === 1;
  },
  async thank(id: string) {
    return (await db.prepare("UPDATE alerts SET thanked_at = ? WHERE id = ? AND thanked_at IS NULL AND reply IS NOT NULL").bind(now(), id).run()).meta.changes === 1;
  },
  async report(id: string) {
    await db.prepare("UPDATE alerts SET reported_at = ? WHERE id = ? AND reported_at IS NULL").bind(now(), id).run();
  },
  async recent(tagId: string, userId: string) {
    return (await db.prepare("SELECT * FROM alerts WHERE tag_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 5").bind(tagId, userId).all<Alert>()).results;
  },
  async cleanUp() {
    try {
      await db.prepare("DELETE FROM alerts WHERE created_at < ?").bind(now() - KEEP).run();
    } catch (error) {
      if (!missing(error)) throw error;
    }
  },

  // ---------- limits and costs ----------
  async whatsappThisMonth(tagId: string) {
    return (await db.prepare("SELECT COALESCE(SUM(wa_sent), 0) AS n FROM alerts WHERE tag_id = ? AND created_at > ?").bind(tagId, now() - MONTH).first<{ n: number }>())!.n;
  },
  async whatsappToday() {
    return (await db.prepare("SELECT COALESCE(SUM(wa_sent), 0) AS n FROM alerts WHERE created_at > ?").bind(now() - DAY).first<{ n: number }>())!.n;
  },
  async usage(since: number) {
    try {
      return await db
        .prepare(
          `SELECT COUNT(*) AS alerts, COALESCE(SUM(replied_at IS NOT NULL), 0) AS replied, COALESCE(SUM(failed), 0) AS failed, COALESCE(SUM(reported_at IS NOT NULL), 0) AS reported
           FROM alerts WHERE created_at > ? AND reason != 'test'`
        )
        .bind(since)
        .first<{ alerts: number; replied: number; failed: number; reported: number }>()
        .then(async (row) => ({ ...row!, whatsapp: (await db.prepare("SELECT COALESCE(SUM(wa_sent), 0) AS n FROM alerts WHERE created_at > ?").bind(since).first<{ n: number }>())!.n }));
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  },

  // ---------- WhatsApp permission ----------
  async addConsent(userId: string, tagId: string, granted: boolean, address: string, wording: string, source: "account" | "whatsapp") {
    await db
      .prepare("INSERT INTO alert_consents (user_id, tag_id, granted, address, wording, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(userId, tagId, granted ? 1 : 0, address, wording, source, now())
      .run();
  },
  /** Someone replied STOP. Turns WhatsApp off on every sticker that sends to their number. */
  async stopWhatsApp(digits: string) {
    const { results } = await db
      .prepare("SELECT tag_id, user_id, whatsapp_verified FROM alert_settings WHERE whatsapp_verified = ? AND whatsapp_verified != '' AND whatsapp = 1")
      .bind(`+${digits}`)
      .all<{ tag_id: string; user_id: string; whatsapp_verified: string }>();
    for (const s of results) {
      await db.prepare("UPDATE alert_settings SET whatsapp = 0, email = CASE WHEN push = 0 THEN 1 ELSE email END WHERE tag_id = ?").bind(s.tag_id).run();
      await this.addConsent(s.user_id, s.tag_id, false, s.whatsapp_verified, "Replied STOP", "whatsapp");
    }
  },
});
export type AlertsDb = ReturnType<typeof createAlertsDb>;
/** Emails used by alerts and WhatsApp renewals since a time. 0 before migration 0010. Shared with reminders, which use the same daily allowance. */
export const alertEmailsSince = async (db: D1Database, since: number) => {
  try {
    return (await db
      .prepare("SELECT (SELECT COALESCE(SUM(emails_sent), 0) FROM alerts WHERE created_at > ?1) + (SELECT COUNT(*) FROM whatsapp_reminders WHERE sent_at > ?1) AS n")
      .bind(since)
      .first<{ n: number }>())!.n;
  } catch (error) {
    if (missing(error)) return 0;
    throw error;
  }
};
