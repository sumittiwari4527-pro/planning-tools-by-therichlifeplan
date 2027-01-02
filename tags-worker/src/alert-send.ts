// Gets an alert to the owner: push to their phones, WhatsApp if they have it, and email when neither worked.
import type { Bindings } from "./env";
import type { Tag } from "./db";
import { createAlertsDb, alertEmailsSince } from "./alerts-db";
import { isReason, REASONS, TEST, WHATSAPP_PER_MONTH, whatsappNumber, type Alert, type AlertSettings } from "./alert-rules";
import { createDb } from "./db";
import { isPaused } from "./free-period";
import { marketFor } from "./markets";
import { pushReady, sendPush } from "./push";
import { sendWhatsApp, whatsappReady } from "./whatsapp";

const DAY = 86_400_000;
/** Resend's free plan sends 100 emails a day, shared between reminders and alerts. */
export const emailLimit = (env: Bindings) => Number(env.REMINDER_DAILY_LIMIT) || 95;
/** Reminders leave this many free, so a busy reminder day can't stop an alert. */
export const ALERT_RESERVE = 30;
const WHATSAPP_PER_DAY = 200;

export const emailReady = (env: Bindings) => !!(env.RESEND_API_KEY && env.REMINDER_FROM);
/** Alerts are offered only when at least one way to send them is set up. */
export const alertsReady = (env: Bindings) => pushReady(env) || emailReady(env) || whatsappReady(env);

const words = (alert: Alert) => (isReason(alert.reason) ? REASONS[alert.reason] : TEST);
const marketOf = async (env: Bindings, tag: Tag) => marketFor(await createDb(env.DB).listMarkets(), tag.country || "IN");
/** May the owner of this sticker turn alerts on? Stickers from before countries were recorded count as India. */
export const alertsOffered = async (env: Bindings, tag: Tag) => alertsReady(env) && !!(await marketOf(env, tag)).alerts;

