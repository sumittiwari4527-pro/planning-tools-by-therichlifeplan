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
  const { stickers: [id] } = await batch({ channel: "website" });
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
  const { stickers: [id] } = await batch({ channel: "website" });
  const joe = await app.person("joe@example.com", "US|America/New_York");
  await joe.post(`/activate/${id}`, details());
  await owner.post("/admin/countries", { country: "US", currency: "USD", price_digital: "4.99" });
  assert.match(await app.scan(id, "US|"), /Call owner[\s\S]*tel:911/);
  assert.match(await app.scan(id, "IN|"), /tel:112/);
  assert.match(await app.scan(id, "|"), /local emergency number/);
});

test("offers: only a clear yes counts, and unsubscribing works without signing in", async () => {
  const { stickers: [id] } = await batch({ channel: "website" });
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

test("refunds: sales go down and stickers pause until paid again, once per refund", async () => {
  const total = async () => Number((await owner.get("/admin")).text.match(/<b>₹([\d,.]+)<\/b><span>Total sales/)[1].replace(/,/g, ""));
  const buyer = await app.person("refund@example.com");
  const order = (quantity) => app.pay(app.order(9900 * quantity, "INR", { quantity: String(quantity), unitPrice: "9900", country: "IN", email: "refund@example.com" }));
  const before = await total();

  // Two stickers: one set up, one unused.
  const proof = order(2);
  const [used, unused] = (await app.register(proof)).stickers.map((s) => s.id);
  await buyer.post(`/activate/${used}`, details());
  assert.equal(await total(), before + 198);

  const pending = app.refund(proof, undefined, "pending");
  await app.hourly();
  assert.match(await app.scan(used), /Call owner/, "nothing happens until the money has gone back");
  pending.status = "processed";
  assert.match((await owner.post("/admin/refunds/check", {})).to, /done=refunds/);
  assert.equal(await total(), before);
  const paused = await app.scan(used);
  assert.doesNotMatch(paused, /9811112222|refund/i, "paused, and the person scanning isn't told why");
  assert.match(paused, /tel:\+919800000009/);
  assert.equal((await buyer.get(`/activate/${unused}`)).status, 410);
  assert.doesNotMatch((await buyer.get("/dashboard")).text, new RegExp(unused));
  assert.match((await owner.get("/admin/orders")).text, /Refunded/);

  // Paying again turns only that sticker back on, and the old refund never pauses it again.
  assert.match((await buyer.get(`/dashboard/${used}`)).text, /payment was refunded[\s\S]*Pay ₹99 once/);
  const again = JSON.parse((await buyer.post(`/dashboard/${used}/pay/order`)).text);
  assert.equal(again.amount, 9900);
  const second = app.pay(again.orderId);
  await buyer.post(`/dashboard/${used}/pay/confirm`, second);
  assert.match(await app.scan(used), /Call owner/);
  await app.hourly();
  assert.match((await owner.post("/admin/refunds/check", {})).to, /done=norefunds/);
  assert.match(await app.scan(used), /Call owner/);
  assert.equal(await total(), before + 99);

  // Refunding that second payment pauses it once more, and it can be paid for a third time.
  app.refund(second);
  await app.hourly();
  assert.doesNotMatch(await app.scan(used), /Call owner/);
  assert.equal(await total(), before);
  const third = JSON.parse((await buyer.post(`/dashboard/${used}/pay/order`)).text);
  assert.notEqual(third.orderId, again.orderId);
  assert.equal(await app.webhook(app.pay(third.orderId)), 200);
  assert.match(await app.scan(used), /Call owner/);

  // Part refund: money goes down, stickers keep working.
  const partProof = order(3);
  const part = (await app.register(partProof)).stickers.map((s) => s.id);
  await buyer.post(`/activate/${part[0]}`, details());
  app.refund(partProof, 9900);
  await app.hourly();
  assert.equal(await total(), before + 99 + 198);
  assert.match(await app.scan(part[0]), /Call owner/);

  // The rest is refunded later: now it's a full refund.
  app.refund(partProof, 19800);
  await app.hourly();
  assert.equal(await total(), before + 99);
  assert.doesNotMatch(await app.scan(part[0]), /Call owner/);

  // Other products in the same Razorpay account are ignored.
  app.refund(app.pay(app.order(49900, "INR", { product: "moneyflow" })));
  assert.match((await owner.post("/admin/refunds/check", {})).to, /done=norefunds/);
  assert.equal(await total(), before + 99);
});

test("refunds: a free sticker's payment, in dollars", async () => {
  const { id: batchId, stickers: [id] } = await batch({ channel: "free", free_months: "2", keep_price: "3.99", keep_currency: "USD" });
  const sam = await app.person("sam@example.com", "US|America/New_York");
  await sam.post(`/activate/${id}`, details({ terms: "2:399:USD" }));
  const { orderId } = JSON.parse((await sam.post(`/dashboard/${id}/pay/order`)).text);
  const proof = app.pay(orderId, { base_amount: 33200, base_currency: "INR" });
  await app.webhook(proof);
  assert.match((await owner.get(`/admin/batches/${batchId}`)).text, /₹332/);
  app.refund(proof);
  await app.hourly();
  assert.doesNotMatch(await app.scan(id), /Call owner/, "paused even though the free period hadn't ended");
  assert.doesNotMatch((await owner.get(`/admin/batches/${batchId}`)).text, /₹332/);
  assert.match((await sam.get(`/dashboard/${id}/pay`)).text, /\$3\.99/);
  assert.match((await owner.get("/admin/customers?show=unpaid")).text, /sam@example\.com/);
  assert.equal((await owner.get("/admin/stickers?q=" + id)).status, 200);
});

test("partners: print stock first, give it out, sell, take back, and never mix up who sold what", async () => {
  const one = (sql) => app.db.query(sql)[0];
  // An older sticker, made before numbers existed.
  app.db.sql(`INSERT INTO batches (id, name, channel, theme, quantity, created_at) VALUES ('old', 'Old', 'free', 'lime', 1, 1);
    INSERT INTO tags (id, batch_id, theme, created_at, updated_at) VALUES ('22222222', 'old', 'lime', 1, 1);`);
  const { id: stock, stickers } = await batch({ channel: "stock", quantity: "20" });
  const first = one(`SELECT MIN(serial) AS n FROM tags WHERE batch_id = '${stock}'`).n;
  const no = (i) => String(first + i).padStart(4, "0"); // the i-th sticker of this print run, from 0
  assert.match((await owner.get(`/admin/batches/${stock}`)).text, new RegExp(`no=${Array.from({ length: 20 }, (_, i) => first + i).join(",")}"`), "print file has the numbers in order");

  const add = async (name, kind, email = "") => (await owner.post("/admin/partners", { name, kind, email })).to.match(/p_\w+/)[0];
  const sharma = await add("Sharma Auto", "shop", "Sharma@example.com");
  const ravi = await add("Ravi", "salesperson");
  assert.match((await owner.post("/admin/partners", { name: "Copy", kind: "shop", email: "sharma@example.com" })).text, /already uses that email/);

  const give = (partner, from, to, deal) => owner.post("/admin/partners/give", { partner, from: no(from), to: no(to), ...deal });
  const later = { deal: "later", customer_price: "299", keeps: "50" };
  const handed = async (partner) => (await owner.get(`/admin/partners/${partner}`)).text.match(/batches\/(b_\w+)/)[1];
  assert.equal((await give(sharma, 0, 9, later)).status, 302);
  const lot = await handed(sharma);
  assert.match((await give(ravi, 8, 12, later)).text, new RegExp(`Nothing was given. ${no(8)} to ${no(9)}: already with Sharma Auto`));
  assert.match((await give(ravi, 18, 25, later)).text, /not made yet/);
  assert.deepEqual(app.db.query(`SELECT quantity AS q FROM batches WHERE id IN ('${stock}', '${lot}') ORDER BY quantity`), [{ q: 10 }, { q: 10 }]);

  // Two customers activate. The customer's page is the same as for any other sticker.
  const buyer = await app.person("partner-buyer@example.com");
  for (const i of [0, 1]) assert.equal((await buyer.post(`/activate/${stickers[i]}`, details())).status, 302);
  assert.match(await app.scan(stickers[0]), /Call owner/);
  assert.match((await owner.get("/admin/partners")).text, /Owes you ₹498/);

  // The price is fixed after the first sale.
  await owner.post(`/admin/batches/${lot}`, { name: "Sharma lot", customer_price: "999", my_price: "1" });
  assert.deepEqual(one(`SELECT customer_price, my_price FROM batches WHERE id = '${lot}'`), { customer_price: 29900, my_price: 24900 });
  // A sticker passed to someone else is still one sale.
  app.db.sql(`UPDATE tags SET status = 'unactivated', activated_at = NULL WHERE id = '${stickers[1]}'`);
  const range = (from, to, action) => owner.post(`/admin/batches/${lot}/numbers`, { from: no(from), to: no(to), action });
  assert.match((await range(0, 4, "back")).to, /n=3&of=5/, "activated stickers stay with the partner who sold them");
  assert.deepEqual(app.db.query(`SELECT id, quantity AS q FROM batches WHERE id IN ('${stock}', '${lot}') ORDER BY quantity`), [{ id: lot, q: 7 }, { id: stock, q: 13 }]);
  assert.match((await owner.get("/admin/partners")).text, /Owes you ₹498/);
  assert.match((await range(9, 9, "lost")).to, /n=1/);
  assert.equal((await (await app.person("finder@example.com")).post(`/activate/${stickers[9]}`, details())).status !== 302, true, "a lost sticker can't be activated");

  // Returned stickers go to someone else, free for customers.
  assert.match((await give(ravi, 2, 4, { deal: "free", free_months: "2", keep_price: "399", commission: "500" })).text, /can&#39;t be more/);
  assert.equal((await give(ravi, 2, 4, { deal: "free", free_months: "2", keep_price: "399", commission: "40" })).status, 302);
  assert.match(await app.scan(stickers[2]), /Free for 2 months[\s\S]*₹399 once/);
  const free = await app.person("free-buyer@example.com");
  assert.equal((await free.post(`/activate/${stickers[2]}`, details({ terms: "2:39900:INR" }))).status, 302);
  assert.doesNotMatch((await owner.get(`/admin/partners/${ravi}`)).text, /paid to keep a free sticker/, "no commission before the customer pays");
  app.db.sql(`UPDATE tags SET paid_at = 1 WHERE id = '${stickers[2]}'`);
  assert.match((await owner.get(`/admin/partners/${ravi}`)).text, /1 customer paid to keep a free sticker[\s\S]*−₹40[\s\S]*You owe them/);

  // Forgot to record it: works for the customer, shows up, and can still be credited, but not as free.
  assert.equal((await buyer.post(`/activate/${stickers[15]}`, details())).status, 302);
  assert.match((await owner.get("/admin/partners")).text, new RegExp(`not handed out:</b>[\\s\\S]*${no(15)}`));
  assert.match((await give(ravi, 15, 15, { deal: "free", free_months: "2", keep_price: "399" })).text, /already activated/);
  // Paid now records the money straight away.
  assert.equal((await give(ravi, 14, 16, { ...later, deal: "now" })).status, 302);
  assert.equal(one("SELECT amount FROM batch_payments ORDER BY id DESC LIMIT 1").amount, 3 * 24900);
  assert.match((await owner.get("/admin/partners")).text, /You owe ₹40</, "paid now leaves nothing to collect");

  // Deleting: never while partners have stickers, and a number is never used again.
  assert.equal((await owner.post(`/admin/batches/${stock}/delete`, { sure: "1" })).status, 400);
  assert.equal((await owner.post(`/admin/batches/${lot}/delete`, { sure: "1" })).status, 400);
  const spare = await batch({ channel: "stock", quantity: "2" });
  assert.equal((await owner.post(`/admin/batches/${spare.id}/delete`, { sure: "1" })).status, 302);
  const next = await batch({ channel: "stock", quantity: "1" });
  assert.equal(one(`SELECT serial FROM tags WHERE id = '${next.stickers[0]}'`).serial, first + 22);
  assert.match((await owner.get(`/admin/stickers?q=${no(3)}`)).text, new RegExp(stickers[3]));

  // Old stickers without a number work as before.
  assert.match(await app.scan("22222222"), /isn't set up yet|isn&#39;t set up yet/);
  assert.equal((await buyer.post("/activate/22222222", details())).status, 302);
  assert.match(await app.scan("22222222"), /Call owner/);

  // A manager without money access can't make deals, and strangers see nothing.
  await owner.post("/admin/team", { email: "helper@example.com", role: "manager", can_create: "1" });
  const helper = await app.person("helper@example.com");
  assert.equal((await helper.get(`/admin/partners/${sharma}`)).status, 200);
  assert.doesNotMatch((await helper.get(`/admin/partners/${sharma}`)).text, /₹498/);
  assert.equal((await helper.get("/admin/partners/give")).status, 403);
  assert.equal((await helper.post(`/admin/batches/${lot}/numbers`, { from: no(5), to: no(5), action: "back" })).status, 403);
  assert.equal((await buyer.get(`/admin/partners/${sharma}`)).status, 404);
});

test("partner accounts: money both ways, one balance, and each partner sees only their own numbers", async () => {
  const { stickers, id: stock } = await batch({ channel: "stock", quantity: "20" });
  const first = app.db.query(`SELECT MIN(serial) AS n FROM tags WHERE print_batch = '${stock}'`)[0].n;
  const no = (i) => String(first + i).padStart(4, "0");
  const add = async (name, email) => (await owner.post("/admin/partners", { name, kind: "shop", email, phone: "+919800000001", note: "secret note about them" })).to.match(/p_\w+/)[0];
  const anil = await add("Anil Motors", "Anil@Example.com");
  const bina = await add("Bina Stores", "bina@example.com");
  const give = (partner, from, to, deal) => owner.post("/admin/partners/give", { partner, from: no(from), to: no(to), note: "secret deal note", ...deal });
  assert.equal((await give(anil, 0, 4, { deal: "later", customer_price: "299", keeps: "50" })).status, 302);
  assert.equal((await give(anil, 5, 7, { deal: "free", free_months: "2", keep_price: "399", commission: "40" })).status, 302);
  assert.equal((await give(bina, 10, 14, { deal: "now", customer_price: "277", keeps: "33" })).status, 302);
  const buyer = await app.person("private-buyer@example.com");
  for (const i of [0, 1, 2]) assert.equal((await buyer.post(`/activate/${stickers[i]}`, details({ vehicle_no: "KA05ZZ9876", display_name: "Private Name" }))).status, 302);
  assert.equal((await buyer.post(`/activate/${stickers[5]}`, details({ vehicle_no: "KA05ZZ9876", terms: "2:39900:INR" }))).status, 302);
  app.db.sql(`UPDATE tags SET paid_at = 1 WHERE id = '${stickers[5]}'`);

  // 3 x 249 - 40 commission = 707
  const pay = (direction, amount, partner = anil) => owner.post(`/admin/partners/${partner}/payments`, { direction, amount, note: "UPI ref 12" });
  const mine = async (who) => (await who.get("/partner")).text;
  const shop = await app.person("anil@example.com");
  assert.match(await mine(shop), /₹707<\/b><span>You owe us/);
  assert.match(await mine(shop), /₹190<\/b><span>You've earned/, "3 x 50 + 40");
  assert.equal((await pay("in", "800")).status, 302);
  assert.match(await mine(shop), /₹93<\/b><span>We owe you/);
  assert.match((await owner.get(`/admin/partners/${anil}`)).text, /₹93<\/b><span>You owe them/, "both sides see the same balance");
  assert.equal((await pay("out", "93")).status, 302);
  assert.match(await mine(shop), /₹0<\/b><span>All settled/);
  const last = app.db.query("SELECT MAX(id) AS id FROM partner_payments")[0].id;
  assert.equal((await owner.post(`/admin/partners/${bina}/payments/p${last}/cancel`)).status, 302);
  assert.match(await mine(shop), /All settled/, "a payment can't be cancelled through another partner");
  await owner.post(`/admin/partners/${anil}/payments/p${last}/cancel`);
  assert.match(await mine(shop), /₹93<\/b><span>We owe you[\s\S]*Cancelled/);
  for (const bad of [["in", "0"], ["in", "-5"], ["up", "5"], ["in", "abc"]]) assert.equal((await pay(...bad)).status, 400);
  // The customer gets a refund, so that commission goes away.
  app.db.sql(`UPDATE tags SET paid_at = NULL, refunded_at = 1 WHERE id = '${stickers[5]}'`);
  assert.match(await mine(shop), /₹53<\/b><span>We owe you/);

  // Privacy: numbers and dates only.
  const page = await mine(shop);
  assert.match(page, new RegExp(`${no(0)} to ${no(4)}`));
  assert.match(page, new RegExp(`Sticker ${no(2)}`));
  for (const secret of ["KA05ZZ9876", "Private Name", "private-buyer", "9811112222", "secret", "Bina", "₹277", "owner@example.com", ...stickers]) assert.ok(!page.includes(secret), `partner page must not show ${secret}`);
  const preview = await owner.get(`/admin/partners/${anil}/page`);
  assert.match(preview.text, /exactly what Anil Motors sees[\s\S]*₹53<\/b><span>We owe you/);
  const other = await app.person("bina@example.com");
  assert.match(await mine(other), /Bina Stores[\s\S]*₹0<\/b><span>All settled/);
  assert.doesNotMatch(await mine(other), /Anil/);
  for (const path of ["/admin", "/admin/partners", `/admin/partners/${bina}`, `/admin/partners/${bina}/page`, "/partner/" + bina]) assert.equal((await shop.get(path)).status, 404);
  assert.equal((await shop.post(`/admin/partners/${anil}/payments`, { direction: "in", amount: "1000" })).status, 404);
  assert.match((await shop.get("/dashboard")).text, /href="\/partner"/);
  assert.doesNotMatch((await buyer.get("/dashboard")).text, /href="\/partner"/);
  assert.equal((await buyer.get("/partner")).status, 404);

  // Paid now: a wrong payment can be cancelled on their page, and a manager without money access sees none of it.
  assert.match((await owner.get(`/admin/partners/${bina}`)).text, /payments\/b\d+\/cancel/);
  await owner.post("/admin/team", { email: "helper2@example.com", role: "manager", can_create: "1" });
  const helper = await app.person("helper2@example.com");
  assert.doesNotMatch((await helper.get(`/admin/partners/${anil}`)).text, /₹/);
  assert.equal((await helper.get(`/admin/partners/${anil}/page`)).status, 403);
  assert.equal((await helper.post(`/admin/partners/${anil}/payments`, { direction: "in", amount: "5" })).status, 403);
  assert.equal((await owner.get("/admin")).status, 200);

  // Stopped, or a changed Gmail: access ends at once and the record stays.
  await owner.post(`/admin/partners/${anil}/active`, { active: "0" });
  assert.equal((await shop.get("/partner")).status, 404);
  assert.match((await owner.get(`/admin/partners/${anil}`)).text, /₹53<\/b><span>You owe them/);
  await owner.post(`/admin/partners/${bina}`, { name: "Bina Stores", kind: "shop", email: "bina.new@example.com" });
  assert.equal((await other.get("/partner")).status, 404);
  assert.match(await app.scan(stickers[0]), /Call owner/, "customers keep their stickers");
});

test("a partner's share can be typed as a percentage, and is saved as whole rupees", async () => {
  const { id: stock } = await batch({ channel: "stock", quantity: "10" });
  const first = app.db.query(`SELECT MIN(serial) AS n FROM tags WHERE print_batch = '${stock}'`)[0].n;
  const partner = (await owner.post("/admin/partners", { name: "Percent Shop", kind: "shop" })).to.match(/p_\w+/)[0];
  const give = (i, deal) => owner.post("/admin/partners/give", { partner, from: String(first + i), deal: "later", ...deal });
  const lot = () => app.db.query("SELECT customer_price AS price, my_price AS mine, commission AS c FROM batches ORDER BY created_at DESC, rowid DESC LIMIT 1")[0];
  const pct = { keeps_unit: "percent" };
  assert.equal((await give(0, { customer_price: "299", keeps: "20", ...pct })).status, 302);
  assert.deepEqual(lot(), { price: 29900, mine: 23900, c: 0 }); // 59.80 → ₹60
  assert.equal((await give(1, { customer_price: "399", keeps: "17.5", ...pct })).status, 302);
  assert.deepEqual(lot(), { price: 39900, mine: 32900, c: 0 }); // 69.83 → ₹70
  assert.equal((await give(2, { customer_price: "299", keeps: "50", keeps_unit: "amount" })).status, 302);
  assert.deepEqual(lot(), { price: 29900, mine: 24900, c: 0 });
  const free = { deal: "free", free_months: "2", keep_price: "399", commission: "10", commission_unit: "percent" };
  assert.equal((await give(3, free)).status, 302);
  assert.equal(lot().c, 4000); // 39.90 → ₹40
  const bad = async (deal, why) => { const r = await give(5, deal); assert.equal(r.status, 400); assert.match(r.text, why); };
  await bad({ customer_price: "299", keeps: "101", ...pct }, /what the partner keeps/);
  await bad({ customer_price: "299", keeps: "100", ...pct }, /whole price/);
  await bad({ customer_price: "2", keeps: "10", ...pct }, /less than ₹1/);
  await bad({ ...free, commission: "150" }, /percentage up to 100/);
  await bad({ ...free, keep_price: "4.99", keep_currency: "USD" }, /only when the customer pays in ₹/);
  await bad({ ...free, free_months: "0", keep_price: "" }, /free period that ends/);
});

test("create stickers: four types only, and older batches keep working", async () => {
  const page = (await owner.get("/admin/batches/new")).text;
  assert.deepEqual([...page.matchAll(/name="channel" value="(\w+)"/g)].map((m) => m[1]), ["stock", "amazon", "free", "website"]);
  assert.match(page, /value="stock" required checked/);
  for (const channel of ["shop", "society", "other", "shop_paid", ""]) assert.equal((await owner.post("/admin/batches", { name: "Old type", theme: "lime", quantity: "1", channel })).status, 400);
  app.db.sql("INSERT INTO batches (id, name, channel, theme, quantity, created_at, my_price) VALUES ('soc', 'Green Park', 'society', 'lime', 10, 1, 5000)");
  assert.match((await owner.get("/admin/batches/soc")).text, /Society or company[\s\S]*10 × ₹50/);
  assert.match((await owner.get("/admin/batches?channel=society")).text, /Green Park/);
});

test("trials in days: 0 to 7 days, no extra days, and 0 means pay before using it", async () => {
  const terms = (d) => ({ channel: "free", free_months: `${d}d`, keep_price: "99", keep_currency: "INR" });
  const until = (id) => app.db.query(`SELECT free_until AS f, extra_days AS x, activated_at AS a FROM tags WHERE id = '${id}'`)[0];
  const meera = await app.person("meera@example.com");

  // 3 days: works until the customer's midnight, then pauses at once.
  const three = await batch(terms(3));
  const id = three.stickers[0];
  assert.match(await app.scan(id), /Free for 3 days[\s\S]*₹99 once/);
  assert.match((await meera.get(`/activate/${id}`)).text, /Free for 3 days[\s\S]*pause after that day/);
  assert.equal((await meera.post(`/activate/${id}`, details({ terms: "3:9900:INR" }))).status, 400, "3 months isn't 3 days");
  assert.equal((await meera.post(`/activate/${id}`, details({ terms: "3d:9900:INR" }))).status, 302);
  const t = until(id);
  assert.equal(t.x, 0);
  assert.ok(t.f - t.a > 3 * DAY && t.f - t.a <= 4 * DAY);
  assert.match(await app.scan(id), /Call owner/);
  const mails = () => app.emails.filter((e) => e.to[0] === "meera@example.com");
  await app.hourly();
  assert.equal(mails().length, 0, "no week-before email for a short trial");
  app.db.sql(`UPDATE tags SET free_until = ${Date.now() + 3 * 3_600_000} WHERE id = '${id}'`);
  await app.hourly();
  assert.match(mails()[0].subject, /last free day/);
  app.db.sql(`UPDATE tags SET free_until = ${Date.now() - 60_000} WHERE id = '${id}'`);
  assert.match(await app.scan(id), /Contact options are paused/);
  await app.hourly();
  assert.equal(mails().length, 1);

  // 0 days: details first, then pay, and only the emergency contact works until then.
  const zero = await batch(terms(0));
  const z = zero.stickers[0];
  assert.match(await app.scan(z), /Pay ₹99 once<\/b> to start/);
  const form = (await meera.get(`/activate/${z}`)).text;
  assert.match(form, /Step 1 of 2: your details[\s\S]*pay ₹99 once[\s\S]*name="vehicle_no"[\s\S]*<details class="card" >[\s\S]*name="show_call" value="1" checked[\s\S]*Save and pay ₹99/);
  assert.match((await meera.post(`/activate/${z}`, details({ terms: "0d:9900:INR", emergency_phone: "12" }))).text, /<details class="card" open>/, "a mistake inside the folded part is visible");
  assert.doesNotMatch((await meera.get(`/activate/${three.stickers[0]}`)).text, /Step 1 of 2/);
  const done = await meera.post(`/activate/${z}`, details({ terms: "0d:9900:INR" }));
  assert.match(done.to, new RegExp(`/dashboard/${z}/pay$`));
  assert.match((await meera.get(`/dashboard/${z}/pay`)).text, /Pay once to start[\s\S]*turn on Call/);
  const waiting = await app.scan(z);
  assert.doesNotMatch(waiting, /9811112222/);
  assert.match(waiting, /tel:\+919800000009/);
  for (const path of ["/dashboard", `/dashboard/${z}`, `/admin/stickers?q=${z}`, `/admin/batches/${zero.id}`]) assert.doesNotMatch((await (path.startsWith("/admin") ? owner : meera).get(path)).text, /1970/);
  // One email the next day, from 10 in the morning where they are, and never twice.
  app.db.sql(`UPDATE tags SET time_zone = 'Asia/Kolkata' WHERE id = '${z}'`);
  const istDay = Math.floor((Date.now() + 5.5 * 3_600_000) / DAY) * DAY - 5.5 * 3_600_000;
  const sinceTen = Date.now() - istDay >= 10 * 3_600_000;
  app.db.sql(`UPDATE tags SET activated_at = ${Date.now() - 5 * 3_600_000} WHERE id = '${z}'`);
  await app.hourly();
  assert.equal(mails().length, 1, "not within hours of setting it up");
  app.db.sql(`UPDATE tags SET activated_at = ${istDay - 12 * 3_600_000} WHERE id = '${z}'`);
  await app.hourly();
  await app.hourly();
  assert.equal(mails().length, sinceTen ? 2 : 1);
  if (sinceTen) {
    assert.match(mails()[1].subject, /one step left/);
    assert.match(mails()[1].text, new RegExp(`Pay once[\\s\\S]*₹99[\\s\\S]*/dashboard/${z}/pay`));
  }
  const { orderId } = JSON.parse((await meera.post(`/dashboard/${z}/pay/order`)).text);
  await app.webhook(app.pay(orderId));
  assert.match(await app.scan(z), /Call owner/);

  // Editing keeps the choice, and months still have their 7 extra days.
  assert.match((await owner.get(`/admin/batches/${three.id}`)).text, /value="3d" selected/);
  const months = await batch({ ...terms(0), free_months: "1" });
  await meera.post(`/activate/${months.stickers[0]}`, details({ terms: "1:9900:INR" }));
  assert.equal(until(months.stickers[0]).x, 7);
  assert.equal((await owner.post("/admin/batches", { name: "Bad", theme: "lime", quantity: "1", ...terms(8) })).status, 400);
  assert.equal((await owner.post("/admin/batches", { name: "Bad", theme: "lime", quantity: "1", ...terms(0), keep_price: "" })).status, 400);

  // The same choice when giving to a partner, with commission.
  const stock = await batch({ channel: "stock" });
  const n = app.db.query(`SELECT serial AS n FROM tags WHERE id = '${stock.stickers[0]}'`)[0].n;
  const partner = (await owner.post("/admin/partners", { name: "Day Shop", kind: "shop" })).to.match(/p_\w+/)[0];
  assert.equal((await owner.post("/admin/partners/give", { partner, from: String(n), deal: "free", ...terms(2), commission: "10", commission_unit: "percent" })).status, 302);
  assert.match((await owner.get(`/admin/partners/${partner}`)).text, /Free for 2 days, commission ₹10/);
  assert.match(await app.scan(stock.stickers[0]), /Free for 2 days/);
});

test("always free through a partner: no price, no commission, and the customer is never asked to pay", async () => {
  const { stickers } = await batch({ channel: "stock" });
  const n = app.db.query(`SELECT serial AS n FROM tags WHERE id = '${stickers[0]}'`)[0].n;
  const partner = (await owner.post("/admin/partners", { name: "Free Giver", kind: "other" })).to.match(/p_\w+/)[0];
  // The price and commission boxes are switched off, so the browser sends neither.
  assert.equal((await owner.post("/admin/partners/give", { partner, from: String(n), deal: "free", free_months: "0" })).status, 302);
  assert.match((await owner.get(`/admin/partners/${partner}`)).text, /Always free/);
  assert.doesNotMatch(await app.scan(stickers[0]), /₹|Pay /);
  const asha = await app.person("always-free@example.com");
  assert.doesNotMatch((await asha.get(`/activate/${stickers[0]}`)).text, /₹/);
  assert.match((await asha.post(`/activate/${stickers[0]}`, details())).to, /activated=1/);
  assert.match(await app.scan(stickers[0]), /Call owner/);
  assert.doesNotMatch((await asha.get(`/dashboard/${stickers[0]}`)).text, /₹/);
});
