import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Context } from "hono";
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
import { createDb, SCAN_ACTIONS, type Db, type ScanAction, type TagContactUpdate } from "./db";
import type { Env } from "./env";
import { sendOrderEmail } from "./email";
import { verifyParkingPayment } from "./razorpay";
import { cleanEmail, cleanPhone, cleanText, randomToken, sha256Hex, TAG_ID_PATTERN, TAG_ID_REGEX } from "./util";
import { dashboardPage, editPage, loginPage, messagePage, scanPage } from "./views";

type Ctx = Context<Env>;

const app = new Hono<Env>();
const db = (c: Ctx): Db => createDb(c.env.DB);
const origin = (c: Ctx) => new URL(c.req.url).origin;

app.use("*", secureHeaders({ referrerPolicy: "no-referrer" }));
// Form posts must come from this site. The JSON API below has its own CORS rules.
app.use("/dashboard/*", csrf());
app.use("/logout", csrf());
app.use("/dev/*", csrf());

app.get("/", (c) => c.redirect(`${c.env.SITE_ORIGIN}/products/smart-parking-sticker`));

// ------------------------------------------------------------------ public scan page

app.get(`/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const tag = await db(c).getTag(c.req.param("id"));
  if (!tag) {
    return c.html(messagePage("Sticker not found", "This QR code isn't linked to a Smart Parking Sticker."), 404);
  }
  if (tag.status !== "active") {
    return c.html(
      messagePage("This sticker is turned off", "The owner has turned off this sticker, so no contact details are shown."),
      410
    );
  }
  c.executionCtx.waitUntil(db(c).logScan(tag.id, "view").catch(() => {}));
  c.header("Cache-Control", "no-store");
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

// ------------------------------------------------------------------ order → tag (called by richlifetools.com)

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
    const order = await verifyParkingPayment(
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

    const claimToken = randomToken();
    const claimHash = await sha256Hex(claimToken);
    const d = db(c);
    const { tag } = await d.createTagForOrder({
      orderId: order.orderId,
      delivery: order.delivery,
      theme: order.theme,
      claimHash,
      display_name: order.name,
      phone: order.phone,
      email: order.email,
      vehicle_no: order.vehicle,
    });

    await d.addTagEmails(tag.id, order.emails);

    // Calling again for the same order (e.g. page refresh) issues a fresh claim link until it's claimed.
    let claimUrl: string | null = null;
    if (!tag.owner_id) {
      if (tag.claim_hash !== claimHash) await d.setClaimHash(tag.id, claimHash);
      claimUrl = `${origin(c)}/claim/${tag.id}?t=${encodeURIComponent(claimToken)}`;
    }

    // One-time order email with its own long-lived claim link (sent in the background).
    if (order.contactEmail && !tag.order_email_sent_at) {
      const emailToken = tag.owner_id ? null : randomToken();
      if (await d.reserveOrderEmail(tag.id, emailToken ? await sha256Hex(emailToken) : null)) {
        const dashboardUrl = `${origin(c)}/dashboard/${tag.id}`;
        c.executionCtx.waitUntil(
          sendOrderEmail(c.env, {
            to: order.contactEmail,
            vehicle: tag.vehicle_no,
            orderId: order.orderId,
            delivery: tag.delivery ?? "digital",
            scanUrl: `${origin(c)}/${tag.id}`,
            claimUrl: emailToken ? `${origin(c)}/claim/${tag.id}?t=${encodeURIComponent(emailToken)}` : null,
            dashboardUrl,
            downloadUrl: `${c.env.SITE_ORIGIN}/parking/sticker?tag=${tag.id}&theme=${tag.theme || "dark"}`,
          })
            .then((sent) => (sent ? undefined : d.releaseOrderEmail(tag.id)))
            .catch(() => d.releaseOrderEmail(tag.id))
        );
      }
    }

    return c.json({
      tagId: tag.id,
      scanUrl: `${origin(c)}/${tag.id}`,
      claimUrl,
      manageUrl: `${origin(c)}/dashboard/${tag.id}`,
      delivery: tag.delivery,
      theme: tag.theme,
      vehicle: tag.vehicle_no,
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
  const user = await db(c).upsertGoogleUser("dev-user", "dev@example.com", "Local Tester");
  await startSession(c, db(c), user);
  await db(c).linkTagsByEmail(user.id, user.email);
  return c.redirect(safeNext(String(form.next ?? "")));
});

// ------------------------------------------------------------------ claim a purchased sticker

app.get(`/claim/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const id = c.req.param("id");
  const token = c.req.query("t") ?? "";
  const d = db(c);
  const user = await currentUser(c, d);
  if (!user) return c.redirect(`/login?next=${encodeURIComponent(`/claim/${id}?t=${encodeURIComponent(token)}`)}`);

  const tag = await d.getTag(id);
  if (!tag) return c.html(messagePage("Sticker not found", "This link doesn't match a sticker."), 404);
  if (tag.owner_id === user.id) return c.redirect(`/dashboard/${id}`);
  if (tag.owner_id) {
    return c.html(
      messagePage(
        "Already in another account",
        "This sticker is already managed by a different Google account. Sign in with that account, or contact support with your order number.",
        { href: "/dashboard", label: "Go to my stickers" }
      ),
      409
    );
  }
  if (!token || !(await d.claimTag(id, await sha256Hex(token), user.id))) {
    return c.html(
      messagePage(
        "This link has expired",
        "Open the latest 'Manage your sticker' link from your order page, or contact support with your order number.",
        { href: "/dashboard", label: "Go to my stickers" }
      ),
      400
    );
  }
  return c.redirect(`/dashboard/${id}?added=1`);
});