export type WhatsAppState = { ok: boolean; why?: "setup" | "country" | "paid" | "number" | "ended" | "month" | "unverified"; used: number };
/** Whether WhatsApp can be used for a sticker right now, and if not, why. */
export const whatsappState = async (env: Bindings, tag: Tag, s: AlertSettings | null): Promise<WhatsAppState> => {
  if (!whatsappReady(env)) return { ok: false, why: "setup", used: 0 };
  if (!(await marketOf(env, tag)).whatsapp_alerts) return { ok: false, why: "country", used: 0 };
  // Free giveaway stickers get WhatsApp once they're paid for.
  if (tag.free_until && !tag.paid_at) return { ok: false, why: "paid", used: 0 };
  if (!whatsappNumber(tag)) return { ok: false, why: "number", used: 0 };
  if (s?.whatsapp_until && s.whatsapp_until < Date.now()) return { ok: false, why: "ended", used: 0 };
  const used = await createAlertsDb(env.DB).whatsappThisMonth(tag.id);
  if (used >= WHATSAPP_PER_MONTH) return { ok: false, why: "month", used };
  return s?.whatsapp_verified === whatsappNumber(tag) ? { ok: true, used } : { ok: false, why: "unverified", used };
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const sendEmail = async (env: Bindings, to: string, tag: Tag, alert: Alert, reminder: boolean) => {
  if (!emailReady(env)) return false;
  const since = Date.now() - DAY;
  const reminders = (await env.DB.prepare("SELECT COUNT(DISTINCT user_id || stage || sent_at) AS n FROM reminders WHERE sent_at > ?").bind(since).first<{ n: number }>())!.n;
  if (reminders + (await alertEmailsSince(env.DB, since)) >= emailLimit(env)) {
    console.error("Alert email not sent: today's email limit is used up");
    return false;
  }
  const { title, text } = words(alert);
  const url = `${env.ACCOUNT_ORIGIN}/alert/${alert.reply_key}`;
  const button = alert.reason === "test" ? "It works" : "Reply";
  const note = alert.reason === "test" ? "You asked for this test in your account." : "Replying doesn't share your number. Alert settings are in your account.";
  try {
    const res = await fetch(`${env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `alert-${alert.id}-${reminder ? 2 : 1}` },
      body: JSON.stringify({
        from: env.REMINDER_FROM,
        to: [to],
        reply_to: env.REMINDER_REPLY_TO,
        subject: `${reminder ? "Reminder: " : ""}${tag.vehicle_no}: ${title}`,
        text: `${title}\n\n${text}\n\n${button}: ${url}\n\n${note}\n\nRichLifeTools`,
        html: `<!doctype html><html lang="en"><body style="margin:0;background:#f8f9fb;font-family:Arial,sans-serif;color:#0f1523"><div style="max-width:520px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border:1px solid #e4e8f0;border-radius:16px;padding:24px"><p style="margin:0 0 16px;font-size:16px;font-weight:bold">${esc(tag.vehicle_no)}</p><p style="font-size:22px;line-height:1.3;font-weight:bold;margin:0 0 8px">${esc(title)}</p><p style="font-size:16px;line-height:1.5;margin:0 0 20px">${esc(text)}</p><a href="${esc(url)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:12px">${button}</a></div><p style="font-size:12px;line-height:1.5;color:#5d6b89;margin:16px 8px">${note}</p></div></body></html>`,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return true;
    console.error("Alert email not accepted", res.status, (await res.text()).slice(0, 200));
  } catch (error) {
    console.error("Alert email failed", error);
  }
  return false;
};

/** Resend needs the owner's address, which is the one they sign in with. */
const ownerEmail = async (env: Bindings, userId: string) => (await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(userId).first<{ email: string }>())?.email;

const pushToOwner = async (env: Bindings, userId: string, message: unknown, topic: string) => {
  if (!pushReady(env)) return 0;
  const adb = createAlertsDb(env.DB);
  const results = await Promise.all(
    (await adb.devices(userId)).map(async (device) => {
      const result = await sendPush(env, device, message, topic);
      if (result === "gone") await adb.dropDevice(device.id);
      return result;
    })
  );
  return results.filter((r) => r === "sent").length;
};

/**
 * Sends one alert, test or reminder and records what was accepted. Returns how many channels took it.
 * A reminder always goes by email too: the first alert wasn't noticed.
 */
export const deliver = async (env: Bindings, tag: Tag, s: AlertSettings, alert: Alert, reminder = false) => {
  const adb = createAlertsDb(env.DB);
  const test = alert.reason === "test";
  const { title, text } = words(alert);
  const message = {
    title: reminder ? `Reminder: ${title}` : title,
    body: test ? text : `${tag.vehicle_no}: ${text}`,
    // A reminder needs its own, because iPhones may swap a notification with the same one silently.
    tag: alert.reply_key + (reminder ? "-2" : ""),
    url: `${env.ACCOUNT_ORIGIN}/alert/${alert.reply_key}`,
    actions: test ? [{ action: "ok", title: "It works" }] : [{ action: "coming5", title: "Coming in 5 min" }, { action: "open", title: "Other reply" }],
  };
  const byWhatsApp = async () => {
    if (!s.whatsapp) return null;
    const state = await whatsappState(env, tag, s);
    // A test may go to a number that hasn't answered yet: that's how it gets confirmed.
    if (!state.ok && !(test && state.why === "unverified")) return null;
    if ((await adb.whatsappToday()) >= (Number(env.WHATSAPP_DAILY_LIMIT) || WHATSAPP_PER_DAY)) return console.error("WhatsApp not sent: today's limit is used up"), null;
    return sendWhatsApp(env, whatsappNumber(tag), { name: tag.display_name, vehicle: tag.vehicle_no, message: test ? "This is a test alert. Tap any reply to confirm it works" : title }, alert.reply_key);
  };
  const [push, waId] = await Promise.all([s.push ? pushToOwner(env, alert.user_id, message, alert.reply_key) : 0, byWhatsApp()]);
  // Someone who only chose WhatsApp still hears about their car when it's used up, ended or down.
  const to = (s.email || !s.push) && (reminder || (!push && !waId)) ? await ownerEmail(env, alert.user_id) : undefined;
  const email = to && (await sendEmail(env, to, tag, alert, reminder)) ? 1 : 0;
  await adb.saveSent(alert.id, { push, email, waId });
  return push + email + (waId ? 1 : 0);
};

const EMAIL_SECONDS = 15;
/**
 * Apple and Google only tell us they accepted a notification, not that it was shown (Focus, silent mode, no signal).
 * So if the owner hasn't replied shortly after, email them too. Runs after the person who scanned has their answer.
 */
export const emailIfNoReply = async (env: Bindings, tag: Tag, alertId: string) => {
  const seconds = Number(env.ALERT_EMAIL_SECONDS || EMAIL_SECONDS);
  await new Promise((done) => setTimeout(done, seconds * 1000));
  const adb = createAlertsDb(env.DB);
  const [alert, s] = await Promise.all([adb.byId(alertId), adb.settings(tag.id, tag.owner_id)]);
  if (!alert || !s?.email || alert.reply || alert.reported_at || alert.emails_sent || alert.wa_sent || alert.failed) return;
  if (s.muted_until && s.muted_until > Date.now()) return;
  const to = await ownerEmail(env, alert.user_id);
  if (to && (await sendEmail(env, to, tag, alert, false))) await adb.saveSent(alert.id, { push: 0, email: 1, waId: null });
};

/** WhatsApp took the message but couldn't deliver it (number not on WhatsApp, for example). Email instead if nothing else went out. */
export const whatsappFailed = async (env: Bindings, messageId: string) => {
  const adb = createAlertsDb(env.DB);
  const alert = await adb.byWhatsAppId(messageId);
  if (!alert || alert.push_sent || alert.emails_sent || alert.reply) return;
  const tag = await createDb(env.DB).getTag(alert.tag_id);
  const s = tag && (await adb.settings(tag.id, alert.user_id));
  const to = s && (s.email || !s.push) && tag?.owner_id === alert.user_id && !isPaused(tag) ? await ownerEmail(env, alert.user_id) : undefined;
  if (tag && to && (await sendEmail(env, to, tag, alert, false))) await adb.saveSent(alert.id, { push: 0, email: 1, waId: null });
};

export const thankOwner = (env: Bindings, tag: Tag, alert: Alert) =>
  pushToOwner(env, alert.user_id, { title: "Thank you!", body: `${tag.vehicle_no}: the person waiting says it's sorted.`, tag: `${alert.reply_key}-3`, url: `${env.ACCOUNT_ORIGIN}/dashboard/${tag.id}/alerts`, actions: [] }, alert.reply_key);
