// "Ask owner to move car": the scan page's API, the owner's reply, alert settings and WhatsApp's webhook.
import { Hono } from "hono";
import { html } from "hono/html";
import type { Context } from "hono";
import { accountMessagePage, paymentPage } from "./account-views";
import { createAlertsDb } from "./alerts-db";
import { anyOn, isMuted, isOver, isReason, isReply, MUTE, plateMatches, PRIVACY, privacyNow, remindAt, REPLIES, TESTS_PER_DAY, WAIT, WHATSAPP_PER_MONTH, whatsappNumber, whatsappWording, WRONG_TRIES, WRONG_WINDOW, type Alert, type AlertSettings, type Privacy } from "./alert-rules";
import { alertsOffered, deliver, emailIfNoReply, emailReady, thankOwner, whatsappFailed, whatsappState } from "./alert-send";
import { alertsPage, MANIFEST, replyPage, SERVICE_WORKER } from "./alert-views";
import { currentUser, devLoginAllowed } from "./auth";
import { createDb, type Tag } from "./db";
import type { Env } from "./env";
import { isPaused, money, zone } from "./free-period";
import { ICONS } from "./icon";
import { areKeys, fromBase64url, isPushEndpoint, pushReady } from "./push";
import { checkPaymentSignature, razorpayCreds } from "./razorpay";
import { canRenew, renewalByOrder, settleRenewal, startRenewal, yearPrice } from "./renewal";
import { sha256Hex, TAG_ID_PATTERN, TAG_ID_REGEX, timingSafeEqualStr } from "./util";
import { isFromMeta, readWebhook, whatsappReady } from "./whatsapp";

type Ctx = Context<Env>;
const KEY = "[A-Za-z0-9_-]{22}";
const alerts = new Hono<Env>();
const adb = (c: Ctx) => createAlertsDb(c.env.DB);
const db = (c: Ctx) => createDb(c.env.DB);
const note = (c: Ctx, title: string, text: string, status: 200 | 202 | 400 | 404 | 410, cta?: { href: string; label: string }) => c.html(accountMessagePage(title, text, { siteOrigin: c.env.SITE_ORIGIN, cta }), status);

/** Settings that count right now: alerts on, and the sticker itself working. */
export const liveSettings = async (env: Env["Bindings"], tag: Tag): Promise<AlertSettings | null> => {
  if (tag.status !== "active" || tag.blocked_at || isPaused(tag)) return null;
  const s = await createAlertsDb(env.DB).settings(tag.id, tag.owner_id);
  return anyOn(s) ? s : null;
};

// ------------------------------------------------------------------ the person who scanned (no sign-in)

const view = (alert: Alert, tag: Tag, s: AlertSettings | null, joined = false) => {
  const at = Date.now();
  const state = alert.reported_at || isOver(alert, at) || !s ? "ended" : alert.failed ? "failed" : alert.reply ? "replied" : "waiting";
  const remind = state === "waiting" || state === "replied" ? remindAt(alert) : null;
  const privacy = privacyNow(s);
  // The number is sent only when the owner allows it, never just hidden on the page.
  const mayCall = tag.show_call && tag.phone && (privacy === "everyone" || (privacy === "no_reply" && (state === "failed" || (state === "waiting" && at - alert.created_at >= WAIT))));
  return {
    id: alert.id,
    state,
    joined,
    reply: isReply(alert.reply) ? REPLIES[alert.reply].text : null,
    sentAgo: at - alert.created_at,
    repliedAgo: alert.replied_at ? at - alert.replied_at : null,
    remindIn: remind === null ? null : Math.max(0, remind - at),
    reminded: !!alert.reminded_at,
    thanked: !!alert.thanked_at,
    call: state !== "ended" && mayCall ? tag.phone : null,
  };
};

alerts.use("/api/alerts/*", async (c, next) => (await next(), c.header("Cache-Control", "no-store")));

