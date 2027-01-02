// Emails before a free period ends. Runs every hour (see "triggers" in wrangler.jsonc).
// These are about the customer's own sticker, so they never contain offers.
import type { Bindings } from "./env";
import { alertEmailsSince } from "./alerts-db";
import { ALERT_RESERVE, emailLimit } from "./alert-send";
import { EXTRA_DAYS, freeUntil, lastExtraDay, lastFreeDay, money } from "./free-period";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * When each email may go out, measured from free_until (the customer's own midnight).
 * Trials counted in days are short, so they get only the last-day one.
 * They start at 10 in the morning there. If sending was down and a window has passed, that email is
 * skipped rather than sent late with the wrong message.
 */
export const STAGES = {
  week: { from: -7 * DAY + 10 * HOUR, to: -14 * HOUR },
  last_day: { from: -14 * HOUR, to: 0 },
  pausing: { from: (EXTRA_DAYS - 1) * DAY - 14 * HOUR, to: EXTRA_DAYS * DAY },
} as const;
/** "start" goes to someone who saved their details but hasn't paid (0 days free), on the next day from 10 in the morning. */
export type Stage = keyof typeof STAGES | "start";
const endOfNextDay = (t: Due) => freeUntil(t.activated_at, { months: 0, days: 1 }, t.time_zone);

/** Emails per hourly run. Keeps one run inside Cloudflare's free limit of 50 outside calls. */
const PER_RUN = 12;
const MAX_ATTEMPTS = 5;

type Due = { id: string; vehicle_no: string; free_until: number; activated_at: number; keep_price: number; keep_currency: string; extra_days: number; time_zone: string; emergency_enabled: number; user_id: string; email: string; name: string | null };

export const remindersReady = (env: Bindings) => !!(env.RESEND_API_KEY && env.REMINDER_FROM);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const writeReminder = (stage: Stage, stickers: Due[], accountOrigin: string) => {
  const one = stickers[0];
  const many = stickers.length > 1;
  const it = many ? "them" : "it";
  const what = many ? `${stickers.length} parking stickers` : `parking sticker for ${one.vehicle_no}`;
  const freeDay = lastFreeDay(one.free_until, one.time_zone);
  const pauseDay = lastExtraDay(one.free_until, one.time_zone, one.extra_days);
  const emergency = stickers.some((s) => s.emergency_enabled) ? " Any emergency contact you added keeps working." : "";
  const text = {
    week: {
      subject: many ? `Your free stickers end on ${freeDay}` : `${one.vehicle_no}: your free sticker ends on ${freeDay}`,
      lead: `The free period for your ${what} ends on ${freeDay}. To keep using ${it}, pay once. There's no yearly fee.`,
      after: `If you don't pay, nothing is charged. Call, WhatsApp and Email pause after ${pauseDay}.${emergency}`,
    },
    last_day: {
      subject: many ? "Today is the last free day for your stickers" : `${one.vehicle_no}: today is your sticker's last free day`,
      lead: `The free period for your ${what} ends today. You have until ${pauseDay} to pay once and keep ${it}.`,
      after: `If you don't pay, nothing is charged. Call, WhatsApp and Email pause after ${pauseDay}.${emergency}`,
    },
    pausing: {
      subject: many ? `Your stickers pause after ${pauseDay}` : `${one.vehicle_no}: your sticker pauses after ${pauseDay}`,
      lead: `The free period for your ${what} has ended. After ${pauseDay}, people who scan ${it} won't be able to call, message or email you.`,
      after: `To keep the buttons on, pay once.${emergency} You can also pay later to turn them back on.`,
    },
    start: {
      subject: many ? "One step left to turn on your stickers" : `${one.vehicle_no}: one step left to turn on your sticker`,
      lead: `You saved the details for your ${what}, but Call, WhatsApp and Email aren't on yet. Pay once to turn ${it} on. There's no yearly fee.`,
      after: "Changed your mind? You don't need to do anything, and nothing is charged. We won't send this again.",
    },
  }[stage];
  const rows = stickers.slice(0, 20).map((s) => ({ label: s.vehicle_no || s.id, price: money(s.keep_price, s.keep_currency), url: `${accountOrigin}/dashboard/${s.id}/pay` }));
  const more = stickers.length > rows.length ? `The other ${stickers.length - rows.length} are in your account: ${accountOrigin}/dashboard` : "";
  const why = "You're getting this because you set up a parking sticker with this Google account. Questions? Just reply.";
  return {
    subject: text.subject,
    text: [text.lead, ...rows.map((r) => `${r.label}: pay ${r.price} once\n${r.url}`), more, text.after, why, "RichLifeTools"].filter(Boolean).join("\n\n"),
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f8f9fb;font-family:Arial,sans-serif;color:#0f1523"><div style="max-width:520px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border:1px solid #e4e8f0;border-radius:16px;padding:24px"><p style="margin:0 0 20px;font-weight:bold;color:#4f46e5">RichLifeTools</p><p style="font-size:16px;line-height:1.5;margin:0 0 20px">${esc(text.lead)}</p>${rows
      .map((r) => `<div style="margin:0 0 16px"><p style="margin:0 0 8px;font-size:18px;font-weight:bold">${esc(r.label)}</p><a href="${esc(r.url)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:12px">Pay ${esc(r.price)} once</a></div>`)
      .join("")}${more ? `<p style="font-size:14px">${esc(more)}</p>` : ""}<p style="font-size:14px;line-height:1.5;color:#5d6b89;margin:20px 0 0">${esc(text.after)}</p></div><p style="font-size:12px;line-height:1.5;color:#5d6b89;margin:16px 8px">${esc(why)}</p></div></body></html>`,
  };
};

const digest = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");

export const sendReminders = async (env: Bindings, at = Date.now()) => {
  if (!remindersReady(env)) return { sent: 0, failed: 0 };
  const db = env.DB;
  const today = await db.prepare("SELECT COUNT(DISTINCT user_id || stage || sent_at) AS n FROM reminders WHERE sent_at > ?").bind(at - DAY).first<{ n: number }>();
  // Alerts ("move your car") share the daily allowance and can't wait, so reminders leave some for them.
  const limit = emailLimit(env);
  const alerts = await alertEmailsSince(db, at - DAY);
  let room = Math.min(PER_RUN, limit - (today?.n ?? 0) - Math.max(alerts, Math.min(ALERT_RESERVE, Math.floor(limit / 3))));
  let sent = 0;
  let failed = 0;

  // Most urgent first, in case there are more than can go out today.
  for (const stage of ["pausing", "last_day", "start", "week"] as const) {
    if (room <= 0) break;
    // The first two filters use small indexes, so this stays cheap however many stickers there are.
    const [when, from, to] =
      stage === "start"
        ? ["t.free_until = 1 AND t.activated_at > ?2 AND t.activated_at <= ?3", at - 2 * DAY, at - 10 * HOUR]
        : ["t.free_until IS NOT NULL AND t.free_until > ?2 AND t.free_until <= ?3", at - STAGES[stage].to, at - STAGES[stage].from];
    const { results } = await db
      .prepare(
        `SELECT t.id, t.vehicle_no, t.free_until, t.activated_at, t.keep_price, t.keep_currency, t.extra_days, t.time_zone, t.emergency_enabled, u.id AS user_id, u.email, u.name
         FROM tags t ${stage === "start" ? "INDEXED BY tags_waiting" : ""} JOIN users u ON u.id = t.owner_id LEFT JOIN reminders r ON r.tag_id = t.id AND r.user_id = u.id AND r.stage = ?1
         WHERE ${when} AND t.paid_at IS NULL
           AND t.status = 'active' AND t.blocked_at IS NULL AND t.refunded_at IS NULL AND t.keep_price > 0${stage === "last_day" || stage === "start" ? "" : " AND t.extra_days > 0"}
           AND (r.tag_id IS NULL OR (r.sent_at IS NULL AND r.attempts < ${MAX_ATTEMPTS}))
         ORDER BY ${stage === "start" ? "t.activated_at" : "t.free_until"}, u.id LIMIT 300`
      )
      .bind(stage, from, to)
      .all<Due>();

    // One email per person and end date, however many stickers they have.
    const groups = new Map<string, Due[]>();
    for (const row of results) {
      if (stage === "start" && (at < endOfNextDay(row) - 14 * HOUR || at >= endOfNextDay(row))) continue;
      const key = `${row.user_id}|${row.free_until}|${row.extra_days}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    for (const stickers of [...groups.values()].slice(0, room)) {
      room--;
      const { user_id, email } = stickers[0];
      const ids = JSON.stringify(stickers.map((s) => s.id));
      // Recorded before sending. The key below makes a repeat harmless if this run dies halfway.
      await db
        .prepare(
          `INSERT INTO reminders (tag_id, user_id, stage, tried_at) SELECT value, ?1, ?2, ?3 FROM json_each(?4) WHERE true
           ON CONFLICT (tag_id, user_id, stage) DO UPDATE SET attempts = attempts + 1, tried_at = ?3`
        )
        .bind(user_id, stage, at, ids)
        .run();
      try {
        const res = await fetch(`${env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
          method: "POST",
          headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `reminder-${await digest(`${stage}|${user_id}|${ids}`)}` },
          body: JSON.stringify({ from: env.REMINDER_FROM, to: [email], reply_to: env.REMINDER_REPLY_TO, ...writeReminder(stage, stickers, env.ACCOUNT_ORIGIN) }),
        });
        if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
        await db.prepare("UPDATE reminders SET sent_at = ?1 WHERE user_id = ?2 AND stage = ?3 AND tag_id IN (SELECT value FROM json_each(?4))").bind(at, user_id, stage, ids).run();
        sent++;
      } catch (error) {
        failed++;
        console.error("Reminder not sent, will try again next hour", stage, error);
      }
    }
  }
  return { sent, failed };
};
