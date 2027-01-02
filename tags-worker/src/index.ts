import { Hono } from "hono";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import QRCode from "qrcode";
import {
  currentUser,
  devLoginAllowed,
  endSession,
  rememberSignedIn,
  finishGoogleLogin,
  safeNext,
  startGoogleLogin,
  startSession,
} from "./auth";
import admin, { adminAccess } from "./admin";
import alerts, { liveSettings } from "./alerts";
import { anyOn, privacyNow } from "./alert-rules";
import { alertsOffered, alertsReady } from "./alert-send";
import { createAlertsDb } from "./alerts-db";
import partner, { activePartner } from "./partner";
import { createDb, SCAN_ACTIONS, type Db, type ScanAction, type Tag, type TagDetails, type TagPayment, type User } from "./db";
import type { Env } from "./env";
import { CHANNELS, consentWording } from "./consent";
import { canPay, freeUntil, isPaused } from "./free-period";
import { geo } from "./geo";
import { sendReminders } from "./reminders";
import { renewalByOrder, sendRenewals, settleRenewal } from "./renewal";
import { applyRefunds, checkRefunds } from "./refunds";
import { countryName, ELSEWHERE, emergencyNumber, isCountry, marketFor, PRODUCT_IDS } from "./markets";
import { checkPaymentSignature, createKeepOrder, findKeepPayment, loadPaidTagOrder, NotATagOrder, NotFoundAtRazorpay, razorpayCreds, verifyTagOrderPayment, type VerifiedTagOrder } from "./razorpay";
import {
  activationToken,
  cleanEmail,
  cleanPhone,
  cleanText,
  hmacSha256Hex,
  TAG_ID_PATTERN,
  TAG_ID_REGEX,
  timingSafeEqualStr,
  transferToken,
  unsubscribeToken,
} from "./util";
import { acceptTransferPage, accountMessagePage, activatePage, dashboardPage, editPage, loginPage, payPage, termsKey, unsubscribePage } from "./account-views";
import { messagePage as scanMessagePage, notActivatedPage, scanPage } from "./views";

type Ctx = Context<Env>;

const app = new Hono<Env>();
/** Error and notice pages: the full account layout, except on a scanned sticker's own page. */
const messagePage = (c: Ctx, title: string, text: string, cta?: { href: string; label: string }) =>
  SCAN_PATH.test(new URL(c.req.url).pathname)
    ? scanMessagePage(title, text)
    : accountMessagePage(title, text, { siteOrigin: c.env.SITE_ORIGIN, cta });
const db = (c: Ctx): Db => createDb(c.env.DB);
const loginRedirect = (c: Ctx) => {
  const url = new URL(c.req.url);
  return c.redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
};

// The payment pages only: Razorpay's bank pop-ups must be able to report back, and it checks which site opened it.
// Registered before secureHeaders so these win.
app.on("GET", [`/dashboard/:id{${TAG_ID_PATTERN}}/pay`, `/dashboard/:id{${TAG_ID_PATTERN}}/alerts/renew`], async (c, next) => {
  await next();
  c.header("Cross-Origin-Opener-Policy", "unsafe-none");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Cache-Control", "no-store");
});

// "same-origin" keeps private links out of other sites' logs, while letting browsers send the
// Origin header on our own forms (with "no-referrer" they send "null", which older phones need).
app.use("*", secureHeaders({ referrerPolicy: "same-origin" }));

/**
 * One worker, two addresses:
 * - TAG_ORIGIN: only what a scanned QR needs (scan page, demo) plus the APIs
 * - ACCOUNT_ORIGIN: sign-in, activation, transfers and the dashboard
 * A page opened on the wrong address is sent to the right one.
 */
const SCAN_PATH = new RegExp(`^/(${TAG_ID_PATTERN}|demo)$`);
app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  const tagHost = new URL(c.env.TAG_ORIGIN).host;
  const accountHost = new URL(c.env.ACCOUNT_ORIGIN).host;
  if (tagHost === accountHost || url.pathname.startsWith("/api/")) return next();
  const isScan = SCAN_PATH.test(url.pathname);

  if (url.host === tagHost) {
    if (isScan) return next();
    if (url.pathname === "/") return c.redirect(`${c.env.SITE_ORIGIN}/products/smart-parking-sticker`);
    return c.req.method === "GET" ? c.redirect(`${c.env.ACCOUNT_ORIGIN}${url.pathname}${url.search}`) : c.notFound();
  }
  if (url.host === accountHost) {
    if (isScan) return c.redirect(`${c.env.TAG_ORIGIN}${url.pathname}`);
    if (url.pathname === "/") return c.redirect("/dashboard");
    return next();
  }
  return c.notFound();
});

// Form posts must come from this site. The JSON API below has its own CORS rules.
app.use("/dashboard/*", csrf());
app.use("/activate/*", csrf());
app.use("/transfer/*", csrf());
app.use("/logout", csrf());
app.use("/dev/*", csrf());
app.use("/alert/*", csrf());

app.get("/", (c) => c.redirect("/dashboard"));
app.route("/admin", admin);
app.route("/partner", partner);
app.route("/", alerts);

// ------------------------------------------------------------------ public scan page