alerts.post("/api/alerts", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const tagId = String(body.tag ?? "");
  if (!TAG_ID_REGEX.test(tagId) || !isReason(body.reason)) return c.json({ error: "Please scan the sticker again." }, 400);
  const tag = await db(c).getTag(tagId);
  const s = tag && (await liveSettings(c.env, tag));
  if (!tag || !s) return c.json({ error: "This owner isn't taking alerts. Scan the sticker again to see other ways to contact them." }, 404);

  const at = Date.now();
  if (s.wrong_tries >= WRONG_TRIES && s.wrong_since > at - WRONG_WINDOW) return c.json({ error: "Too many wrong tries. Please wait 15 minutes." }, 429);
  if (!plateMatches(tag.vehicle_no, body.plate)) {
    await adb(c).wrongTry(tag.id);
    return c.json({ error: "That doesn't match this car's number plate. Check it and try again." }, 422);
  }
  if (isMuted(s)) return c.json({ error: "The owner isn't taking alerts right now. Please try again later." }, 409);

  const alert = await adb(c).start(tag.id, s.user_id, body.reason);
  if (!alert) {
    const current = await adb(c).current(tag.id, body.reason);
    return current && !current.reported_at ? c.json(view(current, tag, s, true)) : c.json({ error: "This owner has had several alerts already. Please try again later." }, 429);
  }
  await deliver(c.env, tag, s, alert);
  c.executionCtx.waitUntil(emailIfNoReply(c.env, tag, alert.id).catch((error) => console.error("Backup email failed", error)));
  return c.json(view((await adb(c).byId(alert.id))!, tag, s));
});

const findAlert = async (c: Ctx) => {
  const alert = await adb(c).byId(c.req.param("id") ?? "");
  const tag = alert && alert.reason !== "test" && (await db(c).getTag(alert.tag_id));
  // After a handover the alert belonged to the old owner.
  if (!alert || !tag || tag.owner_id !== alert.user_id) return null;
  return { alert, tag, s: await liveSettings(c.env, tag) };
};
const gone = (c: Ctx) => c.json({ error: "This alert has ended." }, 404);

alerts.get(`/api/alerts/:id{${KEY}}`, async (c) => {
  const found = await findAlert(c);
  return found ? c.json(view(found.alert, found.tag, found.s)) : gone(c);
});
alerts.post(`/api/alerts/:id{${KEY}}/remind`, async (c) => {
  const found = await findAlert(c);
  if (!found?.s || isOver(found.alert)) return gone(c);
  const due = remindAt(found.alert);
  if (isMuted(found.s)) return c.json({ error: "The owner isn't taking alerts right now." }, 409);
  if (due === null || due > Date.now() || !(await adb(c).remind(found.alert.id))) return c.json({ error: "You can't send a reminder right now." }, 409);
  await deliver(c.env, found.tag, found.s, found.alert, true);
  return c.json(view((await adb(c).byId(found.alert.id))!, found.tag, found.s));
});
alerts.post(`/api/alerts/:id{${KEY}}/thanks`, async (c) => {
  const found = await findAlert(c);
  if (!found || isOver(found.alert)) return gone(c);
  if ((await adb(c).thank(found.alert.id)) && found.s?.push) c.executionCtx.waitUntil(thankOwner(c.env, found.tag, found.alert));
  return c.json(view((await adb(c).byId(found.alert.id))!, found.tag, found.s));
});

// ------------------------------------------------------------------ the owner's reply: the secret link is the permission

const ownAlert = async (c: Ctx) => {
  const alert = await adb(c).byReplyKey(c.req.param("key") ?? "");
  const tag = alert && (await db(c).getTag(alert.tag_id));
  const s = tag && tag.owner_id === alert.user_id ? await adb(c).settings(tag.id, tag.owner_id) : null;
  return alert && tag && s && !isOver(alert) ? { alert, tag, s } : null;
};
const tooLate = (c: Ctx) => note(c, "This alert has ended", "It's too old to answer, or the sticker has a new owner.", 410, { href: "/dashboard", label: "My stickers" });

// Opening the page never answers by itself: mail apps open links to check them.
alerts.get(`/alert/:key{${KEY}}`, async (c) => {
  c.header("Cache-Control", "no-store");
  const found = await ownAlert(c);
  if (!found) return tooLate(c);
  const done = c.req.query("done");
  return c.html(replyPage(found.alert, found.tag, { siteOrigin: c.env.SITE_ORIGIN, muted: isMuted(found.s), hidden: privacyNow(found.s) !== "everyone", done: done === "reply" || done === "mute" || done === "report" || done === "test" ? done : undefined }));
});
alerts.post(`/alert/:key{${KEY}}`, async (c) => {
  const found = await ownAlert(c);
  if (!found) return tooLate(c);
  const f = await c.req.parseBody();
  const { alert, tag } = found;
  const finish = (done: string) => (c.req.header("Accept") === "application/json" ? c.json({ ok: true }) : c.redirect(`/alert/${alert.reply_key}?done=${done}`, 303));
  if (alert.reason === "test") {
    if (await adb(c).reply(alert.id, "ok")) await adb(c).confirmTest(tag.id, alert.user_id);
    return finish("test");
  }
  if (f.report) {
    await adb(c).report(alert.id);
    await adb(c).mute(tag.id, alert.user_id, Date.now() + MUTE);
    return finish("report");
  }
  if (f.mute) {
    await adb(c).mute(tag.id, alert.user_id, Date.now() + MUTE);
    return finish("mute");
  }
  if (!isReply(f.reply) || !(await adb(c).reply(alert.id, f.reply))) return tooLate(c);
  return finish("reply");
});

