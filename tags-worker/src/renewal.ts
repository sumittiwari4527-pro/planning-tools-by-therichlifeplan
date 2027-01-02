// Another year of WhatsApp alerts: paid by the owner when they want it, never charged automatically.
import { alertEmailsSince } from "./alerts-db";
import { ALERT_RESERVE, emailLimit, emailReady } from "./alert-send";
import { INCLUDED_YEAR, type AlertSettings } from "./alert-rules";
import { createDb, type Tag } from "./db";
import type { Bindings } from "./env";
import { money, zone } from "./free-period";
import { marketFor } from "./markets";
import { createRenewalOrder, findKeepPayment, NotFoundAtRazorpay, type Creds } from "./razorpay";
import { whatsappReady } from "./whatsapp";

const DAY = 86_400_000;
/** Renewing is offered from this long before the year ends. Paying early never loses days. */
export const RENEW_FROM = 30 * DAY;
const missing = (error: unknown) => /no such (table|column)/i.test(String(error));

export type RenewalPayment = { order_id: string; tag_id: string; user_id: string; amount: number; currency: string; paid_at: number | null };
export type YearPrice = { amount: number; currency: string };

/** What another year costs for this sticker, or null where it isn't sold. */
export const yearPrice = async (env: Bindings, tag: Pick<Tag, "country">): Promise<YearPrice | null> => {
  const m = marketFor(await createDb(env.DB).listMarkets(), tag.country || "IN");
  return whatsappReady(env) && m.whatsapp_alerts && m.whatsapp_year ? { amount: m.whatsapp_year, currency: m.currency } : null;
};
export const canRenew = (tag: Tag, s: AlertSettings | null, price: YearPrice | null, at = Date.now()) =>
  !!price && !!s?.whatsapp_until && s.whatsapp_until - at < RENEW_FROM && !(tag.free_until && !tag.paid_at) && !tag.refunded_at;

