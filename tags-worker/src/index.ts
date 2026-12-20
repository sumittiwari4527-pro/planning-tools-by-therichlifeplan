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
  finishGoogleLogin,
  safeNext,
  startGoogleLogin,
  startSession,
} from "./auth";
import { createDb, SCAN_ACTIONS, type Db, type ScanAction, type Tag, type TagDetails, type User } from "./db";
import type { Env } from "./env";
import { verifyTagOrderPayment } from "./razorpay";
import {
  activationToken,
  cleanEmail,
  cleanPhone,
  cleanText,
  TAG_ID_PATTERN,
  TAG_ID_REGEX,
  timingSafeEqualStr,
} from "./util";
import {
  activatePage,
  dashboardPage,
  editPage,
  loginPage,
  messagePage,
  notActivatedPage,
  scanPage,
} from "./views";

type Ctx = Context<Env>;

const app = new Hono<Env>();
const db = (c: Ctx): Db => createDb(c.env.DB);
const origin = (c: Ctx) => new URL(c.req.url).origin;
const loginRedirect = (c: Ctx) => {
  const url = new URL(c.req.url);
  return c.redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
};

app.use("*", secureHeaders({ referrerPolicy: "no-referrer" }));
// Form posts must come from this site. The JSON API below has its own CORS rules.
app.use("/dashboard/*", csrf());
app.use("/activate/*", csrf());
app.use("/logout", csrf());
app.use("/dev/*", csrf());

app.get("/", (c) => c.redirect(`${c.env.SITE_ORIGIN}/products/smart-parking-sticker`));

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
app.get("/demo", (c) => {
  const page = scanPage(DEMO, c.env.SITE_ORIGIN, { demo: true });
  return c.html(String(page).replace(/href="(tel:|https:\/\/wa\.me)[^"]*"/g, 'href="#" onclick="return false"'));
});

app.get(`/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const tag = await db(c).getTag(c.req.param("id"));
  c.header("Cache-Control", "no-store");
  if (!tag) {
    return c.html(messagePage("Sticker not found", "This QR code isn't linked to a Smart Parking Sticker."), 404);
  }
  if (tag.status === "unactivated") return c.html(notActivatedPage(tag.id));
  if (tag.status !== "active") {
    return c.html(
      messagePage("This sticker is turned off", "The owner has turned off this sticker, so no contact details are shown."),
      410
    );
  }
  c.executionCtx.waitUntil(db(c).logScan(tag.id, "view").catch(() => {}));
  return c.html(scanPage(tag, c.env.SITE_ORIGIN));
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
    if (!tag || tag.status !== "active") return c.body(null, 404);
    await db(c).logScan(tag.id, action);
    return c.body(null, 204);
  } catch {
    return c.body(null, 400);
  }
});

// ------------------------------------------------------------------ paid order → stickers (called by richlifetools.com)

const activateUrl = async (c: Ctx, tag: Tag) =>
  `${origin(c)}/activate/${tag.id}?t=${await activationToken(c.env.TAG_LINK_SECRET, tag.id, tag.token_version)}`;

app.use("/api/orders/*", (c, next) =>
  cors({ origin: c.env.SITE_ORIGIN, allowMethods: ["POST"], allowHeaders: ["Content-Type"], maxAge: 86400 })(c, next)
);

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
      {
        keyId: c.env.RAZORPAY_KEY_ID,
        keySecret: c.env.RAZORPAY_KEY_SECRET,
        // Local testing only: point at a fake Razorpay. Ignored unless the request is to localhost.
        apiBase: devLoginAllowed(c) ? c.env.RAZORPAY_API_BASE : undefined,
      }
    );

    const { order, tags } = await db(c).createOrder(
      {
        id: verified.orderId,
        payment_id: verified.paymentId,
        delivery: verified.delivery,
        theme: verified.theme,
        quantity: verified.quantity,
        amount: verified.amount,
        buyer_phone: verified.buyerPhone,
      },
      verified.emails,
      // Digital orders get their stickers now. Printed orders are posted from stock.
      verified.delivery === "digital" ? verified.quantity : 0
    );

    return c.json({
      orderId: order.id,
      delivery: order.delivery,
      quantity: order.quantity,
      theme: order.theme,
      dashboardUrl: `${origin(c)}/dashboard`,
      stickers: await Promise.all(
        tags.map(async (t) => ({
          id: t.id,
          status: t.status,
          scanUrl: `${origin(c)}/${t.id}`,
          // Only handed out while the sticker is still waiting to be activated.
          activateUrl: t.status === "unactivated" ? await activateUrl(c, t) : null,
        }))
      ),
    });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "Unable to register this order." }, 402);
  }
});

// ------------------------------------------------------------------ sign in / out

app.get("/login", async (c) => {
  const next = safeNext(c.req.query("next"));
  if (await currentUser(c, db(c))) return c.redirect(next);
  return c.html(loginPage(next, devLoginAllowed(c)));
});

app.get("/login/google", (c) => startGoogleLogin(c));

app.get("/auth/google/callback", async (c) => {
  try {
    return c.redirect(await finishGoogleLogin(c, db(c)));
  } catch (error) {
    return c.html(
      messagePage("Sign-in didn't work", error instanceof Error ? error.message : "Please try again.", {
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
 * - stickers from a website order: the buyer (signed in with an email from the order),
 *   or anyone holding the buyer's share link
 * - printed stock (shops, Amazon, posted orders): whoever scans it first and signs in
 */
const canActivate = async (c: Ctx, tag: Tag, user: User, token: string) => {
  if (tag.status !== "unactivated") return false;
  if (!tag.order_id) return true;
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
  if (!tag) return { tag: null, page: c.html(messagePage("Sticker not found", "This link doesn't match a sticker."), 404) };
  if (tag.owner_id === user.id) return { tag: null, page: c.redirect(`/dashboard/${tag.id}`) };
  if (tag.status !== "unactivated") {
    return {
      tag: null,
      page: c.html(
        messagePage(
          "Already activated",
          "This sticker has already been set up by someone. If it's yours and you didn't activate it, contact support with your order number or a photo of the sticker.",
          { href: "/dashboard", label: "Go to my stickers" }
        ),
        409
      ),
    };
  }
  if (!(await canActivate(c, tag, user, token))) {
    return {
      tag: null,
      page: c.html(
        messagePage(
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
  return c.html(activatePage(user, tag.id, blankDetails(user), { token }));
});

app.post(`/activate/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  const f = await c.req.parseBody();
  const token = String(f.t ?? "");
  const { tag, page } = await activationGate(c, user, token);
  if (!tag) return page;

  const { details, errors } = readDetails(f);
  if (errors.length) {
    return c.html(activatePage(user, tag.id, details, { token, flash: { kind: "err", text: errors.join(" ") } }), 400);
  }
  if (!(await db(c).activateTag(tag.id, user.id, details))) {
    return c.html(messagePage("Already activated", "Someone activated this sticker a moment ago."), 409);
  }
  return c.redirect(`/dashboard/${tag.id}?activated=1`);
});

