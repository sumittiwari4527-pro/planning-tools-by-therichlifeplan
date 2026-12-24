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

export const startApp = async () => {
  const db = makeDb();
  const orders = {};
  const emails = [];
  const refunds = [];
  const mail = { down: false };
  const payments = {};
  let n = 0;
  const razorpay = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const [, kind, id, sub] = req.url.split("?")[0].split("/");
      const send = (code, value) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(value));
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
    db, orders, person, pay, emails, mail,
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
