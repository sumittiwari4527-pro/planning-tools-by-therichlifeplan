// The backup email when a notification was accepted but nobody replied. Run: npm test
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { makePhone, startApp } from "./helpers.mjs";

let app;
before(async () => (app = await startApp({ ALERT_EMAIL_SECONDS: "2" })));
after(() => app?.stop());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("no reply soon after the notification: one email too. A quick reply: none", async () => {
  const owner = await app.person("owner@example.com");
  const made = await owner.post("/admin/batches", { name: "Test", quantity: "1", theme: "lime", channel: "website" });
  const id = (await owner.get(`/admin/batches/${made.to.split("/").pop().split("?")[0]}/stickers.csv`)).text.trim().split("\n")[1].split(",")[0];
  const me = await app.person("driver@example.com");
  await me.post(`/activate/${id}`, { vehicle_no: "DL01AB1234", phone: "+919811112222", show_call: "1" });
  const phone = makePhone("quiet");
  await me.json(`/dashboard/${id}/alerts/device`, phone.subscription);
  const ask = (reason) => app.alert("", { tag: id, reason, plate: "1234" });
  const mails = () => app.emails.filter((e) => e.to[0] === "driver@example.com");

  const first = await ask("move");
  assert.equal(first.state, "waiting", "the person who scanned doesn't wait for this");
  assert.equal(mails().length, 0);
  await sleep(4000);
  assert.deepEqual(mails().map((m) => m.subject), ["DL01AB1234: Please move your car"]);

  await ask("lights");
  await app.answer(phone.open(app.pushes.at(-1)).url.split("/").pop(), { reply: "coming5" });
  await sleep(4000);
  assert.equal(mails().length, 1, "already answered");

  app.db.sql(`UPDATE alerts SET created_at = created_at - 240000 WHERE id = '${first.id}'`);
  const shown = phone.open(app.pushes.at(-2)).tag;
  await app.alert(`/${first.id}/remind`, {});
  assert.notEqual(phone.open(app.pushes.at(-1)).tag, shown, "a reminder is a new notification, so it makes a sound");

  await me.post(`/dashboard/${id}/alerts`, { push: "1" });
  const before = mails().length;
  await ask("danger");
  await sleep(4000);
  assert.equal(mails().length, before, "email unticked");
});