// ------------------------------------------------------------------ settings (signed-in owners)

const own = async (c: Ctx) => {
  const user = await currentUser(c, db(c));
  if (!user) return { page: c.redirect(`/login?next=${encodeURIComponent(new URL(c.req.url).pathname)}`) };
  const tag = await db(c).getTag(c.req.param("id") ?? "");
  if (!tag || tag.owner_id !== user.id || tag.status === "unactivated") return { page: note(c, "Not found", "This sticker isn't in your account.", 404, { href: "/dashboard", label: "My stickers" }) };
  const s = await adb(c).settings(tag.id, user.id);
  // Turning a country off stops new sign-ups there. People who have alerts keep them.
  if (!anyOn(s) && !(await alertsOffered(c.env, tag))) return { page: note(c, "Alerts aren't available yet", "We haven't turned them on where you are.", 404, { href: `/dashboard/${tag.id}`, label: "Back to sticker" }) };
  return { user, tag, s };
};
const PATH = `/dashboard/:id{${TAG_ID_PATTERN}}/alerts`;

alerts.get(PATH, async (c) => {
  const { page, user, tag, s } = await own(c);
  if (page) return page;
  const q = c.req.query();
  const FLASH: Record<string, { kind: "ok" | "err"; text: string }> = {
    on: { kind: "ok", text: "Alerts are on. Now send yourself a test." },
    saved: { kind: "ok", text: "Saved." },
    off: { kind: "ok", text: "Alerts are off. Your contact buttons show on the scan page again." },
    sent: { kind: "ok", text: "Test sent. When it arrives, tap “It works”. In WhatsApp, tap any reply." },
    failed: { kind: "err", text: "The test couldn't be sent. Turn notifications on again for this phone, or turn on email, then try once more." },
    limit: { kind: "err", text: "That's all the tests for today. Please try again tomorrow." },
    renewed: { kind: "ok", text: s?.whatsapp ? "Payment received. WhatsApp alerts are on for another year." : "Payment received. Tick WhatsApp below and save to start getting alerts there." },
    number: { kind: "err", text: "Your WhatsApp number changed while this page was open. Check it below, then save again." },
  };
  const price = await yearPrice(c.env, tag);
  const found = Object.keys(FLASH).find((k) => k in q);
  const [devices, recent, whatsapp] = await Promise.all([adb(c).devices(user.id), adb(c).recent(tag.id, user.id), whatsappState(c.env, tag, s)]);
  return c.html(alertsPage(user, tag, { siteOrigin: c.env.SITE_ORIGIN, settings: s, devices, recent, whatsapp, yearly: price ? money(price.amount, price.currency) : undefined, renew: canRenew(tag, s, price), pushKey: pushReady(c.env) ? c.env.VAPID_PUBLIC_KEY : undefined, email: emailReady(c.env), flash: found ? FLASH[found] : undefined }));
});