// ------------------------------------------------------------------ dashboard (signed-in owners)

app.get("/dashboard", async (c) => {
  const user = await currentUser(c, db(c));
  if (!user) return loginRedirect(c);
  const d = db(c);
  const [tags, pendingTags] = await Promise.all([d.listOwnerTags(user.id), d.pendingTagsForEmail(user.email)]);
  const pending = await Promise.all(pendingTags.map(async (tag) => ({ tag, activateUrl: await activateUrl(c, tag) })));
  return c.html(dashboardPage(user, tags, pending, c.env.SITE_ORIGIN));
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
  if (!tag) return c.html(messagePage("Not found", "This sticker isn't in your account.", { href: "/dashboard", label: "My stickers" }), 404);
  const summary = await db(c).scanSummary(tag.id, Date.now() - 30 * 86_400_000);
  return c.html(
    editPage(user, { ...tag, ...(values ?? {}) }, { publicUrl: `${origin(c)}/${tag.id}`, siteOrigin: c.env.SITE_ORIGIN, summary, flash }),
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

app.get(`/dashboard/:id{${TAG_ID_PATTERN}}/qr.svg`, async (c) => {
  const { user, tag } = await ownedTag(c);
  if (!user || !tag) return c.notFound();
  const svg = await QRCode.toString(`${origin(c)}/${tag.id}`, { type: "svg", errorCorrectionLevel: "M", margin: 2 });
  return c.body(svg, 200, {
    "Content-Type": "image/svg+xml",
    "Content-Disposition": `attachment; filename="smart-parking-qr-${tag.id}.svg"`,
  });
});

app.notFound((c) => c.html(messagePage("Page not found", "This page doesn't exist."), 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.html(messagePage("Something went wrong", "Please try again in a moment."), 500);
});

export default app;