// ------------------------------------------------------------------ dashboard (signed-in owners)

const requireUser = async (c: Ctx) => {
  const user = await currentUser(c, db(c));
  return user;
};

app.get("/dashboard", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.redirect("/login?next=/dashboard");
  // Picks up stickers bought with this email after the user signed in.
  const linked = await db(c).linkTagsByEmail(user.id, user.email);
  const tags = await db(c).listOwnerTags(user.id);
  const flash = linked ? `${linked} new sticker${linked > 1 ? "s" : ""} added to your account from your orders.` : undefined;
  return c.html(dashboardPage(user, tags, c.env.SITE_ORIGIN, flash));
});

const ownedTag = async (c: Ctx) => {
  const user = await requireUser(c);
  if (!user) return { user: null, tag: null };
  const tag = await db(c).getTag(c.req.param("id") ?? "");
  return { user, tag: tag && tag.owner_id === user.id ? tag : null };
};

const renderEdit = async (c: Ctx, flash?: { kind: "ok" | "err"; text: string }, status: 200 | 400 = 200) => {
  const { user, tag } = await ownedTag(c);
  if (!user) return c.redirect(`/login?next=${encodeURIComponent(new URL(c.req.url).pathname)}`);
  if (!tag) return c.html(messagePage("Not found", "This sticker isn't in your account.", { href: "/dashboard", label: "My stickers" }), 404);
  const summary = await db(c).scanSummary(tag.id, Date.now() - 30 * 86_400_000);
  return c.html(
    editPage(user, tag, { publicUrl: `${origin(c)}/${tag.id}`, siteOrigin: c.env.SITE_ORIGIN, summary, flash }),
    status
  );
};

app.get(`/dashboard/:id{${TAG_ID_PATTERN}}`, (c) => {
  const q = c.req.query();
  const flash =
    "added" in q
      ? { kind: "ok" as const, text: "Sticker added to your account. Check your details below and turn on WhatsApp or an emergency contact if you'd like." }
      : "saved" in q
        ? { kind: "ok" as const, text: "Saved. Your scan page is updated." }
        : undefined;
  return renderEdit(c, flash);
});

app.post(`/dashboard/:id{${TAG_ID_PATTERN}}`, async (c) => {
  const { user, tag } = await ownedTag(c);
  if (!user || !tag) return renderEdit(c);

  const f = await c.req.parseBody();
  const on = (name: string) => (f[name] === "1" ? 1 : 0);
  const rawPhone = (name: string) => String(f[name] ?? "").trim();

  const update: TagContactUpdate = {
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
  if (update.vehicle_no.length < 2) errors.push("Enter your vehicle number.");
  if (rawPhone("phone") && !update.phone) errors.push("Phone number doesn't look right. Use digits with country code, e.g. +919876543210.");
  if (update.show_call && !update.phone) errors.push("Add a phone number to show the Call button.");
  if (String(f.email ?? "").trim() && !update.email) errors.push("Email address doesn't look right.");
  if (rawPhone("whatsapp_phone") && !update.whatsapp_phone) errors.push("WhatsApp number doesn't look right.");
  if (update.whatsapp_enabled && !(update.whatsapp_phone || update.phone)) errors.push("Add a phone or WhatsApp number to turn on WhatsApp.");
  const waNumber = update.whatsapp_phone || update.phone;
  if (update.whatsapp_enabled && waNumber && !waNumber.startsWith("+") && !(rawPhone("whatsapp_phone") && !update.whatsapp_phone))
    errors.push("WhatsApp needs the number with country code, e.g. +919876543210.");
  if (rawPhone("emergency_phone") && !update.emergency_phone) errors.push("Emergency contact number doesn't look right.");
  if (update.emergency_enabled && !update.emergency_phone) errors.push("Add an emergency contact number to turn on the emergency section.");

  if (errors.length) return renderEdit(c, { kind: "err", text: errors.join(" ") }, 400);

  await db(c).updateTagContact(tag.id, user.id, update);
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
