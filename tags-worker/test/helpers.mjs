// Starts the real worker on a throwaway database, with a pretend Razorpay. No accounts or secrets needed.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("..", import.meta.url));
const PORT = 8799;
const PAY_PORT = 8798;
export const BASE = `http://localhost:${PORT}`;
const KEY_SECRET = "test-key-secret";
const WEBHOOK_SECRET = "test-webhook-secret";
const hmac = (key, text) => crypto.createHmac("sha256", key).update(text).digest("hex");

const wrangler = (args) => execFileSync("npx", ["wrangler", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });

const b64 = (b) => Buffer.from(b).toString("base64url");
const vapid = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = vapid.privateKey.export({ format: "jwk" });
const VAPID_PUBLIC = b64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]));
const WA_SECRET = "test-wa-secret";

/** A phone that allowed notifications. open() decrypts a message the way a browser does (RFC 8291). */
export const makePhone = (name) => {
  const ecdh = crypto.createECDH("prime256v1");
  const pub = ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return {
    subscription: { endpoint: `http://127.0.0.1:${PAY_PORT}/push/${name}`, keys: { p256dh: b64(pub), auth: b64(auth) } },
    open({ body, headers }) {
      const [, token, key] = headers.authorization.match(/^vapid t=(.+), k=(.+)$/);
      const [h, p, sig] = token.split(".");
      if (key !== VAPID_PUBLIC || !crypto.verify("sha256", Buffer.from(`${h}.${p}`), { key: vapid.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"))) throw new Error("Bad VAPID signature");
      const salt = body.subarray(0, 16);
      const server = body.subarray(21, 21 + body[20]);
      const hkdf = (s, k, info, n) => Buffer.from(crypto.hkdfSync("sha256", k, s, info, n));
      const secret = hkdf(auth, ecdh.computeSecret(server), Buffer.concat([Buffer.from("WebPush: info\0"), pub, server]), 32);
      const d = crypto.createDecipheriv("aes-128-gcm", hkdf(salt, secret, "Content-Encoding: aes128gcm\0", 16), hkdf(salt, secret, "Content-Encoding: nonce\0", 12));
      const sealed = body.subarray(21 + body[20]);
      d.setAuthTag(sealed.subarray(-16));
      const text = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
      return JSON.parse(text.subarray(0, text.lastIndexOf(2)).toString());
    },
  };
};

/** A fresh database with every migration applied. */
export const makeDb = () => {
  const dir = mkdtempSync(join(tmpdir(), "tags-test-"));
  wrangler(["d1", "migrations", "apply", "richlifetools-tags", "--local", "--env", "local", "--persist-to", dir]);
  return {
    dir,
    sql(text) {
      const file = join(dir, "query.sql");
      writeFileSync(file, text);
      wrangler(["d1", "execute", "richlifetools-tags", "--local", "--env", "local", "--persist-to", dir, "--file", file]);
    },
    query: (text) => JSON.parse(wrangler(["d1", "execute", "richlifetools-tags", "--local", "--env", "local", "--persist-to", dir, "--json", "--command", text]))[0].results,
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
};

export const startApp = async (extra = {}) => {
  const pushes = [];
  const whatsapps = [];
  const db = makeDb();
  const orders = {};
  const emails = [];
  const refunds = [];
  const mail = { down: false };
  const payments = {};
  let n = 0;
  const razorpay = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (d) => chunks.push(d));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const [, kind, id, sub] = req.url.split("?")[0].split("/");
      const send = (code, value) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(value));
      if (kind === "push") {
        if (id.startsWith("gone")) return send(410, {});
        pushes.push({ to: id, headers: req.headers, body });
        return send(201, {});
      }
      if (kind === "v27.0") {
        const m = JSON.parse(body);
        if (mail.whatsappDown) return send(400, { error: { code: 131000 } });
        whatsapps.push({ id: `wamid.${++n}`, ...m });
        return send(200, { messages: [{ id: whatsapps.at(-1).id }] });
      }
      if (kind === "emails") {
        if (mail.down) return send(500, { message: "down" });
        // Like Resend: the same key within a day doesn't send again.
        const key = req.headers["idempotency-key"];
        if (!emails.some((e) => e.key === key)) emails.push({ key, ...JSON.parse(body) });
        return send(200, { id: "email" });
      }
      if (kind === "orders" && req.method === "POST") {
        const order = { id: `order_T${++n}`, ...JSON.parse(body) };
        orders[order.id] = order;
        return send(200, order);
      }
      if (kind === "refunds") return send(200, { items: refunds });
      if (kind === "orders" && sub === "payments") return send(200, { items: Object.values(payments).filter((p) => p.order_id === id) });
      const found = (kind === "orders" ? orders : payments)[id];
      return send(found ? 200 : 404, found ?? {});
    });
  });
  await new Promise((r) => razorpay.listen(PAY_PORT, "127.0.0.1", r));

  const vars = {
    SITE_ORIGIN: "http://localhost:5173", TAG_ORIGIN: BASE, ACCOUNT_ORIGIN: BASE, GOOGLE_CLIENT_ID: "x", GOOGLE_CLIENT_SECRET: "x",
    RAZORPAY_KEY_ID: "rzp_test", RAZORPAY_KEY_SECRET: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET, RAZORPAY_API_BASE: `http://127.0.0.1:${PAY_PORT}`,
    TAG_LINK_SECRET: "test-link-secret", ALLOW_DEV_LOGIN: "true", OWNER_EMAIL: "owner@example.com",
    RESEND_API_KEY: "test", RESEND_API_BASE: `http://127.0.0.1:${PAY_PORT}`, REMINDER_FROM: "Test <a@example.com>", REMINDER_REPLY_TO: "help@example.com",
    VAPID_PUBLIC_KEY: VAPID_PUBLIC, VAPID_PRIVATE_KEY: jwk.d, PUSH_TEST_ORIGIN: `http://127.0.0.1:${PAY_PORT}`,
    ALERT_EMAIL_SECONDS: "3600", WHATSAPP_TOKEN: "test", WHATSAPP_PHONE_ID: "555", WHATSAPP_APP_SECRET: WA_SECRET, WHATSAPP_VERIFY_TOKEN: "test-verify", WHATSAPP_API_BASE: `http://127.0.0.1:${PAY_PORT}`, ...extra,
  };
  const envFile = join(db.dir, "test.vars");
  writeFileSync(envFile, Object.entries(vars).map(([k, v]) => `${k}=${v}`).join("\n"));
  const worker = spawn("npx", ["wrangler", "dev", "--env", "local", "--test-scheduled", "--port", String(PORT), "--persist-to", db.dir, "--env-file", envFile], {
    cwd: root, detached: true, stdio: "ignore", env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
  });
  const until = Date.now() + 60_000;
  while (!(await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false))) {
    if (Date.now() > until) throw new Error("The worker didn't start.");
    await new Promise((r) => setTimeout(r, 300));
  }

  /** A signed-in person. place: "US|America/New_York" */
  const person = async (email, place = "IN|Asia/Kolkata") => {
    const login = await fetch(`${BASE}/dev/login`, { method: "POST", redirect: "manual", headers: { Origin: BASE }, body: new URLSearchParams({ email }) });
    const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const headers = { Cookie: cookie, "x-test-geo": place };
    return {
      get: async (path) => {
        const r = await fetch(BASE + path, { headers, redirect: "manual" });
        return { status: r.status, text: await r.text(), to: r.headers.get("location") ?? "" };
      },
      json: async (path, value) => {
        const r = await fetch(BASE + path, { method: "POST", headers: { ...headers, Origin: BASE, "Content-Type": "application/json" }, body: JSON.stringify(value) });
        return { status: r.status, ...(await r.json()) };
      },
      post: async (path, form, origin = BASE) => {
        const json = form === undefined;
        const r = await fetch(BASE + path, {
          method: "POST", redirect: "manual", headers: { ...headers, Origin: origin, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json ? "{}" : new URLSearchParams(form),
        });
        return { status: r.status, text: await r.text(), to: r.headers.get("location") ?? "" };
      },
    };
  };
  /** Pays an order at the pretend Razorpay and returns what the checkout window would give back. */
  const pay = (orderId, extra = {}) => {
    const id = `pay_T${++n}`;
    payments[id] = { id, order_id: orderId, amount: orders[orderId].amount, currency: orders[orderId].currency, status: "captured", email: orders[orderId].notes?.email, ...extra };
    return { razorpay_order_id: orderId, razorpay_payment_id: id, razorpay_signature: hmac(KEY_SECRET, `${orderId}|${id}`) };
  };
  return {
    db, orders, person, pay, emails, mail, pushes, whatsapps,
    /** What the scan page does. */
    alert: (path, value) => fetch(`${BASE}/api/alerts${path}`, value ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) } : {}).then(async (r) => ({ status: r.status, ...(await r.json()) })),
    /** The owner opening or answering an alert from a link, without signing in. */
    async answer(key, form) {
      const r = await fetch(`${BASE}/alert/${key}`, form ? { method: "POST", redirect: "manual", headers: { Origin: BASE }, body: new URLSearchParams(form) } : {});
      return { status: r.status, text: await r.text() };
    },
    /** Something WhatsApp tells us. */
    fromWhatsApp(value, secret = WA_SECRET) {
      const body = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "555" }, ...value } }] }] });
      return fetch(`${BASE}/api/whatsapp/webhook`, { method: "POST", headers: { "X-Hub-Signature-256": `sha256=${hmac(secret, body)}` }, body }).then((r) => r.status);
    },
    /** A refund made in the Razorpay dashboard. */
    refund(proof, amount, status = "processed") {
      const payment = payments[proof.razorpay_payment_id];
      if ((amount ?? payment.amount) >= payment.amount) payment.status = "refunded";
      const refund = { id: `rfnd_T${++n}`, payment_id: payment.id, amount: amount ?? payment.amount, currency: payment.currency, status, created_at: Math.floor(Date.now() / 1000) };
      refunds.push(refund);
      return refund;
    },
    /** Runs the hourly job now. */
    hourly: () => fetch(`${BASE}/__scheduled?cron=7+*+*+*+*`).then((r) => r.text()),
    order(amount, currency, notes) {
      const id = `order_T${++n}`;
      orders[id] = { id, amount, currency, notes: { product: "smart-tag-order", deliveryType: "digital", quantity: "1", theme: "lime", email: "buyer@example.com", phone: "+919811111111", ...notes } };
      return id;
    },
    register: (proof) => fetch(`${BASE}/api/orders/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(proof) }).then(async (r) => ({ status: r.status, ...(await r.json()) })),
    webhook(proof, secret = WEBHOOK_SECRET) {
      const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: proof.razorpay_payment_id, order_id: proof.razorpay_order_id } } } });
      return fetch(`${BASE}/api/razorpay/webhook`, { method: "POST", headers: { "X-Razorpay-Signature": hmac(secret, body) }, body }).then((r) => r.status);
    },
    scan: (id, place = "IN|Asia/Kolkata") => fetch(`${BASE}/${id}`, { headers: { "x-test-geo": place } }).then((r) => r.text()),
    async stop() {
      try { process.kill(-worker.pid, "SIGTERM"); } catch { /* already stopped */ }
      razorpay.close();
      await new Promise((r) => setTimeout(r, 500));
      db.remove();
    },
  };
};