const DEMO: TagDetails & { id: string } = {
  id: "demo",
  display_name: "Rahul",
  phone: "+910000000000",
  email: "",
  vehicle_no: "DL01AB1234",
  show_call: 1,
  show_email: 0,
  whatsapp_enabled: 1,
  whatsapp_phone: "",
  emergency_enabled: 1,
  emergency_name: "Brother",
  emergency_phone: "+910000000000",
};

// Sample page for the preview QR on the product page. Buttons don't call anyone.
app.get("/demo", async (c) => {
  const alerts = alertsReady(c.env) && !!marketFor(await db(c).listMarkets(), geo(c).country).alerts;
  const page = scanPage(DEMO, c.env.SITE_ORIGIN, { demo: true, alerts, emergency: emergencyNumber(geo(c).country) });
  return c.html(String(page).replace(/href="(tel:|https:\/\/wa\.me)[^"]*"/g, 'href="#" onclick="return false"'));
});

app.get(`/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const tag = await db(c).getTag(c.req.param("id"));
  c.header("Cache-Control", "no-store");
  if (!tag) {
    return c.html(messagePage(c, "Sticker not found", "This QR code isn't linked to a Smart Parking Sticker."), 404);
  }
  if (tag.blocked_at) return c.html(messagePage(c, "This sticker isn't in use", "It has been turned off. If you bought it, please contact the seller or RichLifeTools support."), 410);
  if (tag.status === "unactivated" && tag.refunded_at) return c.html(messagePage(c, "This sticker isn't in use", "Its order was refunded, so it can't be set up."), 410);
  if (tag.status === "unactivated") return c.html(notActivatedPage(tag.id, c.env.ACCOUNT_ORIGIN, await db(c).freeTerms(tag)));
  if (tag.status !== "active") {
    return c.html(
      messagePage(c, "This sticker is turned off", "The owner has turned off this sticker, so no contact details are shown."),
      410
    );
  }
  c.executionCtx.waitUntil(db(c).logScan(tag.id, "view").catch(() => {}));
  const settings = await liveSettings(c.env, tag);
  return c.html(scanPage(tag, c.env.SITE_ORIGIN, { alerts: !!settings, hideContacts: privacyNow(settings) !== "everyone", paused: isPaused(tag) ? `${c.env.ACCOUNT_ORIGIN}/dashboard/${tag.id}/pay` : undefined, emergency: emergencyNumber(geo(c).country) }));
});

// Taps on the scan page buttons (sent with navigator.sendBeacon). No personal data stored.
app.post("/api/events", async (c) => {
  try {
    const body = JSON.parse(await c.req.text()) as { tag?: string; action?: string };
    const action = body.action as ScanAction;
    if (!body.tag || !TAG_ID_REGEX.test(body.tag) || !SCAN_ACTIONS.includes(action) || action === "view") {
      return c.body(null, 400);
    }
    const tag = await db(c).getTag(body.tag);
    if (!tag || tag.status !== "active" || tag.blocked_at) return c.body(null, 404);
    await db(c).logScan(tag.id, action);
    return c.body(null, 204);
  } catch {
    return c.body(null, 400);
  }
});

// ------------------------------------------------------------------ paid order → stickers (called by richlifetools.com)

const activateUrl = async (c: Ctx, tag: Tag) =>
  `${c.env.ACCOUNT_ORIGIN}/activate/${tag.id}?t=${await activationToken(c.env.TAG_LINK_SECRET, tag.id, tag.token_version)}`;

const allowSite = (c: Ctx, next: () => Promise<void>) => {
  const allowed = [c.env.SITE_ORIGIN, ...(c.env.EXTRA_SITE_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean)];
  return cors({ origin: allowed, allowMethods: ["GET", "POST"], allowHeaders: ["Content-Type"], maxAge: 86400 })(c, next);
};
app.use("/api/orders/*", allowSite);
app.use("/api/health", allowSite);
app.use("/api/store", allowSite);

// The website checks this before taking a payment, so nobody pays while stickers can't be created.
app.get("/api/health", async (c) => {
  c.header("Cache-Control", "no-store");
  try {
    await db(c).ping();
    return c.json({ ok: true });
  } catch (error) {
    console.error("Health check failed", error);
    return c.json({ ok: false }, 503);
  }
});

/**
 * What is sold in a country, and for how much. The checkout shows this, and the website's server
 * reads it again when it creates the payment, so a price is only ever set in the admin dashboard.
 * Without ?country= it answers for wherever the visitor is.
 */
app.get("/api/store", async (c) => {
  c.header("Cache-Control", "no-store");
  const asked = c.req.query("country");
  const country = (asked ?? geo(c).country).toUpperCase();
  const markets = await db(c).listMarkets();
  const market = marketFor(markets, country);
  return c.json({
    country: isCountry(country) ? country : "",
    name: isCountry(country) ? countryName(country) : "your country",
    currency: market.currency,
    products: Object.fromEntries(PRODUCT_IDS.map((id) => [id, { on: market.products[id].on, price: market.products[id].price }])),
    // For "Buying from". Hidden for visitors in India while there's nothing else to choose. Someone abroad can
    // pick India, for example to have a printed sticker posted to family there.
    countries: markets.length > 2 || market.country === ELSEWHERE ? markets.filter((m) => m.country !== ELSEWHERE).map((m) => ({ code: m.country, name: countryName(m.country) })).sort((a, b) => a.name.localeCompare(b.name)) : [],
  });
});

/** Saves a paid order and its stickers. Safe to call more than once for the same order. */
const saveOrder = (c: Ctx, verified: VerifiedTagOrder) =>
  db(c).createOrder(
    {
      id: verified.orderId,
      payment_id: verified.paymentId,
      delivery: verified.delivery,
      theme: verified.theme,
      quantity: verified.quantity,
      amount: verified.amount,
      buyer_phone: verified.buyerPhone,
      // 6+ stickers: whoever gets each sticker scans it and sets it up, no links needed.
      open_activation: verified.quantity >= 6 ? 1 : 0,
    },
    verified.emails,
    // Digital orders get their stickers now. Printed orders are posted from stock.
    verified.delivery === "digital" ? verified.quantity : 0,
    { country: verified.country, currency: verified.currency, amount_inr: verified.amountInr }
  );

/** Checks with Razorpay that a saved order is paid, and records it. Safe to call again. */
const settleKeepPayment = async (c: Ctx, saved: TagPayment) => {
  if (saved.paid_at) return true;
  const payment = await findKeepPayment(saved, razorpayCreds(c));
  if (!payment) return false;
  await db(c).markTagPaid(saved, payment.id, payment.amountInr);
  return true;
};

// Razorpay calls this after every payment, so an order is saved even if the buyer closes the
// tab before the order page loads. A 5xx answer makes Razorpay try again later.
app.post("/api/razorpay/webhook", async (c) => {
  const raw = await c.req.text();
  const signature = c.req.header("X-Razorpay-Signature") ?? "";
  if (!c.env.RAZORPAY_WEBHOOK_SECRET) return c.json({ error: "Webhook isn't configured." }, 503);
  if (!timingSafeEqualStr(await hmacSha256Hex(c.env.RAZORPAY_WEBHOOK_SECRET, raw), signature.toLowerCase())) {
    return c.json({ error: "Invalid signature." }, 401);
  }
  let event: any;
  try {
    event = JSON.parse(raw);
  } catch {
    return c.json({ error: "Invalid request." }, 400);
  }
  const refund = event?.payload?.refund?.entity;
  if (event?.event === "refund.processed" && refund?.id) {
    try {
      await applyRefunds(c.env.DB, [refund]);
      return c.json({ ok: true });
    } catch (error) {
      console.error("Webhook refund failed", refund.id, error);
      return c.json({ error: "Couldn't save this refund yet." }, 500);
    }
  }
  const payment = event?.payload?.payment?.entity;
  if (!["payment.captured", "order.paid"].includes(event?.event) || !payment?.id || !payment?.order_id) {
    return c.json({ ignored: true });
  }
  try {
    // A payment to keep a free sticker?
    const keep = await db(c).tagPaymentByOrder(String(payment.order_id));
    if (keep) {
      if (!keep.paid_at && !(await settleKeepPayment(c, keep))) return c.json({ error: "Payment isn't captured yet." }, 500);
      return c.json({ ok: true });
    }
    // Another year of WhatsApp alerts?
    const renewal = await renewalByOrder(c.env.DB, String(payment.order_id));
    if (renewal) return (await settleRenewal(c.env.DB, renewal, razorpayCreds(c))) ? c.json({ ok: true }) : c.json({ error: "Payment isn't captured yet." }, 500);
    await saveOrder(c, await loadPaidTagOrder(String(payment.order_id), String(payment.id), razorpayCreds(c)));
    return c.json({ ok: true });
  } catch (error) {
    if (error instanceof NotATagOrder) return c.json({ ignored: true }); // playbook, MoneyFlow, …
    console.error("Webhook order failed", payment.order_id, error);
    return c.json({ error: "Couldn't save this order yet." }, 500);
  }
});

app.post("/api/orders/register", async (c) => {
  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid request." }, 400);
  }

  try {
    const verified = await verifyTagOrderPayment(
      {
        orderId: String(body.razorpay_order_id ?? ""),
        paymentId: String(body.razorpay_payment_id ?? ""),
        signature: String(body.razorpay_signature ?? ""),
      },
      razorpayCreds(c)
    );
    const { order, tags } = await saveOrder(c, verified);

    return c.json({
      orderId: order.id,
      delivery: order.delivery,
      quantity: order.quantity,
      theme: order.theme,
      openActivation: !!order.open_activation,
      dashboardUrl: `${c.env.ACCOUNT_ORIGIN}/dashboard`,
      stickers: await Promise.all(
        tags.map(async (t) => ({
          id: t.id,
          status: t.status,
          scanUrl: `${c.env.TAG_ORIGIN}/${t.id}`,
          // Only handed out while the sticker is still waiting to be activated.
          activateUrl: t.status === "unactivated" ? await activateUrl(c, t) : null,
        }))
      ),
    });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "Unable to register this order." }, 402);
  }
});

// Set up a sticker straight from the order page, without signing in. The Razorpay proof shows
// this is the buyer. The sticker joins their account when they later sign in with the order email.
app.post("/api/orders/setup", async (c) => {
  let body: Record<string, any>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid request." }, 400);
  }
  const proof = {
    orderId: String(body.razorpay_order_id ?? ""),
    paymentId: String(body.razorpay_payment_id ?? ""),
    signature: String(body.razorpay_signature ?? ""),
  };
  if (!(await checkPaymentSignature(proof, c.env.RAZORPAY_KEY_SECRET))) return c.json({ error: "Invalid payment details." }, 403);

  const d = db(c);
  const [order, tag] = await Promise.all([d.getOrder(proof.orderId), d.getTag(String(body.tagId ?? ""))]);
  if (!order || order.payment_id !== proof.paymentId || !tag || tag.order_id !== order.id) {
    return c.json({ error: "This sticker isn't part of your order." }, 404);
  }
  if (tag.blocked_at) return c.json({ error: "This sticker has been turned off. Please contact support." }, 409);
  if (tag.refunded_at) return c.json({ error: "This order was refunded, so its stickers can't be set up." }, 409);
  if (tag.status !== "unactivated") return c.json({ error: "This sticker is already set up." }, 409);
  if (tag.owner_id) return c.json({ error: "This sticker has been given to someone else." }, 409);

  const raw = (body.details ?? {}) as Record<string, unknown>;
  const asForm = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, typeof v === "boolean" ? (v ? "1" : "") : String(v ?? "")])
  );
  const { details, errors } = readDetails(asForm);
  if (errors.length) return c.json({ error: errors.join(" ") }, 400);
  const activated = await d.activateTag(tag.id, null, details);
  if (activated) await d.rememberPlace({ tagId: tag.id }, geo(c).country, geo(c).timeZone);
  if (!activated) return c.json({ error: "This sticker was set up a moment ago." }, 409);
  return c.json({ ok: true, scanUrl: `${c.env.TAG_ORIGIN}/${tag.id}` });
});

// ------------------------------------------------------------------ sign in / out

app.get("/login", async (c) => {
  const next = safeNext(c.req.query("next"));
  if (await currentUser(c, db(c))) return c.redirect(next);
  return c.html(loginPage(next, devLoginAllowed(c), c.env.SITE_ORIGIN));
});

app.get("/login/google", (c) => startGoogleLogin(c));

app.get("/auth/google/callback", async (c) => {
  try {
    return c.redirect(await finishGoogleLogin(c, db(c)));
  } catch (error) {
    return c.html(
      messagePage(c, "Sign-in didn't work", error instanceof Error ? error.message : "Please try again.", {
        href: "/login",
        label: "Try again",
      }),
      400
    );
  }
});

app.post("/logout", async (c) => {
  await endSession(c, db(c));
  return c.redirect("/login");
});

app.post("/dev/login", async (c) => {
  if (!devLoginAllowed(c)) return c.notFound();
  const form = await c.req.parseBody();
  const email = cleanEmail(form.email) || "dev@example.com";
  const user = await db(c).upsertGoogleUser(`dev-${email}`, email.toLowerCase(), "Local Tester");
  await startSession(c, db(c), user);
  return c.redirect(safeNext(String(form.next ?? "")));
});

// ------------------------------------------------------------------ activation

/**
 * Who may activate a sticker that isn't set up yet:
 * - a sticker handed over with a transfer link: only its new owner
 * - stickers from a website order: the buyer (signed in with an email from the order),
 *   or anyone holding the buyer's share link; for bulk orders (6+), anyone who scans it
 * - printed stock (shops, Amazon, posted orders): whoever scans it first and signs in
 */
const canActivate = async (c: Ctx, tag: Tag, user: User, token: string) => {
  if (tag.status !== "unactivated") return false;
  if (tag.owner_id) return tag.owner_id === user.id; // handed over to this person
  if (!tag.order_id) return true;
  if ((await db(c).getOrder(tag.order_id))?.open_activation) return true; // bulk order: scan to set up
  if (token) {
    const expected = await activationToken(c.env.TAG_LINK_SECRET, tag.id, tag.token_version);
    if (timingSafeEqualStr(expected, token)) return true;
  }
  return db(c).isOrderEmail(tag.order_id, user.email);
};

const readDetails = (f: Record<string, unknown>) => {
  const on = (name: string) => (f[name] === "1" ? 1 : 0);
  const raw = (name: string) => String(f[name] ?? "").trim();
  const d: TagDetails = {
    vehicle_no: cleanText(f.vehicle_no, 40).toUpperCase(),
    display_name: cleanText(f.display_name, 80),
    phone: cleanPhone(f.phone),
    email: cleanEmail(f.email),
    show_call: on("show_call"),
    show_email: on("show_email"),
    whatsapp_enabled: on("whatsapp_enabled"),
    whatsapp_phone: cleanPhone(f.whatsapp_phone),
    emergency_enabled: on("emergency_enabled"),
    emergency_name: cleanText(f.emergency_name, 40),
    emergency_phone: cleanPhone(f.emergency_phone),
  };

  const errors: string[] = [];
  if (d.vehicle_no.length < 2) errors.push("Enter your vehicle number.");
  if (raw("phone") && !d.phone) errors.push("Phone number doesn't look right. Use digits with country code, e.g. +919876543210.");
  if (d.show_call && !d.phone) errors.push("Add a phone number to show the Call button.");
  if (raw("email") && !d.email) errors.push("Email address doesn't look right.");
  if (d.show_email && !d.email) errors.push("Add an email address to show the Email button.");
  if (raw("whatsapp_phone") && !d.whatsapp_phone) errors.push("WhatsApp number doesn't look right.");
  const waNumber = d.whatsapp_phone || d.phone;
  if (d.whatsapp_enabled && !waNumber) errors.push("Add a phone or WhatsApp number to turn on WhatsApp.");
  else if (d.whatsapp_enabled && !waNumber.startsWith("+") && !(raw("whatsapp_phone") && !d.whatsapp_phone))
    errors.push("WhatsApp needs the number with country code, e.g. +919876543210.");
  if (raw("emergency_phone") && !d.emergency_phone) errors.push("Emergency contact number doesn't look right.");
  if (d.emergency_enabled && !d.emergency_phone) errors.push("Add an emergency contact number to turn on the emergency section.");
  if (!d.show_call && !d.show_email && !d.whatsapp_enabled && !d.emergency_enabled)
    errors.push("Turn on at least one way to contact you (Call, WhatsApp, Email or Emergency).");
  return { details: d, errors };
};

const blankDetails = (user: User): TagDetails => ({
  vehicle_no: "",
  display_name: (user.name || "").split(" ")[0] || "",
  phone: "",
  email: "",
  show_call: 1,
  show_email: 0,
  whatsapp_enabled: 0,
  whatsapp_phone: "",
  emergency_enabled: 0,
  emergency_name: "",
  emergency_phone: "",
});

const activationGate = async (c: Ctx, user: User, token: string) => {
  const tag = await db(c).getTag(c.req.param("id") ?? "");
  if (!tag) return { tag: null, page: c.html(messagePage(c, "Sticker not found", "This link doesn't match a sticker."), 404) };
  if (tag.blocked_at) {
    return { tag: null, page: c.html(messagePage(c, "This sticker can't be activated", "It has been turned off. Please contact the seller or RichLifeTools support with a photo of the sticker."), 410) };
  }
  // A sticker handed to a new owner can still be set up, then paid for. Unused ones from a refunded order can't.
  if (tag.refunded_at && tag.status === "unactivated" && !tag.owner_id) {
    return { tag: null, page: c.html(messagePage(c, "This order was refunded", "Its unused stickers can't be set up. You can buy a new one on our website.", { href: `${c.env.SITE_ORIGIN}/products/smart-parking-sticker`, label: "Get a sticker" }), 410) };
  }
  if (tag.owner_id === user.id && tag.status !== "unactivated") return { tag: null, page: c.redirect(`/dashboard/${tag.id}`) };
  if (tag.status !== "unactivated") {
    return {
      tag: null,
      page: c.html(
        messagePage(
          c,
          "Already activated",
          "This sticker has already been set up by someone. If it's yours and you didn't activate it, contact support with your order number or a photo of the sticker.",
          { href: "/dashboard", label: "Go to my stickers" }
        ),
        409
      ),
    };
  }
  if (!(await canActivate(c, tag, user, token))) {
    if (tag.owner_id) {
      return {
        tag: null,
        page: c.html(messagePage(c, "This sticker belongs to someone else", "It was given to another account, and only they can set it up."), 403),
      };
    }
    return {
      tag: null,
      page: c.html(
        messagePage(
          c,
          "Only the buyer can activate this sticker",
          `This sticker was bought on our website. Ask the person who bought it for the activation link, or sign in with the email used for the order. You're signed in as ${user.email}.`,
          { href: "/dashboard", label: "Go to my stickers" }
        ),
        403
      ),
    };
  }
  return { tag, page: null };
};