/** Null for every other kind of order, and before migration 0010. */
export const renewalByOrder = async (db: D1Database, orderId: string) => {
  try {
    return await db.prepare("SELECT * FROM whatsapp_payments WHERE order_id = ?").bind(orderId).first<RenewalPayment>();
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
};

/** Adds the year if Razorpay says it's paid. Both steps are saved together and only once, however often this runs. */
export const settleRenewal = async (db: D1Database, p: RenewalPayment, creds: Creds) => {
  if (p.paid_at) return true;
  const payment = await findKeepPayment(p, creds);
  if (!payment) return false;
  const ts = Date.now();
  await db.batch([
    db
      .prepare(
        `UPDATE alert_settings SET whatsapp_until = MAX(COALESCE(whatsapp_until, 0), ?1) + ?2
         WHERE tag_id = ?3 AND EXISTS (SELECT 1 FROM whatsapp_payments WHERE order_id = ?4 AND paid_at IS NULL)`
      )
      .bind(ts, INCLUDED_YEAR, p.tag_id, p.order_id),
    db.prepare("UPDATE whatsapp_payments SET payment_id = ?, amount_inr = ?, paid_at = ? WHERE order_id = ? AND paid_at IS NULL").bind(payment.id, payment.amountInr, ts, p.order_id),
  ]);
  return true;
};

/** The order to pay. Opening the payment window twice gives the same one. "paid" if an earlier try went through after all. */
export const startRenewal = async (db: D1Database, tag: Tag, userId: string, price: YearPrice, creds: Creds): Promise<RenewalPayment | "paid"> => {
  const open = await db
    .prepare("SELECT * FROM whatsapp_payments WHERE tag_id = ? AND user_id = ? AND paid_at IS NULL AND created_at > ? ORDER BY created_at DESC LIMIT 1")
    .bind(tag.id, userId, Date.now() - RENEW_FROM)
    .first<RenewalPayment>();
  if (open) {
    try {
      if (await settleRenewal(db, open, creds)) return "paid";
      if (open.amount === price.amount && open.currency === price.currency) return open;
    } catch (error) {
      if (!(error instanceof NotFoundAtRazorpay)) throw error;
    }
  }
  const orderId = await createRenewalOrder(tag.id, price.amount, price.currency, creds);
  await db
    .prepare("INSERT INTO whatsapp_payments (order_id, tag_id, user_id, amount, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(orderId, tag.id, userId, price.amount, price.currency, Date.now())
    .run();
  return (await renewalByOrder(db, orderId))!;
};

// ---------------------------------------------------------------- emails before and after the year ends

/** Measured from the end of the year. If sending was down for the whole window, that email is skipped. */
const STAGES = { ended: { from: 0, to: 3 * DAY }, soon: { from: -14 * DAY, to: -7 * DAY } } as const;
type Stage = keyof typeof STAGES;
/** A few per hour, because the hourly job already sends the free-period emails. */
const PER_RUN = 4;
const MAX_ATTEMPTS = 5;
type Due = { id: string; vehicle_no: string; time_zone: string; country: string; until: number; email: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const writeRenewal = (stage: Stage, t: Due, price: YearPrice, accountOrigin: string) => {
  const day = new Date(t.until).toLocaleDateString("en-IN", { timeZone: zone(t.time_zone), dateStyle: "long" });
  const cost = money(price.amount, price.currency);
  const url = `${accountOrigin}/dashboard/${t.id}/alerts/renew`;
  const text =
    stage === "soon"
      ? { subject: `${t.vehicle_no}: WhatsApp alerts end on ${day}`, lead: `Your WhatsApp alerts for ${t.vehicle_no} end on ${day}. You can keep them for another year for ${cost}.` }
      : { subject: `${t.vehicle_no}: WhatsApp alerts have ended`, lead: `Your WhatsApp alerts for ${t.vehicle_no} ended on ${day}. You can turn them back on for a year for ${cost}.` };
  const after = "Nothing is charged automatically. If you don't renew, your sticker keeps working and alerts reach you by phone notification or email, free.";
  const why = "You're getting this because you turned on WhatsApp alerts for this sticker. Questions? Just reply.";
  return {
    subject: text.subject,
    text: [text.lead, `Renew for ${cost}: ${url}`, after, why, "RichLifeTools"].join("\n\n"),
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f8f9fb;font-family:Arial,sans-serif;color:#0f1523"><div style="max-width:520px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border:1px solid #e4e8f0;border-radius:16px;padding:24px"><p style="margin:0 0 20px;font-weight:bold;color:#4f46e5">RichLifeTools</p><p style="font-size:16px;line-height:1.5;margin:0 0 20px">${esc(text.lead)}</p><a href="${esc(url)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:12px">Renew for ${esc(cost)}</a><p style="font-size:14px;line-height:1.5;color:#5d6b89;margin:20px 0 0">${esc(after)}</p></div><p style="font-size:12px;line-height:1.5;color:#5d6b89;margin:16px 8px">${esc(why)}</p></div></body></html>`,
  };
};

export const sendRenewals = async (env: Bindings, at = Date.now()) => {
  const result = { sent: 0, failed: 0 };
  if (!emailReady(env) || !whatsappReady(env)) return result;
  const db = env.DB;
  let room = PER_RUN;
  try {
    const used = (await db.prepare("SELECT COUNT(DISTINCT user_id || stage || sent_at) AS n FROM reminders WHERE sent_at > ?").bind(at - DAY).first<{ n: number }>())!.n + (await alertEmailsSince(db, at - DAY));
    room = Math.min(PER_RUN, emailLimit(env) - ALERT_RESERVE - used);
    for (const stage of ["ended", "soon"] as const) {
      if (room <= 0) break;
      const { results } = await db
        .prepare(
          `SELECT t.id, t.vehicle_no, t.time_zone, t.country, s.whatsapp_until AS until, u.email
           FROM alert_settings s INDEXED BY alert_settings_until JOIN tags t ON t.id = s.tag_id AND t.owner_id = s.user_id JOIN users u ON u.id = s.user_id
           LEFT JOIN whatsapp_reminders r ON r.tag_id = s.tag_id AND r.until = s.whatsapp_until AND r.stage = ?1
           WHERE s.whatsapp = 1 AND s.whatsapp_until > ?2 AND s.whatsapp_until <= ?3
             AND t.status = 'active' AND t.blocked_at IS NULL AND t.refunded_at IS NULL AND (t.free_until IS NULL OR t.paid_at IS NOT NULL)
             AND (r.tag_id IS NULL OR (r.sent_at IS NULL AND r.attempts < ?4))
           ORDER BY s.whatsapp_until LIMIT 50`
        )
        .bind(stage, at - STAGES[stage].to, at - STAGES[stage].from, MAX_ATTEMPTS)
        .all<Due>();
      for (const row of results) {
        if (room <= 0) break;
        const price = await yearPrice(env, row);
        if (!price) continue;
        room--;
        await db
          .prepare("INSERT INTO whatsapp_reminders (tag_id, until, stage, tried_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (tag_id, until, stage) DO UPDATE SET attempts = attempts + 1, tried_at = ?4")
          .bind(row.id, row.until, stage, at)
          .run();
        try {
          const res = await fetch(`${env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
            method: "POST",
            headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `whatsapp-${stage}-${row.id}-${row.until}` },
            body: JSON.stringify({ from: env.REMINDER_FROM, to: [row.email], reply_to: env.REMINDER_REPLY_TO, ...writeRenewal(stage, row, price, env.ACCOUNT_ORIGIN) }),
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
          await db.prepare("UPDATE whatsapp_reminders SET sent_at = ? WHERE tag_id = ? AND until = ? AND stage = ?").bind(at, row.id, row.until, stage).run();
          result.sent++;
        } catch (error) {
          result.failed++;
          console.error("Renewal email not sent, will try again next hour", stage, error);
        }
      }
    }
  } catch (error) {
    if (!missing(error)) throw error;
  }
  return result;
};
