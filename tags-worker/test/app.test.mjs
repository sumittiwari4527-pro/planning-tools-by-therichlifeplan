// The things customers and the business depend on. Run: npm test
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BASE, startApp } from "./helpers.mjs";

let app, owner;
before(async () => {
  app = await startApp();
  owner = await app.person("owner@example.com");
});
after(() => app?.stop());

const DAY = 86_400_000;
const details = (extra = {}) => ({ vehicle_no: "DL01AB1234", phone: "+919811112222", show_call: "1", whatsapp_enabled: "1", emergency_enabled: "1", emergency_phone: "+919800000009", ...extra });
const batch = async (form) => {
  const made = await owner.post("/admin/batches", { name: "Test", quantity: "3", theme: "lime", ...form });
  assert.equal(made.status, 302, made.text.slice(0, 300));
  const id = made.to.split("/").pop().split("?")[0];
  const csv = (await owner.get(`/admin/batches/${id}/stickers.csv`)).text;
  return { id, stickers: csv.trim().split("\n").slice(1).map((l) => l.split(",")[0]) };
};

test("a sticker can be activated once, shows its owner, and can be turned off", async () => {
  const { stickers: [id] } = await batch({ channel: "shop" });
  assert.match(await app.scan(id), /isn't set up yet|isn&#39;t set up yet/);
  const asha = await app.person("asha@example.com");
  assert.match((await asha.post(`/activate/${id}`, details())).to, new RegExp(`/dashboard/${id}`));
  assert.match(await app.scan(id), /DL01AB1234[\s\S]*tel:\+919811112222/);
  const other = await app.person("other@example.com");
  assert.equal((await other.post(`/activate/${id}`, details({ vehicle_no: "STOLEN" }))).status, 409);
  assert.equal((await other.get(`/dashboard/${id}`)).status, 404);
  await asha.post(`/dashboard/${id}/status`, { status: "disabled" });
  assert.doesNotMatch(await app.scan(id), /9811112222/);
});

test("website orders: the price paid must match, and each order is saved once", async () => {
  const good = app.pay(app.order(19800, "INR", { quantity: "2", unitPrice: "9900", country: "IN" }));
  const first = await app.register(good);
  assert.equal(first.stickers.length, 2);
  assert.deepEqual((await app.register(good)).stickers.map((s) => s.id), first.stickers.map((s) => s.id));
  assert.equal((await app.register(app.pay(app.order(100, "INR", { unitPrice: "9900" })))).status, 402);
  assert.equal((await app.register({ ...good, razorpay_signature: "0".repeat(64) })).status, 402);
  const dollars = app.pay(app.order(499, "USD", { unitPrice: "499", country: "US" }), { base_amount: 41500, base_currency: "INR" });
  assert.equal((await app.register(dollars)).stickers.length, 1);
  assert.deepEqual(app.db.query("SELECT amount, amount_inr FROM orders WHERE currency = 'USD'"), [{ amount: 499, amount_inr: 41500 }]);
});

test("free period: shown before activating, then extra days, then paused until paid once", async () => {
  const { id: batchId, stickers: [id] } = await batch({ channel: "free", free_months: "2", keep_price: "129", keep_currency: "INR" });
  assert.match(await app.scan(id), /Free for 2 months[\s\S]*₹129 once/);
  const ravi = await app.person("ravi@example.com");
  assert.equal((await ravi.post(`/activate/${id}`, details({ terms: "2:1:INR" }))).status, 400, "a price they weren't shown is refused");
  assert.equal((await ravi.post(`/activate/${id}`, details({ terms: "2:12900:INR" }))).status, 302);
  await owner.post(`/admin/batches/${batchId}`, { name: "Test", free_months: "1", keep_price: "999", keep_currency: "INR" });
  assert.match((await ravi.get(`/dashboard/${id}`)).text, /₹129 once/, "later price changes don't affect this customer");

  const endedAgo = (days) => app.db.sql(`UPDATE tags SET free_until = ${Date.now() - days * DAY} WHERE id = '${id}'`);
  endedAgo(6);
  assert.match(await app.scan(id), /Call owner/);
  endedAgo(8);
  const paused = await app.scan(id);
  assert.doesNotMatch(paused, /9811112222/);
  assert.match(paused, /tel:\+919800000009/, "the emergency contact always stays");

  const [a, b] = await Promise.all([ravi.post(`/dashboard/${id}/pay/order`), ravi.post(`/dashboard/${id}/pay/order`)]);
  const { orderId, amount } = JSON.parse(a.text);
  assert.equal(JSON.parse(b.text).orderId, orderId, "two taps never make two orders");
  assert.equal(amount, 12900);
  const proof = app.pay(orderId);
  assert.equal(await app.webhook(proof, "wrong-secret"), 401);
  assert.equal(await app.webhook(proof), 200);
  assert.match(await app.scan(id), /Call owner/);
  assert.deepEqual(JSON.parse((await ravi.post(`/dashboard/${id}/pay/order`)).text), { paid: true });
});

test("countries: turning one off stops sales there, and stickers keep working", async () => {
  const store = (place) => fetch(`${BASE}/api/store`, { headers: { "x-test-geo": place } }).then((r) => r.json());
  assert.deepEqual((await store("IN|")).products.digital, { on: true, price: 9900 });
  await owner.post("/admin/countries", { country: "US", add: "1" });
  assert.equal((await store("US|")).products.digital.on, false);
  await owner.post("/admin/countries", { country: "US", currency: "USD", on_digital: "1", price_digital: "4.99" });
  const us = await store("US|");
  assert.deepEqual([us.currency, us.products.digital], ["USD", { on: true, price: 499 }]);
  assert.equal((await owner.post("/admin/countries", { country: "US", currency: "USD", on_digital: "1", price_digital: "0" })).status, 400);
  const { stickers: [id] } = await batch({ channel: "shop" });
  const joe = await app.person("joe@example.com", "US|America/New_York");
  await joe.post(`/activate/${id}`, details());
  await owner.post("/admin/countries", { country: "US", currency: "USD", price_digital: "4.99" });
  assert.match(await app.scan(id, "US|"), /Call owner[\s\S]*tel:911/);
  assert.match(await app.scan(id, "IN|"), /tel:112/);
  assert.match(await app.scan(id, "|"), /local emergency number/);
});

test("offers: only a clear yes counts, and unsubscribing works without signing in", async () => {
  const { stickers: [id] } = await batch({ channel: "shop" });
  const neha = await app.person("neha@example.com");
  await neha.post(`/activate/${id}`, details());
  const ask = (await neha.get(`/dashboard/${id}?activated=1`)).text;
  assert.match(ask, /No thanks/);
  assert.doesNotMatch(ask.match(/id="offers"[\s\S]*?<\/section>/)[0], /checked/);
  const list = async () => (await owner.get("/admin/customers/offers.csv?channel=email")).text;
  assert.doesNotMatch(await list(), /neha@/);
  await neha.post("/dashboard/offers", { answer: "save", email: "1", phone: "+919811112222" });
  const row = (await list()).split("\n").find((l) => l.includes("neha@example.com"));
  assert.ok(row);
  const link = row.match(/"(http[^"]+)"/)[1];
  assert.equal((await fetch(link)).status, 200);
  assert.match(await list(), /neha@/, "opening the link alone changes nothing");
  assert.equal((await fetch(link.slice(0, -3) + "zzz", { method: "POST" })).status, 400);
  assert.equal((await fetch(link, { method: "POST" })).status, 200);
  assert.doesNotMatch(await list(), /neha@/);
});

