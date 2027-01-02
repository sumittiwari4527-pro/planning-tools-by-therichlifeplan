// "Ask owner to move car" alerts, from the scan to the owner's reply. Run: npm test
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BASE, makePhone, startApp } from "./helpers.mjs";

let app, owner, n = 0;
before(async () => {
  app = await startApp();
  owner = await app.person("owner@example.com");
});
after(() => app?.stop());

const MIN = 60_000;
const DAY = 1440 * MIN;
const PHONE = "+919811112222";
/** Someone with an active sticker. */
const driver = async (extra = {}, place, form = {}) => {
  const email = `driver${++n}@example.com`;
  const made = await owner.post("/admin/batches", { name: "Test", quantity: "1", theme: "lime", channel: "website", ...form });
  const id = (await owner.get(`/admin/batches/${made.to.split("/").pop().split("?")[0]}/stickers.csv`)).text.trim().split("\n")[1].split(",")[0];
  const me = await app.person(email, place);
  const done = await me.post(`/activate/${id}`, { vehicle_no: "DL 01 AB 1234", phone: PHONE, show_call: "1", whatsapp_enabled: "1", ...extra });
  assert.equal(done.status, 302, done.text.slice(0, 200));
  return { id, me, email, settings: `/dashboard/${id}/alerts` };
};
const last = (list) => list[list.length - 1];
const keyIn = (text) => text.match(/\/alert\/([\w-]{22})/)[1];
/** A driver with phone notifications who has confirmed a test. */
const ready = async (...args) => {
  const d = await driver(...args);
  d.phone = makePhone(`phone${n}`);
  assert.equal((await d.me.json(`${d.settings}/device`, d.phone.subscription)).status, 200);
  await d.me.post(`${d.settings}/test`, {});
  await app.answer(keyIn(d.phone.open(last(app.pushes)).url), { reply: "ok" });
  return d;
};
const ask = (d, extra = {}) => app.alert("", { tag: d.id, reason: "move", plate: "1234", ...extra });
const ago = (alertId, ms) => app.db.sql(`UPDATE alerts SET created_at = created_at - ${ms}, replied_at = replied_at - ${ms} WHERE id = '${alertId}'`);

test("nothing changes for stickers until the owner turns alerts on", async () => {
  const d = await driver();
  const page = await app.scan(d.id);
  assert.match(page, /Please contact the owner[\s\S]*DL 01 AB 1234[\s\S]*tel:\+919811112222/);
  assert.doesNotMatch(page, /Ask owner to move car/);
  assert.equal((await ask(d)).status, 404);
  assert.match((await d.me.get(`/dashboard/${d.id}`)).text, /Set up alerts/);
});

test("the number is hidden only after a test alert has reached the owner", async () => {
  const d = await driver();
  const phone = makePhone("first");
  assert.equal((await d.me.json(`${d.settings}/device`, phone.subscription)).status, 200);
  assert.match(await app.scan(d.id), /Ask owner to move car[\s\S]*tel:\+919811112222/, "not tested yet: still reachable by phone");
  assert.match((await d.me.post(`${d.settings}/test`, {})).to, /sent=1/);
  const message = phone.open(last(app.pushes));
  assert.match(message.title, /test alert/i);
  const key = keyIn(message.url);
  assert.match((await app.answer(key)).text, /It works/, "opening the link alone confirms nothing");
  assert.match(await app.scan(d.id), /9811112222/);
  await app.answer(key, { reply: "ok" });
  const page = await app.scan(d.id);
  assert.match(page, /Ask owner to move car/);
  assert.doesNotMatch(page, /9811112222/, "not in the page's code either");
  assert.doesNotMatch(page, /1234/, "the digits people must type aren't given away");
  assert.match(page, /DL 01 AB ••••/);
  await d.me.post(d.settings, { push: "1", privacy: "everyone" });
  assert.match(await app.scan(d.id), /9811112222/);
});