alerts.post(PATH, async (c) => {
  const { page, user, tag, s } = await own(c);
  if (page) return page;
  const f = await c.req.parseBody();
  const back = (why: string) => c.redirect(`/dashboard/${tag.id}/alerts?${why}=1`, 303);
  const number = whatsappNumber(tag);
  const state = await whatsappState(c.env, tag, s);
  const wants = f.whatsapp === "1" && (state.ok || ["unverified", "month", "ended"].includes(state.why ?? ""));
  // Permission counts only for the number they were shown.
  if (wants && f.whatsapp_shown !== number) return back("number");
  const next = {
    push: f.push === "1" && (await adb(c).devices(user.id)).length > 0,
    email: f.email === "1" && emailReady(c.env),
    whatsapp: wants,
    privacy: (s?.tested_at && PRIVACY.includes(f.privacy as Privacy) ? f.privacy : s?.privacy ?? "everyone") as Privacy,
  };
  // A WhatsApp number nobody has confirmed can't be the only way to reach them.
  if (next.whatsapp && !next.push && !next.email && !state.ok && emailReady(c.env)) next.email = true;
  const on = anyOn({ push: +next.push, email: +next.email, whatsapp: +next.whatsapp });
  await adb(c).saveSettings(tag.id, user.id, on ? next : { ...next, privacy: "everyone" });
  const price = await yearPrice(c.env, tag);
  if (!!s?.whatsapp !== wants) await adb(c).addConsent(user.id, tag.id, wants, number, whatsappWording(number, price ? money(price.amount, price.currency) : undefined), "account");
  return back(!on ? "off" : f.start ? "on" : "saved");
});