app.get(`/activate/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  const token = c.req.query("t") ?? "";
  const { tag, page } = await activationGate(c, user, token);
  if (!tag) return page;
  return c.html(activatePage(user, tag.id, blankDetails(user), { siteOrigin: c.env.SITE_ORIGIN, token, terms: await db(c).freeTerms(tag), given: tag, timeZone: geo(c).timeZone }));
});

app.post(`/activate/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  const f = await c.req.parseBody();
  const token = String(f.t ?? "");
  const { tag, page } = await activationGate(c, user, token);
  if (!tag) return page;

  const { details, errors } = readDetails(f);
  const terms = await db(c).freeTerms(tag);
  // Nobody is held to a price or period they weren't shown.
  if (terms && f.terms !== termsKey(terms)) errors.push("The free period or price changed while this page was open. Check it below, then activate.");
  if (errors.length) {
    return c.html(activatePage(user, tag.id, details, { siteOrigin: c.env.SITE_ORIGIN, token, flash: { kind: "err", text: errors.join(" ") }, terms, given: tag, timeZone: geo(c).timeZone }), 400);
  }
  if (!(await db(c).activateTag(tag.id, user.id, details, terms ? { until: freeUntil(Date.now(), terms, geo(c).timeZone), price: terms.price, currency: terms.currency, days: terms.days } : undefined))) {
    return c.html(messagePage(c, "Already activated", "Someone activated this sticker a moment ago."), 409);
  }
  await db(c).rememberPlace({ tagId: tag.id, userId: user.id }, geo(c).country, geo(c).timeZone);
  return c.redirect(terms?.days === 0 ? `/dashboard/${tag.id}/pay` : `/dashboard/${tag.id}?activated=1`);
});