test("scan, alert, reply, thanks", async () => {
  const d = await ready();
  assert.equal((await ask(d, { plate: "9999" })).status, 422);
  assert.equal((await ask(d, { reason: "you idiot" })).status, 400, "only fixed reasons");
  const sent = await ask(d);
  assert.deepEqual([sent.status, sent.state, sent.call], [200, "waiting", null]);
  const message = d.phone.open(last(app.pushes));
  assert.deepEqual([message.title, message.body], ["Please move your car", "DL 01 AB 1234: Someone at your car needs you to move it."]);
  assert.equal(app.emails.filter((e) => e.to[0] === d.email).length, 0, "no email when the phone took it");
  const key = keyIn(message.url);
  assert.notEqual(key, sent.id, "the person who scanned can't answer for the owner");
  assert.equal((await app.answer(sent.id, { reply: "coming5" })).status, 410);

  const again = await ask(d);
  assert.deepEqual([again.id, again.joined], [sent.id, true], "a second person sees the same alert");
  assert.equal((await app.alert(`/${sent.id}/remind`, {})).status, 409, "too early for a reminder");
  assert.equal((await app.alert(`/${sent.id}/thanks`, {})).thanked, false, "nothing to thank for yet");

  assert.match((await app.answer(key)).text, /Someone needs you to move your car/);
  await app.answer(key, { reply: "coming5" });
  const seen = await app.alert(`/${sent.id}`);
  assert.deepEqual([seen.state, seen.reply], ["replied", "Coming in 5 minutes"]);
  assert.ok(seen.remindIn > 4 * MIN && seen.remindIn <= 5 * MIN);
  const before = app.pushes.length;
  assert.equal((await app.alert(`/${sent.id}/thanks`, {})).thanked, true);
  await app.alert(`/${sent.id}/thanks`, {});
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(app.pushes.length, before + 1, "the owner is thanked once");
  assert.match((await d.me.get(d.settings)).text, /Move car[\s\S]*Coming in 5 minutes/);
});

test("two people at once make one alert", async () => {
  const d = await ready();
  const before = app.pushes.length;
  const all = await Promise.all([1, 2, 3, 4].map(() => ask(d)));
  assert.equal(new Set(all.map((a) => a.id)).size, 1);
  assert.equal(app.pushes.length, before + 1);
});

test("a new alert goes out after it's sorted, or for a different problem", async () => {
  const d = await ready();
  const count = () => app.pushes.length;
  const first = await ask(d);
  let before = count();
  const towed = await ask(d, { reason: "danger" });
  assert.notEqual(towed.id, first.id);
  assert.equal(count(), before + 1, "towing is never hidden behind an earlier alert");
  assert.match(d.phone.open(last(app.pushes)).title, /towed/);

  app.db.sql(`UPDATE alerts SET reply = 'coming5', replied_at = ${Date.now()} WHERE id = '${first.id}'`);
  assert.equal((await ask(d)).id, first.id, "answered but not sorted: the same reply still helps");
  await app.alert(`/${first.id}/thanks`, {});
  await new Promise((r) => setTimeout(r, 500));
  before = count();
  const next = await ask(d);
  assert.deepEqual([next.state, next.joined, next.id === first.id], ["waiting", false, false]);
  assert.equal(count(), before + 1, "the owner thought it was over, so they're told");
});

test("no reply: one reminder that also goes by email, and Call only if the owner chose it", async () => {
  const d = await ready();
  const first = await ask(d);
  ago(first.id, 4 * MIN);
  const waiting = await app.alert(`/${first.id}`);
  assert.deepEqual([waiting.remindIn, waiting.call], [0, null], "alerts only: the number stays hidden");
  await d.me.post(d.settings, { push: "1", email: "1", privacy: "no_reply" });
  assert.doesNotMatch(await app.scan(d.id), /9811112222/);
  assert.equal((await app.alert(`/${first.id}`)).call, PHONE);
  const reminded = await app.alert(`/${first.id}/remind`, {});
  assert.deepEqual([reminded.status, reminded.reminded, reminded.remindIn], [200, true, null]);
  assert.match(last(app.emails).subject, /^Reminder: DL 01 AB 1234/);
  assert.match(d.phone.open(last(app.pushes)).title, /^Reminder/);
  assert.equal((await app.alert(`/${first.id}/remind`, {})).status, 409, "only one");
});

