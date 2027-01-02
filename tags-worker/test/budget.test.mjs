// Cloudflare limits how many database rows can be read in a day. If a page reads too many, the
// database stops answering and every sticker scan fails. This fills a database with thousands of
// customers and fails if any page reads more than its budget.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { getPlatformProxy } from "wrangler";
import { makeDb, root } from "./helpers.mjs";

const N = 5000;
const count = (n) => `WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ${n})`;

test("pages stay within their database budget with 5,000 customers", async (t) => {
  const db = makeDb();
  t.after(() => db.remove());
  db.sql(`
    ${count(N)} INSERT INTO users (id, google_sub, email, name, created_at, country) SELECT 'u' || i, 'g' || i, 'c' || i || '@example.com', 'Name ' || i, i, 'IN' FROM k;
    ${count(N)} INSERT INTO orders (id, payment_id, delivery, theme, quantity, amount, buyer_phone, created_at) SELECT 'order_' || i, 'p' || i, 'digital', 'lime', 1, 9900, '+9198' || i, i FROM k;
    INSERT INTO order_emails SELECT 'order_' || SUBSTR(id, 2), email FROM users;
    ${count(200)} INSERT INTO batches (id, name, channel, theme, quantity, created_at) SELECT 'b' || i, 'B' || i, 'shop', 'lime', 50, i FROM k;
    ${count(3 * N)} INSERT INTO tags (id, batch_id, order_id, owner_id, status, vehicle_no, phone, activated_at, created_at, updated_at)
      SELECT PRINTF('t%07d', i), CASE WHEN i > ${N} THEN 'b' || (i % 200 + 1) END, CASE WHEN i <= ${N} THEN 'order_' || i END, CASE WHEN i <= 8000 THEN 'u' || (i % ${N} + 1) END,
        CASE WHEN i <= 8000 THEN 'active' ELSE 'unactivated' END, 'V' || i, '+9198' || i, CASE WHEN i <= 8000 THEN 1 END, 1, 1 FROM k;
    INSERT INTO partners (id, name, kind, created_by, created_at) SELECT 'p' || id, name, 'shop', '', 1 FROM batches;
    UPDATE batches SET partner_id = 'p' || id WHERE id != 'b5';
    UPDATE partners SET email = SUBSTR(id, 2) || '@example.com';
    INSERT INTO partner_payments (partner_id, direction, amount, created_by, created_at) SELECT id, 'in', 100, '', 1 FROM partners;
    UPDATE batches SET channel = 'stock' WHERE id = 'b5';
    UPDATE tags SET serial = rowid, print_batch = batch_id WHERE batch_id IS NOT NULL;
    INSERT INTO alert_settings (tag_id, user_id, push, whatsapp, tested_at, updated_at) SELECT id, owner_id, 1, 1, 1, 1 FROM tags WHERE owner_id IS NOT NULL;
    INSERT INTO push_devices (id, user_id, endpoint, p256dh, auth, created_at) SELECT id, id, id, '', '', 1 FROM users;
    ${count(50_000)} INSERT INTO alerts (id, reply_key, tag_id, user_id, reason, created_at, wa_sent) SELECT 'a' || i, 'r' || i, PRINTF('t%07d', i % 8000 + 1), 'u' || ((i % 8000 + 1) % ${N} + 1), 'move', ${Date.now() - 80 * 86_400_000} + i * 138000, 1 FROM k;
    ${count(50_000)} INSERT INTO scans (tag_id, action, created_at) SELECT PRINTF('t%07d', i % 8000 + 1), 'view', i FROM k;`);

  const out = mkdtempSync(join(db.dir, "build-"));
  await build({ entryPoints: [join(root, "src/db.ts"), join(root, "src/admin-db.ts"), join(root, "src/alerts-db.ts")], bundle: true, platform: "node", format: "esm", outdir: out, outExtension: { ".js": ".mjs" }, logLevel: "error" });
  const { createDb } = await import(join(out, "db.mjs"));
  const { createAdminDb } = await import(join(out, "admin-db.mjs"));
  const { createAlertsDb } = await import(join(out, "alerts-db.mjs"));
  const proxy = await getPlatformProxy({ configPath: join(root, "wrangler.jsonc"), environment: "local", persist: { path: join(db.dir, "v3") } });
  t.after(() => proxy.dispose());

  let rows = 0;
  const add = (r) => ((rows += r.meta.rows_read ?? 0), r);
  const wrap = (s) => ({ raw: s, bind: (...a) => wrap(s.bind(...a)), all: async () => add(await s.all()), run: async () => add(await s.run()), first: async () => add(await s.all()).results[0] ?? null });
  const counted = { prepare: (q) => wrap(proxy.env.DB.prepare(q)), batch: async (l) => (await proxy.env.DB.batch(l.map((s) => s.raw))).map(add) };
  const d = createDb(counted);
  const a = createAdminDb(counted);
  const al = createAlertsDb(counted);
  assert.ok(await d.getTag("t0000005"), "test data loaded");

  const budgets = [
    // Customers do these all day, so the cost must not grow with the number of customers.
    ["scan a sticker", 50, () => d.getTag("t0000005")],
    ["open my account", 200, async () => {
      await d.adoptOrderStickers("u5", "c5@example.com");
      await Promise.all([d.listOwnerTags("u5"), d.pendingTagsForEmail("c5@example.com"), d.ordersForEmail("c5@example.com"), d.consentState("u5"), d.ownPhone("u5")]);
    }],
    ["scan a sticker with alerts", 50, async () => { await d.getTag("t0000005"); await al.settings("t0000005", "u6"); }],
    // Each person waiting does this about 45 times in 3 minutes.
    ["check for a reply", 50, async () => { await al.byId("a5"); await d.getTag("t0000006"); await al.settings("t0000006", "u7"); }],
    ["send an alert", 2_000, async () => { const x = await al.start("t0000005", "u6", "move"); await al.devices("u6"); await al.whatsappThisMonth("t0000005"); await al.whatsappToday(); await al.saveSent(x.id, { push: 1, email: 0, waId: "w" }); }],
    ["open alert settings", 300, () => Promise.all([al.settings("t0000005", "u6"), al.devices("u6"), al.recent("t0000005", "u6"), al.whatsappThisMonth("t0000005")])],
    ["admin alert totals", 100_000, () => al.usage(Date.now() - 30 * 86_400_000)],
    ["open one sticker", 200, () => d.scanSummary("t0000005", 0)],
    ["partner's own page", 1_500, () => Promise.all([a.partnerByEmail("b7@example.com"), a.partnerBatches("pb7"), a.partnerNumbers("pb7"), a.partnerPayments("pb7"), a.partnerActivity("pb7", 0)])],
    // Admin pages may grow in line with customers, never faster.
    ["admin overview", 100_000, () => Promise.all([a.totals(0), a.listBatches(), a.allPaid()])],
    ["admin reminder check", 6_000, () => a.reminderHealth()],
    ["admin orders", 1_000, () => Promise.all([a.listOrders(31, 0), a.listRefunds(), a.refundTotal()])],
    ["admin batch", 500, () => a.getBatch("b5")],
    ["admin partners", 150_000, () => Promise.all([a.listPartners(), a.listBatches(), a.readyNumbers(), a.partnerNumbers(), a.activatedStock(), a.allPaid()])],
    ["admin one partner", 1_000, () => Promise.all([a.getPartner("pb7"), a.partnerBatches("pb7"), a.partnerNumbers("pb7"), a.partnerPayments("pb7")])],
    ["admin give stickers", 2_000, () => a.readyNumbers()],
    ["admin customers", 500_000, () => Promise.all([a.listCustomers("", "all", "", 31, 0), a.customerCounts(0), a.customerCountries()])],
    ["admin customer search", 300_000, () => a.listCustomers("name 77", "all", "", 31, 0)],
    ["admin customer page", 200_000, async () => a.customerDetails(await a.getCustomer("u5"))],
  ];
  for (const [name, budget, run] of budgets) {
    rows = 0;
    await run();
    t.diagnostic(`${name}: ${rows} rows (budget ${budget})`);
    assert.ok(rows <= budget, `${name} read ${rows} rows, budget is ${budget}`);
  }
});