// ------------------------------------------------------------------ dashboard (signed-in owners)

app.get("/dashboard", async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  rememberSignedIn(c);
  const d = db(c);
  await d.adoptOrderStickers(user.id, user.email);
  if (user.country === "") c.executionCtx.waitUntil(d.rememberPlace({ userId: user.id }, geo(c).country, ""));
  const [tags, allPending, allOrders] = await Promise.all([
    d.listOwnerTags(user.id),
    d.pendingTagsForEmail(user.email),
    d.ordersForEmail(user.email),
  ]);
  const pendingTags = allPending.filter((t) => !t.refunded_at);
  const orders = allOrders.filter((o) => !o.refunded);
  const bulkOrders = orders.filter((o) => o.delivery === "digital" && o.quantity >= 6);
  const printedOrders = orders.filter((o) => o.delivery === "physical");
  const bulkIds = new Set(bulkOrders.map((o) => o.id));
  // Small orders list each sticker; bulk orders get a summary with all links in one place.
  const pending = await Promise.all(
    pendingTags.filter((t) => !bulkIds.has(t.order_id!)).map(async (tag) => ({ tag, activateUrl: await activateUrl(c, tag) }))
  );
  const bulk = await Promise.all(
    bulkOrders.map(async (order) => ({
      order,
      tagIds: (await d.orderTags(order.id)).map((t) => t.id),
      links: await Promise.all(
        pendingTags.filter((t) => t.order_id === order.id).map(async (t) => activateUrl(c, t))
      ),
    }))
  );
  return c.html(dashboardPage(
      user,
      tags,
      pending,
      bulk,
      printedOrders,
      c.env.SITE_ORIGIN,
      "offers" in c.req.query() ? "Your choice about offers is saved." : "cancelled" in c.req.query() ? "Links cancelled. Links you already sent no longer work. Share again to send a new one." : undefined,
      !!(await adminAccess(c.env, user.email)),
      await offersFor(c, user),
      !!(await activePartner(c.env, user.email).catch(() => null))
    ));
});