test("email takes over when the phone can't be reached, and a dead phone is forgotten", async () => {
  const d = await driver();
  await d.me.json(`${d.settings}/device`, makePhone(`gone${n}`).subscription);
  const sent = await ask(d);
  assert.equal(sent.state, "waiting");
  const mail = last(app.emails);
  assert.deepEqual([mail.to, mail.subject], [[d.email], "DL 01 AB 1234: Please move your car"]);
  await app.answer(keyIn(mail.text), { reply: "cant" });
  assert.equal((await app.alert(`/${sent.id}`)).reply, "Can't come right now");
  assert.equal(app.db.query(`SELECT COUNT(*) AS n FROM push_devices WHERE endpoint LIKE '%gone${n}'`)[0].n, 0);
  app.mail.down = true;
  ago(sent.id, 10 * MIN);
  const failed = await ask(d);
  app.mail.down = false;
  assert.deepEqual([failed.state, failed.call], ["failed", PHONE], "told honestly, and can call");
  assert.equal((await ask(d)).state, "waiting", "a failed alert doesn't block the next try");
});

test("WhatsApp: only after that number confirms, within the monthly cap, and STOP works", async () => {
  const d = await ready();
  assert.match((await d.me.post(d.settings, { push: "1", whatsapp: "1", whatsapp_shown: "+910000000000" })).to, /number=1/, "permission is for the number they saw");
  await d.me.post(d.settings, { push: "1", email: "1", whatsapp: "1", whatsapp_shown: PHONE, privacy: "nobody" });
  const proof = app.db.query(`SELECT granted, address, wording FROM alert_consents WHERE tag_id = '${d.id}'`);
  assert.equal(proof.length, 1);
  assert.match(proof[0].wording, /\+919811112222[\s\S]*STOP/);
  let before = app.whatsapps.length;
  const a1 = await ask(d);
  assert.equal(app.whatsapps.length, before, "an unconfirmed number gets no alerts");

  await d.me.post(`${d.settings}/test`, {});
  const test = last(app.whatsapps);
  assert.equal(test.to, "919811112222");
  assert.equal(test.template.name, "vehicle_alert");
  const press = (m, i, from = "919811112222") => ({ messages: [{ from, type: "button", context: { id: m.id }, button: { payload: m.template.components[i + 1].parameters[0].payload, text: "x" } }] });
  assert.equal(await app.fromWhatsApp(press(test, 0), "wrong"), 401);
  await app.fromWhatsApp(press(test, 0, "919999999999"));
  assert.match((await d.me.get(d.settings)).text, /Not confirmed yet/, "someone else's phone can't confirm it");
  await app.fromWhatsApp(press(test, 0));
  assert.match((await d.me.get(d.settings)).text, /1 of 10 used/);

  ago(a1.id, 10 * MIN);
  const a2 = await ask(d, { reason: "danger" });
  const real = last(app.whatsapps);
  assert.deepEqual(real.template.components[0].parameters.map((p) => p.text), ["there", "DL 01 AB 1234", "Your car is being towed or is damaged"]);
  // Some webhooks carry the button's words instead of our payload.
  await app.fromWhatsApp({ messages: [{ from: "919811112222", type: "button", context: { id: real.id }, button: { payload: "Coming in 15 min", text: "Coming in 15 min" } }] });
  assert.equal((await app.alert(`/${a2.id}`)).reply, "Coming in 15 minutes");

  app.db.sql(`UPDATE alerts SET wa_sent = 9, created_at = created_at - ${10 * MIN} WHERE id = '${a2.id}'`);
  before = app.whatsapps.length;
  const a3 = await ask(d);
  assert.equal(a3.state, "waiting");
  assert.equal(app.whatsapps.length, before, "over the cap: push only");
  app.db.sql(`UPDATE alerts SET wa_sent = 0 WHERE tag_id = '${d.id}'`);
  app.db.sql(`UPDATE alert_settings SET whatsapp_until = ${Date.now() - DAY} WHERE tag_id = '${d.id}'`);
  ago(a3.id, 10 * MIN);
  await ask(d);
  assert.equal(app.whatsapps.length, before, "the included year has ended");

  await app.fromWhatsApp({ messages: [{ from: "919811112222", type: "text", text: { body: "Stop" } }] });
  assert.deepEqual(app.db.query(`SELECT whatsapp, push FROM alert_settings WHERE tag_id = '${d.id}'`), [{ whatsapp: 0, push: 1 }]);
  assert.equal(app.db.query(`SELECT granted FROM alert_consents WHERE tag_id = '${d.id}' ORDER BY id DESC LIMIT 1`)[0].granted, 0);
});