test("team: managers see only what they're allowed, and removal is immediate", async () => {
  await owner.post("/admin/team", { email: "mgr@example.com", role: "manager", can_create: "1" });
  const mgr = await app.person("mgr@example.com");
  assert.equal((await mgr.get("/admin")).status, 200);
  assert.doesNotMatch((await mgr.get("/admin")).text, /Total sales/);
  for (const path of ["/admin/customers", "/admin/countries", "/admin/orders", "/admin/team", "/admin/customers/offers.csv"]) assert.equal((await mgr.get(path)).status, 403, path);
  assert.equal((await owner.post("/admin/batches", { channel: "free" }, "https://evil.example")).status, 403);
  await owner.post("/admin/team/remove", { email: "mgr@example.com" });
  assert.equal((await mgr.get("/admin")).status, 404);
  assert.equal((await (await app.person("stranger@example.com")).get("/admin")).status, 404);
});

test("reminders: right email at the right time, once, and none after paying", async () => {
  const { id: batchId, stickers } = await batch({ channel: "free", quantity: "4", free_months: "2", keep_price: "129", keep_currency: "INR" });
  const lila = await app.person("lila@example.com");
  for (const [i, id] of stickers.slice(0, 2).entries()) await lila.post(`/activate/${id}`, details({ terms: "2:12900:INR", vehicle_no: `LILA${i}<b>` }));
  const omar = await app.person("omar@example.com");
  await omar.post(`/activate/${stickers[2]}`, details({ terms: "2:12900:INR", vehicle_no: "OMAR1" }));
  const mine = (to) => app.emails.filter((e) => e.to[0] === to);
  const endsIn = (ms, ids) => app.db.sql(`UPDATE tags SET free_until = ${Date.now() + ms} WHERE id IN (${ids.map((i) => `'${i}'`).join()})`);

  endsIn(8 * DAY, stickers);
  await app.hourly();
  assert.equal(app.emails.length, 0, "nothing more than a week ahead");

  endsIn(5 * DAY, stickers.slice(0, 2));
  await app.hourly();
  await app.hourly();
  assert.equal(mine("lila@example.com").length, 1, "one email for both stickers, sent once");
  const first = mine("lila@example.com")[0];
  assert.match(first.text, /₹129 once[\s\S]*\/pay/);
  assert.match(first.html, /LILA0&#60;B&#62;/);
  assert.equal(first.reply_to, "help@example.com");

  endsIn(3 * 3_600_000, stickers.slice(0, 2));
  app.mail.down = true;
  await app.hourly();
  assert.equal(mine("lila@example.com").length, 1);
  assert.match((await owner.get("/admin")).text, /couldn.{1,6}t be sent/);
  app.mail.down = false;
  await app.hourly();
  assert.match(mine("lila@example.com")[1].subject, /last free day/, "tried again after a failure");

  endsIn(-6.5 * DAY, [stickers[0], stickers[2]]);
  const { orderId } = JSON.parse((await omar.post(`/dashboard/${stickers[2]}/pay/order`)).text);
  await app.webhook(app.pay(orderId));
  await app.hourly();
  assert.match(mine("lila@example.com")[2].subject, /pauses after/);
  assert.equal(mine("omar@example.com").length, 0, "nobody who paid gets a reminder");

  endsIn(-20 * DAY, stickers.slice(0, 2));
  await app.hourly();
  assert.equal(app.emails.length, 3, "nothing after it has paused");
  const customer = (await owner.get("/admin/customers?q=lila")).text.match(/\/admin\/customers\/([0-9a-f-]{36})/)[1];
  assert.match((await owner.get(`/admin/customers/${customer}`)).text, /Week before: .*Last day: .*Before pausing: /);
  assert.equal((await owner.get(`/admin/batches/${batchId}`)).status, 200);
});