/** What to show about offers, or undefined if answers can't be saved yet. */
const offersFor = async (c: Ctx, user: User) => {
  const state = await db(c).consentState(user.id);
  return state ? { state, email: user.email, phone: await db(c).ownPhone(user.id) } : undefined;
};

app.post("/dashboard/offers", async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  const f = await c.req.parseBody();
  const offers = await offersFor(c, user);
  if (!offers) return c.redirect("/dashboard");
  const yes = f.answer !== "no";
  // Record only what was on the form: the number must be the one they were shown.
  const shown = CHANNELS.filter((ch) => ch === "email" || (offers.phone && f.phone === offers.phone));
  const answers = shown
    .map((channel) => {
      const address = channel === "email" ? user.email : offers.phone;
      return { channel, granted: yes && f[channel] === "1", address, wording: consentWording(channel, address) };
    })
    .filter((a) => {
      const last = offers.state[a.channel];
      return !last || !!last.granted !== a.granted || (a.granted && last.address !== a.address);
    });
  const next = /^\/dashboard(\/[a-z0-9]{8})?$/.test(String(f.next)) ? String(f.next) : "/dashboard";
  await db(c).addConsents(user.id, answers, next === "/dashboard" ? "account" : "activation", geo(c).country);
  return c.redirect(`${next}?offers=saved`);
});