test("WhatsApp can't deliver: email instead", async () => {
  const d = await driver({ phone: "+919822223333" });
  await d.me.post(d.settings, { email: "1", start: "1" });
  await d.me.post(d.settings, { email: "1", whatsapp: "1", whatsapp_shown: "+919822223333" });
  app.db.sql(`UPDATE alert_settings SET whatsapp_verified = '+919822223333' WHERE tag_id = '${d.id}'`);
  await ask(d);
  const mine = () => app.emails.filter((e) => e.to[0] === d.email).length;
  assert.equal(mine(), 0);
  const failed = { statuses: [{ id: last(app.whatsapps).id, status: "failed" }] };
  await app.fromWhatsApp(failed);
  await app.fromWhatsApp(failed);
  assert.equal(mine(), 1);
  const hook = (t) => fetch(`${BASE}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=42`).then(async (r) => [r.status, await r.text()]);
  assert.deepEqual(await hook("test-verify"), [200, "42"]);
  assert.equal((await hook("nope"))[0], 403);
});

test("misuse: wrong plates, mute and report", async () => {
  const d = await ready();
  for (let i = 0; i < 10; i++) assert.equal((await ask(d, { plate: "000" + i })).status, 422);
  assert.equal((await ask(d)).status, 429, "no guessing");
  app.db.sql(`UPDATE alert_settings SET wrong_tries = 0 WHERE tag_id = '${d.id}'`);
  const a = await ask(d);
  await app.answer(keyIn(d.phone.open(last(app.pushes)).url), { report: "1" });
  assert.equal((await app.alert(`/${a.id}`)).state, "ended");
  ago(a.id, 10 * MIN);
  const before = app.pushes.length;
  assert.equal((await ask(d)).status, 409);
  assert.equal(app.pushes.length, before, "muted");
  await d.me.post(`${d.settings}/unmute`, {});
  assert.equal((await ask(d)).status, 200);
  assert.match((await owner.get("/admin/countries")).text, /Reported as misuse<\/span><b>1</);
});

test("only the owner changes settings, and a new owner starts fresh", async () => {
  const d = await ready();
  const other = await app.person("nosy@example.com");
  assert.equal((await other.get(d.settings)).status, 404);
  assert.equal((await other.post(`${d.settings}/test`, {})).status, 404);
  assert.equal((await d.me.post(d.settings, { email: "1" }, "https://evil.example")).status, 403);
  for (const endpoint of ["https://evil.example/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://169.254.169.254/"])
    assert.equal((await d.me.json(`${d.settings}/device`, { ...d.phone.subscription, endpoint })).status, 400, endpoint);
  const a = await ask(d);
  const key = keyIn(d.phone.open(last(app.pushes)).url);
  const link = (await d.me.get(`/dashboard/${d.id}?transfer=1`)).text.match(/transfer\/\w{8}\?t=([\w-]+)/)[1];
  const buyer = await app.person(`buyer${n}@example.com`);
  await buyer.post(`/transfer/${d.id}`, { t: link });
  await buyer.post(`/activate/${d.id}`, { vehicle_no: "MH02ZZ9999", phone: "+919700000000", show_call: "1" });
  const page = await app.scan(d.id);
  assert.match(page, /9700000000/);
  assert.doesNotMatch(page, /Ask owner to move car/);
  assert.equal((await app.alert(`/${a.id}`)).status, 404);
  assert.equal((await app.answer(key, { reply: "coming5" })).status, 410, "the old owner can't answer any more");
  assert.doesNotMatch((await buyer.get(d.settings)).text, /Recent alerts/);
});

test("turning every option off brings the contact buttons back", async () => {
  const d = await ready();
  assert.doesNotMatch(await app.scan(d.id), /9811112222/);
  assert.match((await d.me.post(d.settings, { privacy: "nobody" })).to, /off=1/);
  assert.match(await app.scan(d.id), /Please contact the owner[\s\S]*9811112222/);
});

test("countries: off means no new sign-ups, and people who have alerts keep them", async () => {
  const d = await ready({}, "US|America/New_York").catch(() => null);
  assert.equal(d, null, "off outside India to start with");
  const inIndia = await ready();
  const saved = { country: "IN", currency: "INR", on_digital: "1", price_digital: "99", on_physical: "1", price_physical: "399", alerts_shown: "1", whatsapp_year: "49" };
  await owner.post("/admin/countries", saved);
  const late = await driver();
  assert.equal((await late.me.get(late.settings)).status, 404);
  assert.doesNotMatch((await late.me.get(`/dashboard/${late.id}`)).text, /Set up alerts/);
  assert.equal((await ask(inIndia)).status, 200);
  await owner.post("/admin/countries", { ...saved, alerts: "1", whatsapp_alerts: "1" });
  assert.equal((await late.me.get(late.settings)).status, 200);
});