/** A phone where the owner tapped "Allow". Turns alerts on for this sticker too. */
alerts.post(`${PATH}/device`, async (c) => {
  const { page, user, tag, s } = await own(c);
  if (page) return c.json({ error: "Please sign in again." }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const device = { endpoint: String(body.endpoint ?? ""), p256dh: String(body.keys?.p256dh ?? ""), auth: String(body.keys?.auth ?? "") };
  if (!isPushEndpoint(device.endpoint, devLoginAllowed(c) ? c.env.PUSH_TEST_ORIGIN : undefined) || !areKeys(device.p256dh, device.auth)) return c.json({ error: "This browser isn't supported." }, 400);
  await adb(c).addDevice(user.id, { id: await sha256Hex(device.endpoint), ...device });
  await adb(c).saveSettings(tag.id, user.id, { push: true, email: s && anyOn(s) ? !!s.email : emailReady(c.env), whatsapp: !!s?.whatsapp, privacy: s?.privacy ?? "everyone" });
  return c.json({ ok: true });
});
alerts.post(`${PATH}/test`, async (c) => {
  const { page, user, tag, s } = await own(c);
  if (page) return page;
  const to = (why: string) => c.redirect(`/dashboard/${tag.id}/alerts?${why}=1`, 303);
  if (!s || !anyOn(s)) return to("failed");
  const alert = await adb(c).startTest(tag.id, user.id, TESTS_PER_DAY);
  if (!alert) return to("limit");
  return to((await deliver(c.env, tag, s, alert)) ? "sent" : "failed");
});
alerts.post(`${PATH}/unmute`, async (c) => {
  const { page, user, tag } = await own(c);
  if (page) return page;
  await adb(c).mute(tag.id, user.id, null);
  return c.redirect(`/dashboard/${tag.id}/alerts?saved=1`, 303);
});

// ------------------------------------------------------------------ another year of WhatsApp

alerts.get(`${PATH}/renew`, async (c) => {
  const { page, user, tag, s } = await own(c);
  if (page) return page;
  const price = await yearPrice(c.env, tag);
  if (!price || !canRenew(tag, s, price)) return c.redirect(`/dashboard/${tag.id}/alerts`);
  const until = s!.whatsapp_until!;
  const ended = until < Date.now();
  const day = new Date(until).toLocaleDateString("en-IN", { timeZone: zone(tag.time_zone), dateStyle: "long" });
  return c.html(
    paymentPage(user, tag, { siteOrigin: c.env.SITE_ORIGIN, keyId: c.env.RAZORPAY_KEY_ID }, {
      here: `/dashboard/${tag.id}/alerts/renew`,
      paidUrl: `/dashboard/${tag.id}/alerts?renewed=1`,
      title: "Renew WhatsApp alerts",
      heading: html`<h1>Renew WhatsApp alerts</h1>`,
      price: money(price.amount, price.currency),
      text: ended ? `Your WhatsApp alerts ended on ${day}. This turns them back on for 1 year from today.` : `Your WhatsApp alerts end on ${day}. This adds 1 year after that date.`,
      points: [`Up to ${WHATSAPP_PER_MONTH} WhatsApp alerts a month for this sticker.`, "Paid once. Nothing is charged automatically next year.", "Your sticker, phone notifications and email alerts stay free, whether or not you renew."],
      description: "WhatsApp alerts, 1 year",
    })
  );
});
alerts.post(`${PATH}/renew/order`, async (c) => {
  const { page, user, tag, s } = await own(c);
  if (page) return c.json({ error: "Please sign in again." }, 401);
  const price = await yearPrice(c.env, tag);
  if (!price || !canRenew(tag, s, price)) return c.json({ error: "There's nothing to renew for this sticker right now." }, 409);
  try {
    const order = await startRenewal(c.env.DB, tag, user.id, price, razorpayCreds(c));
    return order === "paid" ? c.json({ paid: true }) : c.json({ orderId: order.order_id, amount: order.amount, currency: order.currency });
  } catch (error) {
    console.error("Couldn't start renewal", tag.id, error);
    return c.json({ error: "Couldn't start the payment. Please try again in a moment." }, 502);
  }
});
alerts.post(`${PATH}/renew/confirm`, async (c) => {
  const { page, tag } = await own(c);
  if (page) return page;
  const f = await c.req.parseBody();
  const proof = { orderId: String(f.razorpay_order_id ?? ""), paymentId: String(f.razorpay_payment_id ?? ""), signature: String(f.razorpay_signature ?? "") };
  const saved = await renewalByOrder(c.env.DB, proof.orderId);
  const back = { href: `/dashboard/${tag.id}/alerts`, label: "Back to alerts" };
  if (!saved || saved.tag_id !== tag.id || !(await checkPaymentSignature(proof, c.env.RAZORPAY_KEY_SECRET))) return note(c, "Payment details don't match", "We couldn't match this payment to your sticker. If money left your account, contact support with your payment ID.", 400, back);
  const paid = await settleRenewal(c.env.DB, saved, razorpayCreds(c)).catch((error) => (console.error("Renewal not confirmed", saved.order_id, error), false));
  if (paid) return c.redirect(`/dashboard/${tag.id}/alerts?renewed=1`, 303);
  // Razorpay sometimes needs a minute. The webhook adds the year when it's ready.
  return note(c, "Your payment is being confirmed", "This usually takes under a minute, and you don't need to pay again. Your alerts update by themselves.", 202, back);
});

// ------------------------------------------------------------------ files the phone needs

alerts.get("/push-sw.js", (c) => c.body(SERVICE_WORKER, 200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" }));
alerts.get("/manifest.webmanifest", (c) => c.body(JSON.stringify(MANIFEST), 200, { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" }));
alerts.get("/:file{icon-(192|512)\\.png}", (c) =>
  c.body(fromBase64url(ICONS[c.req.param("file") === "icon-512.png" ? 512 : 192].replace(/=+$/, "")).buffer as ArrayBuffer, 200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=604800" })
);

// ------------------------------------------------------------------ WhatsApp calls this (set up once in Meta's dashboard)

alerts.get("/api/whatsapp/webhook", (c) => {
  const q = c.req.query();
  return whatsappReady(c.env) && q["hub.mode"] === "subscribe" && timingSafeEqualStr(q["hub.verify_token"] ?? "", c.env.WHATSAPP_VERIFY_TOKEN!) ? c.text(q["hub.challenge"] ?? "") : c.text("Not allowed", 403);
});
alerts.post("/api/whatsapp/webhook", async (c) => {
  if (!whatsappReady(c.env)) return c.text("Not set up", 404);
  const body = await c.req.text();
  if (!(await isFromMeta(c.env, body, c.req.header("X-Hub-Signature-256") ?? ""))) return c.text("Not allowed", 401);
  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return c.text("Invalid", 400);
  }
  const d = adb(c);
  for (const m of readWebhook(event, c.env.WHATSAPP_PHONE_ID!)) {
    if (m.kind === "stop") await d.stopWhatsApp(m.from);
    else if (m.kind === "failed") await whatsappFailed(c.env, m.messageId);
    else {
      const alert = m.replyKey ? await d.byReplyKey(m.replyKey) : m.messageId ? await d.byWhatsAppId(m.messageId) : null;
      const tag = alert && (await db(c).getTag(alert.tag_id));
      // Only the number the alert was sent to may answer it.
      if (!alert || !tag || tag.owner_id !== alert.user_id || isOver(alert) || whatsappNumber(tag) !== `+${m.from}`) continue;
      if (alert.reason === "test") {
        if (!(await d.reply(alert.id, "ok"))) continue;
        await d.confirmTest(tag.id, alert.user_id);
        await d.verifyWhatsApp(tag.id, alert.user_id, whatsappNumber(tag));
      } else await d.reply(alert.id, m.reply);
    }
  }
  return c.json({ ok: true });
});

export default alerts;