// Link at the bottom of every offer. No sign-in: the signed token shows who it's for.
// The page has a button because mail scanners open links by themselves; mail apps can post to it directly.
const unsubscriber = async (c: Ctx) => {
  const u = c.req.query("u") ?? "";
  const t = c.req.query("t") ?? "";
  const ok = !!u && timingSafeEqualStr(await unsubscribeToken(c.env.TAG_LINK_SECRET, u), t) && (await db(c).userExists(u));
  return ok ? { u, t } : null;
};
const badUnsubscribe = (c: Ctx) =>
  c.html(messagePage(c, "This link doesn't work", "It may be cut off. Sign in to turn offers off in your account, or reply to the email.", { href: "/dashboard", label: "My account" }), 400);
app.get("/unsubscribe", async (c) => {
  const who = await unsubscriber(c);
  return who ? c.html(unsubscribePage(who, c.env.SITE_ORIGIN, false)) : badUnsubscribe(c);
});
app.post("/unsubscribe", async (c) => {
  const who = await unsubscriber(c);
  if (!who) return badUnsubscribe(c);
  const state = (await db(c).consentState(who.u)) ?? {};
  const answers = CHANNELS.filter((ch) => state[ch]?.granted).map((channel) => ({ channel, granted: false, address: state[channel]!.address, wording: "Stop all offers" }));
  await db(c).addConsents(who.u, answers, "unsubscribe", geo(c).country);
  return c.html(unsubscribePage(who, c.env.SITE_ORIGIN, true));
});

app.post("/dashboard/orders/:orderId/access", async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  const orderId = c.req.param("orderId");
  if (!(await db(c).isOrderEmail(orderId, user.email))) return c.html(messagePage(c, "Not found", "This order isn't yours."), 404);
  const f = await c.req.parseBody();
  await db(c).setOpenActivation(orderId, f.open === "1");
  return c.redirect("/dashboard");
});

app.post("/dashboard/orders/:orderId/cancel-links", async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  const orderId = c.req.param("orderId");
  if (!(await db(c).isOrderEmail(orderId, user.email))) return c.html(messagePage(c, "Not found", "This order isn't yours."), 404);
  await db(c).cancelOrderLinks(orderId);
  return c.redirect("/dashboard?cancelled=1");
});

app.post(`/dashboard/pending/:id{${TAG_ID_PATTERN}}/cancel-links`, async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  if (!(await db(c).cancelPendingLinks(c.req.param("id"), user.email))) {
    return c.html(messagePage(c, "Not found", "This sticker isn't waiting to be set up in your orders.", { href: "/dashboard", label: "My stickers" }), 404);
  }
  return c.redirect("/dashboard?cancelled=1");
});