test("free stickers: no WhatsApp until paid, and alerts pause with everything else", async () => {
  const d = await ready({ terms: "1:9900:INR" }, undefined, { channel: "free", free_months: "1", keep_price: "99", keep_currency: "INR" });
  assert.match((await d.me.get(d.settings)).text, /once this sticker is paid for/);
  await d.me.post(d.settings, { push: "1", whatsapp: "1", whatsapp_shown: PHONE });
  assert.equal(app.db.query(`SELECT whatsapp FROM alert_settings WHERE tag_id = '${d.id}'`)[0].whatsapp, 0);
  app.db.sql(`UPDATE tags SET free_until = ${Date.now() - 30 * DAY} WHERE id = '${d.id}'`);
  assert.match(await app.scan(d.id), /Contact options are paused/);
  assert.equal((await ask(d)).status, 404);
});

/** A driver whose WhatsApp works, with the year ending in some days. */
const onWhatsApp = async (phone, days) => {
  const d = await ready({ phone });
  await d.me.post(d.settings, { push: "1", whatsapp: "1", whatsapp_shown: phone, privacy: "nobody" });
  app.db.sql(`UPDATE alert_settings SET whatsapp_verified = '${phone}', whatsapp_until = ${Date.now() + days * DAY} WHERE tag_id = '${d.id}'`);
  d.until = () => app.db.query(`SELECT whatsapp_until AS n FROM alert_settings WHERE tag_id = '${d.id}'`)[0].n;
  return d;
};

test("renewal: offered near the end, adds exactly one year per payment, and is refundable", async () => {
  const d = await onWhatsApp("+919833334444", 60);
  const renew = `${d.settings}/renew`;
  assert.doesNotMatch((await d.me.get(d.settings)).text, /Renew WhatsApp/);
  assert.equal((await d.me.post(`${renew}/order`)).status, 409, "too early");
  app.db.sql(`UPDATE alert_settings SET whatsapp_until = ${Date.now() + 10 * DAY} WHERE tag_id = '${d.id}'`);
  const before = d.until();
  assert.match((await d.me.get(d.settings)).text, /₹49 a year, only if I choose to renew[\s\S]*Renew WhatsApp for ₹49 a year/);
  assert.match((await d.me.get(renew)).text, /adds 1 year after that date[\s\S]*Nothing is charged automatically[\s\S]*stay free/);

  const order = JSON.parse((await d.me.post(`${renew}/order`)).text);
  assert.equal(order.amount, 4900);
  assert.equal(JSON.parse((await d.me.post(`${renew}/order`)).text).orderId, order.orderId, "same order when opened twice");
  const nosy = await app.person("nosy2@example.com");
  assert.equal((await nosy.post(`${renew}/order`)).status, 401);
  const proof = app.pay(order.orderId);
  const other = await onWhatsApp("+919833335555", 10);
  assert.equal((await other.me.post(`${other.settings}/renew/confirm`, proof)).status, 400, "someone else's payment");
  assert.match((await d.me.post(`${renew}/confirm`, proof)).to, /renewed=1/);
  assert.equal(await app.webhook(proof), 200);
  await d.me.post(`${renew}/confirm`, proof);
  assert.equal(d.until(), before + 365 * DAY, "early payment loses no days, and counts once");
  assert.equal((await d.me.post(`${renew}/order`)).status, 409);
  assert.match((await owner.get("/admin")).text, /₹49<\/b> from WhatsApp renewals/);

  app.refund(proof);
  await app.hourly();
  await app.hourly();
  assert.equal(d.until(), before, "a refund takes back that year, once");
  assert.match(await app.scan(d.id), /Ask owner to move car/, "the sticker itself isn't affected");
  assert.match((await owner.get("/admin/orders")).text, /WhatsApp year for sticker/);
});

test("renewal after the year ended starts today, even if the tab was closed", async () => {
  const d = await onWhatsApp("+919833336666", -40);
  await d.me.post(d.settings, { push: "1", whatsapp: "1", whatsapp_shown: "+919833336666", privacy: "nobody" });
  assert.equal(app.db.query(`SELECT whatsapp FROM alert_settings WHERE tag_id = '${d.id}'`)[0].whatsapp, 1, "saving other settings doesn't untick it");
  const { orderId } = JSON.parse((await d.me.post(`${d.settings}/renew/order`)).text);
  assert.equal(await app.webhook(app.pay(orderId)), 200);
  assert.ok(Math.abs(d.until() - Date.now() - 365 * DAY) < MIN);
  const before = app.whatsapps.length;
  await ask(d);
  assert.equal(app.whatsapps.length, before + 1);
});

test("ended: renewal emails once each, email alerts stay free, and nothing after paying", async () => {
  const soon = await onWhatsApp("+919833337777", 10);
  const ended = await onWhatsApp("+919833338888", -1);
  const mine = (d) => app.emails.filter((e) => e.to[0] === d.email);
  await app.hourly();
  await app.hourly();
  assert.match(mine(soon)[0].subject, /WhatsApp alerts end on/);
  assert.match(mine(ended)[0].subject, /WhatsApp alerts have ended/);
  assert.match(mine(ended)[0].text, /₹49[\s\S]*alerts\/renew[\s\S]*Nothing is charged automatically/);
  assert.deepEqual([mine(soon).length, mine(ended).length], [1, 1]);

  // Only WhatsApp was ticked: once it ends, they must still hear about their car.
  app.db.sql(`UPDATE alert_settings SET push = 0, email = 0 WHERE tag_id = '${ended.id}'`);
  assert.equal((await ask(ended)).state, "waiting");
  assert.match(last(app.emails).subject, /Please move your car/);
});

test("renewal price: set per country, and 0 means not sold", async () => {
  const d = await onWhatsApp("+919833339999", 5);
  const saved = { country: "IN", currency: "INR", on_digital: "1", price_digital: "99", on_physical: "1", price_physical: "399", alerts_shown: "1", alerts: "1", whatsapp_alerts: "1" };
  await owner.post("/admin/countries", { ...saved, whatsapp_year: "0" });
  assert.doesNotMatch((await d.me.get(d.settings)).text, /Renew WhatsApp|a year, only if/);
  assert.equal((await owner.post("/admin/countries", { ...saved, whatsapp_year: "0.5" })).status, 400);
  await owner.post("/admin/countries", { ...saved, whatsapp_year: "79" });
  assert.equal(JSON.parse((await d.me.post(`${d.settings}/renew/order`)).text).amount, 7900);
});

test("old alerts are deleted, and reminders leave emails free for alerts", async () => {
  const d = await ready();
  const a = await ask(d);
  app.db.sql(`UPDATE alerts SET created_at = ${Date.now() - 91 * DAY} WHERE id = '${a.id}'`);
  await app.hourly();
  assert.equal(app.db.query(`SELECT COUNT(*) AS n FROM alerts WHERE id = '${a.id}'`)[0].n, 0);
  app.db.sql(`UPDATE alert_settings SET push = 0, email = 1 WHERE tag_id = '${d.id}'; UPDATE alerts SET emails_sent = 95 WHERE id = (SELECT id FROM alerts LIMIT 1);`);
  assert.equal((await ask(d)).state, "failed", "never more than the email plan allows");
});

// Last, because it takes the alert tables away.
test("before the database update, everything else works and alerts stay hidden", async () => {
  const d = await driver();
  app.db.sql(`DROP TABLE whatsapp_reminders; DROP TABLE whatsapp_payments; DROP TABLE alerts; DROP TABLE push_devices; DROP TABLE alert_settings; DROP TABLE alert_consents; ALTER TABLE markets DROP COLUMN alerts; ALTER TABLE markets DROP COLUMN whatsapp_alerts; ALTER TABLE markets DROP COLUMN whatsapp_year;`);
  assert.match(await app.scan(d.id), /Please contact the owner[\s\S]*9811112222/);
  const page = await d.me.get(`/dashboard/${d.id}`);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /Set up alerts/);
  assert.equal((await d.me.get(d.settings)).status, 404);
  assert.equal((await owner.get("/admin/countries")).status, 200);
  assert.equal((await owner.post("/admin/countries", { country: "IN", currency: "INR", on_digital: "1", price_digital: "99" })).status, 302);
  for (const page of ["/admin", "/admin/orders"]) assert.equal((await owner.get(page)).status, 200, page);
  const order = app.pay(app.order(9900, "INR", { unitPrice: "9900", country: "IN" }));
  assert.equal(await app.webhook(order), 200);
  assert.match(await app.hourly(), /ok|ran/i);
});