const ownedTag = async (c: Ctx) => {
  const user = await currentUser(c, db(c));
  if (!user) return { user: null, tag: null };
  const tag = await db(c).getTag(c.req.param("id") ?? "");
  return { user, tag: tag && tag.owner_id === user.id ? tag : null };
};

const renderEdit = async (c: Ctx, flash?: { kind: "ok" | "err"; text: string }, status: 200 | 400 = 200, values?: TagDetails) => {
  const { user, tag } = await ownedTag(c);
  if (!user) return loginRedirect(c);
  if (!tag) return c.html(messagePage(c, "Not found", "This sticker isn't in your account.", { href: "/dashboard", label: "My stickers" }), 404);
  if (tag.status === "unactivated") return c.redirect(`/activate/${tag.id}`);
  if (tag.blocked_at && !flash) flash = { kind: "err", text: "RichLifeTools has turned off this sticker, so scanning it shows no contact details. Please contact support." };
  const transferUrl =
    "transfer" in c.req.query()
      ? `${c.env.ACCOUNT_ORIGIN}/transfer/${tag.id}?t=${await transferToken(c.env.TAG_LINK_SECRET, tag.id, tag.token_version)}`
      : undefined;
  const offers = "activated" in c.req.query() || "paid" in c.req.query() ? await offersFor(c, user) : undefined;
  const summary = await db(c).scanSummary(tag.id, Date.now() - 30 * 86_400_000);
  const settings = await createAlertsDb(c.env.DB).settings(tag.id, user.id);
  const alerts = tag.status === "active" && (anyOn(settings) || (await alertsOffered(c.env, tag))) ? { settings } : undefined;
  return c.html(
    editPage(user, { ...tag, ...(values ?? {}) }, { publicUrl: `${c.env.TAG_ORIGIN}/${tag.id}`, siteOrigin: c.env.SITE_ORIGIN, summary, alerts, flash, transferUrl, offers: offers && !offers.state.email && !offers.state.whatsapp ? offers : undefined }),
    status
  );
};

app.get(`/dashboard/:id{${TAG_ID_PATTERN}}`, (c) => {
  const q = c.req.query();
  const flash =
    "activated" in q
      ? { kind: "ok" as const, text: "Your sticker is active. Scan it to see what others will see." }
      : "saved" in q
        ? { kind: "ok" as const, text: "Saved. Your scan page is updated." }
        : "offers" in q
          ? { kind: "ok" as const, text: "Your choice about offers is saved. You can change it in your account." }
        : "paid" in q
          ? { kind: "ok" as const, text: "Payment received. Your sticker has no end date now." }
        : "cancelled" in q
          ? { kind: "ok" as const, text: "Links cancelled. Any share or transfer link you sent for this sticker no longer works." }
          : undefined;
  return renderEdit(c, flash);
});

app.post(`/dashboard/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const { user, tag } = await ownedTag(c);
  if (!user || !tag) return renderEdit(c);
  const { details, errors } = readDetails(await c.req.parseBody());
  if (errors.length) return renderEdit(c, { kind: "err", text: errors.join(" ") }, 400, details);
  await db(c).updateTagDetails(tag.id, user.id, details);
  return c.redirect(`/dashboard/${tag.id}?saved=1`);
});

app.post(`/dashboard/:id{${TAG_ID_PATTERN}}/status`, async (c) => {
  const { user, tag } = await ownedTag(c);
  if (!user || !tag) return renderEdit(c);
  const f = await c.req.parseBody();
  await db(c).setTagStatus(tag.id, user.id, f.status === "disabled" ? "disabled" : "active");
  return c.redirect(`/dashboard/${tag.id}?saved=1`);
});

app.post(`/dashboard/:id{${TAG_ID_PATTERN}}/cancel-links`, async (c) => {
  const { user, tag } = await ownedTag(c);
  if (!user || !tag) return renderEdit(c);
  await db(c).cancelLinks(tag.id, user.id);
  return c.redirect(`/dashboard/${tag.id}?cancelled=1`);
});

// ------------------------------------------------------------------ pay once to keep a free sticker

app.get(`/dashboard/:id{${TAG_ID_PATTERN}}/pay`, async (c) => {
  const { user, tag } = await ownedTag(c);
  if (!user || !tag) return renderEdit(c);
  if (tag.blocked_at || tag.status === "unactivated" || !canPay(tag)) return c.redirect(`/dashboard/${tag.id}`);
  return c.html(payPage(user, tag, { siteOrigin: c.env.SITE_ORIGIN, keyId: c.env.RAZORPAY_KEY_ID }));
});

app.post(`/dashboard/:id{${TAG_ID_PATTERN}}/pay/order`, async (c) => {
  const { user, tag } = await ownedTag(c);
  if (!user) return c.json({ error: "Please sign in again." }, 401);
  if (!tag) return c.json({ error: "This sticker isn't in your account." }, 404);
  if (tag.paid_at) return c.json({ paid: true });
  if (tag.blocked_at || !canPay(tag) || !tag.keep_price) return c.json({ error: "There's nothing to pay for this sticker." }, 409);
  try {
    const d = db(c);
    let saved = await d.tagPayment(tag.id);
    let gone = false;
    if (saved) {
      try {
        // Also fixes a payment whose confirmation never reached us.
        if (await settleKeepPayment(c, saved)) return c.json({ paid: true });
      } catch (error) {
        if (!(error instanceof NotFoundAtRazorpay)) throw error;
        gone = true;
      }
    }
    if (!saved || gone) {
      saved = await d.saveTagOrder(tag.id, await createKeepOrder(tag.id, tag.keep_price, tag.keep_currency ?? "INR", razorpayCreds(c)), tag.keep_price, tag.keep_currency ?? "INR", saved?.order_id);
    }
    return c.json({ orderId: saved.order_id, amount: saved.amount, currency: saved.currency ?? "INR" });
  } catch (error) {
    console.error("Couldn't start payment", tag.id, error);
    return c.json({ error: "Couldn't start the payment. Please try again in a moment." }, 502);
  }
});

app.post(`/dashboard/:id{${TAG_ID_PATTERN}}/pay/confirm`, async (c) => {
  const { user, tag } = await ownedTag(c);
  if (!user || !tag) return renderEdit(c);
  const f = await c.req.parseBody();
  const saved = await db(c).tagPayment(tag.id);
  const proof = { orderId: String(f.razorpay_order_id ?? ""), paymentId: String(f.razorpay_payment_id ?? ""), signature: String(f.razorpay_signature ?? "") };
  if (!saved || saved.order_id !== proof.orderId || !(await checkPaymentSignature(proof, c.env.RAZORPAY_KEY_SECRET))) {
    return c.html(messagePage(c, "Payment details don't match", "We couldn't match this payment to your sticker. If money left your account, contact support with your payment ID.", { href: `/dashboard/${tag.id}`, label: "Back to sticker" }), 400);
  }
  const paid = await settleKeepPayment(c, saved).catch((error) => (console.error("Confirm failed", saved.order_id, error), false));
  if (paid) return c.redirect(`/dashboard/${tag.id}?paid=1`);
  // Razorpay sometimes needs a minute. The webhook records the payment when it's ready.
  return c.html(messagePage(c, "Your payment is being confirmed", "This usually takes under a minute, and you don't need to pay again. Your sticker updates by itself.", { href: `/dashboard/${tag.id}`, label: "Back to sticker" }), 202);
});

// ------------------------------------------------------------------ transfer to someone else

const transferGate = async (c: Ctx, user: User, token: string) => {
  const tag = await db(c).getTag(c.req.param("id") ?? "");
  const expired = c.html(
    messagePage(c, "This link has expired", "The owner may have cancelled it, or it was already used. Ask them for a new link."),
    410
  );
  if (!tag || !tag.owner_id || !token) return { tag: null, page: expired };
  const expected = await transferToken(c.env.TAG_LINK_SECRET, tag.id, tag.token_version);
  if (!timingSafeEqualStr(expected, token)) return { tag: null, page: expired };
  if (tag.owner_id === user.id) {
    return {
      tag: null,
      page: c.html(messagePage(c, "This is already your sticker", "Send this link to the person who should get the sticker.", { href: `/dashboard/${tag.id}`, label: "Back to sticker" })),
    };
  }
  return { tag, page: null };
};

app.get(`/transfer/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  const token = c.req.query("t") ?? "";
  const { tag, page } = await transferGate(c, user, token);
  if (!tag) return page;
  return c.html(acceptTransferPage(user, tag.id, token, c.env.SITE_ORIGIN, tag));
});

app.post(`/transfer/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  const token = String((await c.req.parseBody()).t ?? "");
  const { tag, page } = await transferGate(c, user, token);
  if (!tag) return page;
  if (!(await db(c).transferTag(tag.id, tag.owner_id!, user.id, tag.token_version))) {
    return c.html(messagePage(c, "This link has expired", "Ask the owner for a new link."), 410);
  }
  return c.redirect(`/activate/${tag.id}`);
});

app.get(`/dashboard/:id{${TAG_ID_PATTERN}}/qr.svg`, async (c) => {
  const { user, tag } = await ownedTag(c);
  if (!user || !tag) return c.notFound();
  const svg = await QRCode.toString(`${c.env.TAG_ORIGIN}/${tag.id}`, { type: "svg", errorCorrectionLevel: "M", margin: 2 });
  return c.body(svg, 200, {
    "Content-Type": "image/svg+xml",
    "Content-Disposition": `attachment; filename="smart-parking-qr-${tag.id}.svg"`,
  });
});

app.notFound((c) => c.html(messagePage(c, "Page not found", "This page doesn't exist."), 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.html(messagePage(c, "Something went wrong", "Please try again in a moment."), 500);
});

export default {
  fetch: app.fetch,
  /** Hourly, see "triggers" in wrangler.jsonc. */
  async scheduled(_event: unknown, env: Env["Bindings"]) {
    // Refunds first, so nobody is reminded about a payment they've had back. One failing doesn't stop the other.
    const refunds = await checkRefunds(env).catch((error) => void console.error("Refund check failed", error));
    if (refunds?.found) console.log("Refunds", refunds);
    await createAlertsDb(env.DB).cleanUp().catch((error) => console.error("Old alerts not deleted", error));
    const result = await sendReminders(env);
    if (result.sent || result.failed) console.log("Reminders", result);
    const renewals = await sendRenewals(env);
    if (renewals.sent || renewals.failed) console.log("WhatsApp renewals", renewals);
  },
};
