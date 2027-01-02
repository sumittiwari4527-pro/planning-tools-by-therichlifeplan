import { html, raw } from "hono/html";
import { shell, flashBox } from "./account-views";
import { anyOn, isMuted, isReason, isReply, plateTail, reasonLabel, REASONS, REPLIES, whatsappNumber, whatsappWording, WHATSAPP_PER_MONTH, type Alert, type AlertSettings } from "./alert-rules";
import type { WhatsAppState } from "./alert-send";
import type { Tag, TagDetails, User } from "./db";
import { zone } from "./free-period";

// ---------------------------------------------------------------- scan page

const REASON_ICON = {
  move: `<path d="M5 11l1.6-4.4A2 2 0 0 1 8.5 5.3h7a2 2 0 0 1 1.9 1.3L19 11"/><path d="M3 17v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4z"/><path d="M5.5 17v2M18.5 17v2M7 14h.01M17 14h.01"/>`,
  lights: `<path d="M13 5a7 7 0 0 1 0 14c-1.5-4-1.5-10 0-14z"/><path d="M9 7H3M8.5 12H2M9 17H3"/>`,
  danger: `<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>`,
};
const icon = (paths: string) => raw(`<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none">${paths}</svg>`);

/** The alert steps on a scan page. The phone moves between them without loading a new page. */
export const alertSteps = (tag: Pick<TagDetails, "vehicle_no">) => {
  const digits = /^\d+$/.test(plateTail(tag.vehicle_no));
  const ask = `last ${plateTail(tag.vehicle_no).length} ${digits ? "digits" : "letters or numbers"}`;
  return html`<noscript><div class="box note">To alert the owner, turn on JavaScript or open this page in another browser.</div></noscript>
    <section class="step" id="s-pick">
      <h2>What's the problem?</h2>
      ${(Object.keys(REASONS) as (keyof typeof REASONS)[]).map(
        (r) => html`<button class="btn ${r === "move" ? "btn-green" : "btn-line"} pick" type="button" data-reason="${r}">${icon(REASON_ICON[r])}<span>${REASONS[r].button}</span></button>`
      )}
      <p class="note" style="margin:0">No app or sign-in. The owner won't see who you are.</p>
    </section>
    <form class="step" id="s-plate" hidden>
      <h2>Enter the ${ask} of the number plate</h2>
      <p class="note" style="margin:0;font-size:15px">This shows the owner you're really next to the car.</p>
      <label class="field">${ask[0].toUpperCase() + ask.slice(1)}<input class="plate-in" type="text" name="plate" ${raw(digits ? 'inputmode="numeric"' : 'autocapitalize="characters"')} autocomplete="off" maxlength="12" required /></label>
      <p class="flash err" id="plate-err" role="alert" hidden></p>
      <button class="btn btn-green" type="submit">Alert the owner</button>
      <button class="btn btn-plain" type="button" id="back">Back</button>
    </form>
    <section class="step" id="s-wait" aria-live="polite" hidden>
      <div class="box split-row"><span class="note" style="font-size:15px">Alert sent</span><b id="sent-at"></b></div>
      <div class="box split-row" id="left-box"><span class="note" style="font-size:15px">Waiting for a reply</span><b class="clock" id="left"></b></div>
      <p class="note" style="margin:0" id="wait-note"></p>
      <button class="btn btn-green" type="button" id="remind" hidden>Send a reminder</button>
      <button class="btn btn-navy" type="button" id="thank" hidden>Sorted, thank the owner</button>
      <a class="btn btn-line" id="late-call" data-action="call" hidden>Call owner</a>
      <p class="note" style="margin:0" id="call-note" hidden>Calling uses your own phone, so you'll see each other's numbers.</p>
      <button class="btn btn-line" type="button" id="check" hidden>Check for a reply</button>
      <p class="flash err" id="wait-err" role="alert" hidden></p>
    </section>`;
};

export const alertStepsStyle = raw(`<style>
[hidden]{display:none!important}.step{display:grid;gap:12px}.step h2{font-size:18px;line-height:1.3;margin-top:4px}.pick{justify-content:flex-start;text-align:left;min-height:58px}
.plate-in{height:66px;text-align:center;font-size:30px!important;font-weight:800;letter-spacing:.2em;border:2px solid var(--green-dark)!important}.btn-plain{background:none;color:var(--green-dark);padding:10px}
.split-row{display:flex;justify-content:space-between;align-items:center;gap:12px}.clock{font-size:26px;font-variant-numeric:tabular-nums}.hero.good{background:#007a45}.hero.good p,.hero.good .kicker{color:#e6f9ef}.hero.good .logo{background:#fff;color:#007a45}
.step .btn{font-family:inherit}.step .btn-green{background:#007a45}</style>`);

export const alertStepsScript = (tagId: string, demo: boolean) => raw(`<script>
(function () {
  var TAG = ${JSON.stringify(tagId)}, DEMO = ${demo}, KEY = "alert:" + TAG;
  var $ = function (id) { return document.getElementById(id); };
  var h = $("h"), sub = $("sub"), hero = $("hero"), first = [h.textContent, sub.textContent];
  var reason = "", id = "", last = null, readAt = 0, startedAt = 0, timer = 0, busy = false, joined = false;
  var show = function (name) { ["pick", "plate", "wait"].forEach(function (s) { $("s-" + s).hidden = s !== name; }); };
  var say = function (title, text, good) { h.textContent = title; sub.textContent = text; hero.classList.toggle("good", !!good); };
  var err = function (where, text) { $(where).textContent = text || ""; $(where).hidden = !text; };
  var remember = function (v) { try { v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY); } catch (e) {} };
  var clock = function (ago) { return new Date(Date.now() - ago).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); };

  var demoAt = 0, demoRemindAt = 0;
  var api = function (path, body) {
    if (DEMO) {
      if (body && path === "") demoAt = Date.now();
      var ago = Date.now() - demoAt, done = ago > 6000;
      return Promise.resolve({ ok: true, body: { id: "demo", state: done ? "replied" : "waiting", reply: done ? "Coming in 5 minutes" : null, sentAgo: ago, remindIn: done ? null : 180000 - ago, thanked: path === "/demo/thanks" } });
    }
    return fetch("/api/alerts" + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {})
      .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, status: r.status, body: b }; }); });
  };
  var OFFLINE = "That didn't go through. Check your internet and try again.";

  var tick = function () {
    if (!last) return;
    var left = last.remindIn === null ? null : last.remindIn - (Date.now() - readAt);
    var waiting = last.state === "waiting";
    $("left-box").hidden = !waiting || left === null || left <= 0;
    if (left > 0) $("left").textContent = Math.floor(left / 60000) + ":" + ("0" + Math.floor(left / 1000) % 60).slice(-2);
    $("remind").hidden = left === null || left > 0;
    if (waiting && left !== null && left <= 0) say("No reply yet", "The owner may not have seen the alert.");
  };
  var draw = function (s) {
    last = s; readAt = Date.now();
    if (s.joined) joined = true; // Only the first answer says so.
    show("wait"); err("wait-err");
    $("sent-at").textContent = clock(s.sentAgo);
    var replied = s.state === "replied", over = s.state === "ended" || s.state === "failed";
    $("thank").hidden = !replied || s.thanked;
    $("late-call").hidden = $("call-note").hidden = !s.call;
    if (s.call) $("late-call").href = "tel:" + s.call;
    $("wait-note").textContent = replied ? (s.thanked ? "We told the owner. You can close this page." : "") : over ? "" : s.reminded ? "We sent a reminder too. Keep this page open." : "Keep this page open. The owner's reply will show here.";
    if (replied) say(s.reply, (joined ? "Someone else asked about this a moment ago. The owner replied at " : "The owner replied at ") + clock(s.repliedAgo || 0) + ".", true);
    else if (s.state === "failed") { say("We couldn't reach the owner", s.call ? "Their alerts aren't working right now. You can call instead." : "Their alerts aren't working right now."); remember(""); }
    else if (s.state === "ended") { say("This alert has ended", "The owner has closed it, or it's too old to answer."); remember(""); }
    else say(s.reminded ? "Reminder sent" : joined ? "The owner was just alerted" : "Alert sent", joined ? "Someone else told them a moment ago. You'll see the reply too." : "We've told the owner.");
    tick();
  };
  var plan = function () {
    clearTimeout(timer);
    if (!id || document.hidden || !last || last.state === "ended" || last.state === "failed" || last.thanked) return;
    var age = Date.now() - startedAt;
    $("check").hidden = age < 1200000;
    if (age < 1200000) timer = setTimeout(read, age < 240000 ? 4000 : 10000);
  };
  var read = function () {
    return api("/" + id).then(function (r) {
      if (r.ok) draw(r.body);
      else if (r.status === 404) { remember(""); id = ""; say(first[0], first[1]); show("pick"); }
    }).catch(function () {}).then(plan);
  };
  var act = function (path, where, done) {
    if (busy) return;
    busy = true;
    api(path, {}).then(function (r) { r.ok ? draw(r.body) : err(where, r.body.error || OFFLINE); }).catch(function () { err(where, OFFLINE); }).then(function () { busy = false; startedAt = Date.now(); plan(); });
  };

  document.querySelectorAll("[data-reason]").forEach(function (b) {
    b.addEventListener("click", function () {
      reason = b.dataset.reason;
      say(b.textContent.trim(), ${JSON.stringify("One quick check first.")});
      err("plate-err"); show("plate"); $("s-plate").elements.plate.focus();
    });
  });
  $("back").addEventListener("click", function () { say(first[0], first[1]); show("pick"); });
  $("s-plate").addEventListener("submit", function (e) {
    e.preventDefault();
    if (busy) return;
    var go = e.target.querySelector("[type=submit]");
    busy = true; go.disabled = true; go.textContent = "Sending…"; err("plate-err");
    api("", { tag: TAG, reason: reason, plate: e.target.elements.plate.value }).then(function (r) {
      if (!r.ok) return err("plate-err", r.body.error || OFFLINE);
      id = r.body.id; startedAt = Date.now(); remember(id); draw(r.body); plan(); window.scrollTo(0, 0);
    }).catch(function () { err("plate-err", OFFLINE); }).then(function () { busy = false; go.disabled = false; go.textContent = "Alert the owner"; });
  });
  $("remind").addEventListener("click", function () { act("/" + id + "/remind", "wait-err"); });
  $("thank").addEventListener("click", function () { act("/" + id + "/thanks", "wait-err"); });
  $("check").addEventListener("click", function () { startedAt = Date.now(); read(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && id) read(); });
  setInterval(tick, 1000);
  // Came back or reloaded: pick up where they were.
  try { id = (!DEMO && sessionStorage.getItem(KEY)) || ""; } catch (e) {}
  if (id) { startedAt = Date.now(); read(); }
})();
</script>`);

// ---------------------------------------------------------------- the owner's reply (no sign-in)

const HEADLINE: Record<string, string> = { move: "Someone needs you to move your car" };

export const replyPage = (alert: Alert, tag: Tag, opts: { siteOrigin: string; hidden: boolean; done?: "reply" | "mute" | "report" | "test"; muted: boolean }) => {
  const at = new Date(alert.created_at).toLocaleTimeString("en-IN", { timeZone: zone(tag.time_zone), timeStyle: "short" });
  const plate = html`<div><span class="plate">${tag.vehicle_no}</span></div>`;
  const wrap = (title: string, body: unknown) => shell({ title, siteOrigin: opts.siteOrigin }, html`<div class="stack" style="max-width:480px;margin:0 auto">${plate}${body}</div>`);
  const url = `/alert/${alert.reply_key}`;

  if (alert.reason === "test") {
    const ok = opts.done === "test" || !!alert.reply;
    return wrap(ok ? "Alerts are working" : "Test alert", ok
      ? html`<h1>Alerts are working</h1><p>We can reach you about ${tag.vehicle_no}. ${opts.hidden ? "People who scan your sticker don't see your number." : "You chose to show your contact buttons to people who scan."}</p><a class="btn btn-main btn-big" href="/dashboard/${tag.id}/alerts">See alert settings</a>`
      : html`<h1>Your test alert is here</h1><p class="muted">Confirm it, so we know alerts reach you.</p><form method="post" action="${url}"><button class="btn btn-main btn-big" name="reply" value="ok">It works</button></form>`);
  }
  const chosen = isReply(alert.reply) ? REPLIES[alert.reply].text : "";
  const say = { reply: "Reply sent. They can see it now.", mute: "Alerts for this car are off for 1 hour.", report: "Thanks for telling us. This alert is closed, and alerts for this car are off for 1 hour.", test: "" };
  return wrap(
    "Reply",
    html`<h1>${isReason(alert.reason) ? HEADLINE[alert.reason] ?? REASONS[alert.reason].title : "Alert"}</h1>
      ${opts.done ? flashBox({ kind: "ok", text: say[opts.done] }) : ""}
      ${alert.reported_at
        ? html`<p class="muted">You reported this alert.</p>`
        : html`<p class="muted">Asked at ${at}.${chosen ? html` Your reply: <b>${chosen}</b>.` : " They're waiting for your reply."}${alert.thanked_at ? " They say it's sorted." : ""}</p>
          <form class="stack" style="gap:10px" method="post" action="${url}">
            ${Object.entries(REPLIES).map(([key, r], i) => html`<button class="btn ${i === 0 && !chosen ? "btn-main" : "btn-line"} btn-big" name="reply" value="${key}">${r.text}</button>`)}
          </form>
          <p class="muted">Replying doesn't share your number.</p>
          <div class="actions">
            ${opts.muted ? "" : html`<form method="post" action="${url}"><button class="btn btn-line" name="mute" value="1">Mute for 1 hour</button></form>`}
            <form method="post" action="${url}"><button class="btn btn-danger" name="report" value="1">Report misuse</button></form>
          </div>`}`
  );
};

// ---------------------------------------------------------------- settings in the account

const IPHONE_STEPS = html`<div class="stack" id="iphone" hidden style="gap:10px">
  <h3>On iPhone, add this site to your Home Screen first</h3>
  <ol style="margin:0;padding-left:22px;display:grid;gap:8px;font-size:15px">
    <li>Open this page in <b>Safari</b>.</li>
    <li>Tap <b>Share</b> ${raw(`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M7 11H5v10h14V11h-2"/></svg>`)}, then <b>Add to Home Screen</b> ${raw(`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" stroke-width="2" stroke-linecap="round" style="vertical-align:-3px"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>`)}.</li>
    <li>Open <b>Parking</b> from the new icon and sign in.</li>
    <li>Come back to this sticker's alerts and tap <b>Turn on</b>.</li>
  </ol>
  <p class="muted">Apple needs this for website notifications (iOS 16.4 or later). Or use email alerts, which need no setup.</p>
</div>`;

const pushScript = (tagId: string, key: string) => raw(`<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var btn = $("push-on"), state = $("push-state"), msg = $("push-msg");
  var say = function (t) { msg.textContent = t; msg.hidden = !t; };
  var b64 = function (s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", function (e) { if (e.data === "alert-answered") location.replace(location.pathname); });
  if (!btn) return;
  var save = function (sub) {
    var j = sub.toJSON();
    return fetch("/dashboard/${tagId}/alerts/device", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys, on: true }) })
      .then(function (r) { if (!r.ok) throw new Error("save"); });
  };
  if (!can) {
    btn.hidden = true;
    if (ios) $("iphone").hidden = false;
    else say("This browser can't show notifications. Open this page in Chrome, or use email alerts.");
    return;
  }
  navigator.serviceWorker.register("/push-sw.js").then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
    if (sub && btn.dataset.known.split(",").indexOf(sub.endpoint.slice(-24)) >= 0 && Notification.permission === "granted") { btn.hidden = true; if (state) state.textContent = "On for this phone. Free."; }
  }).catch(function () {});
  btn.addEventListener("click", function () {
    say(""); btn.disabled = true;
    Notification.requestPermission().then(function (p) {
      if (p !== "granted") throw new Error("denied");
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      var fresh = function () { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64("${key}") }); };
      // An old subscription made with another key has to go first.
      return fresh().catch(function () { return reg.pushManager.getSubscription().then(function (old) { return old ? old.unsubscribe() : null; }).then(fresh); });
    }).then(save).then(function () { location.replace("/dashboard/${tagId}/alerts?on=1"); }).catch(function (e) {
      btn.disabled = false;
      say(e.message === "denied" ? "Notifications are blocked for this site. Allow them in your browser's site settings, then tap the button again. Or use email alerts." : "That didn't work. Check your internet and try again, or use email alerts.");
    });
  });
})();
</script>`);

const WHY: Record<string, string> = {
  country: "Not available in your country yet.",
  paid: "Available once this sticker is paid for.",
  number: "Add your number with its country code, like +919876543210, in the sticker's details first.",
  month: `This month's ${WHATSAPP_PER_MONTH} alerts are used up. Your other alerts keep working.`,
};

export const alertsPage = (
  user: User,
  tag: Tag,
  p: { siteOrigin: string; settings: AlertSettings | null; devices: { endpoint: string }[]; recent: Alert[]; whatsapp: WhatsAppState; /** Price of another year, where it's sold. */ yearly?: string; renew: boolean; pushKey?: string; email: boolean; flash?: { kind: "ok" | "err"; text: string } }
) => {
  const s = p.settings;
  const on = anyOn(s);
  const tz = zone(tag.time_zone);
  const time = (ms: number) => new Date(ms).toLocaleString("en-IN", { timeZone: tz, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const known = p.devices.map((d) => d.endpoint.slice(-24)).join(",");
  const turnOn = (label: string, main: boolean) => html`<button class="btn ${main ? "btn-main btn-big" : "btn-line"}" type="button" id="push-on" data-known="${known}">${label}</button><p class="flash err" id="push-msg" role="alert" hidden></p>${IPHONE_STEPS}`;
  const number = whatsappNumber(tag);
  const waUsable = p.whatsapp.ok || ["unverified", "month", "ended"].includes(p.whatsapp.why ?? "");
  const check = (name: string, checked: unknown, title: string, text: unknown, disabled = false) =>
    html`<label class="check"><input type="checkbox" name="${name}" value="1" ${checked ? "checked" : ""} ${disabled ? "disabled" : ""} /><span><b>${title}</b><br /><span class="muted">${text}</span></span></label>`;
  const radio = (value: string, title: string, text: string) =>
    html`<label class="check"><input type="radio" name="privacy" value="${value}" ${s?.privacy === value ? "checked" : ""} style="width:20px;height:20px;margin:0;accent-color:var(--brand);flex:none" /><span><b>${title}</b><br /><span class="muted">${text}</span></span></label>`;

  const head = html`<nav class="crumbs" aria-label="Breadcrumb"><a href="/dashboard">My account</a><span aria-hidden="true">/</span><a href="/dashboard/${tag.id}">${tag.vehicle_no}</a><span aria-hidden="true">/</span><span>Alerts</span></nav>
    <div class="actions" style="align-items:center"><h1>Alerts</h1><span class="plate">${tag.vehicle_no}</span>${on ? html`<span class="pill ${isMuted(s!) ? "wait" : "on"}">${isMuted(s!) ? "Muted" : "On"}</span>` : html`<span class="pill off">Off</span>`}</div>
    ${flashBox(p.flash)}`;
  const page = (body: unknown) => shell({ title: "Alerts", siteOrigin: p.siteOrigin, user }, html`<link rel="manifest" href="/manifest.webmanifest" /><link rel="apple-touch-icon" href="/icon-192.png" /><meta name="apple-mobile-web-app-title" content="Parking" /><div class="stack" style="max-width:640px">${head}${body}</div>${p.pushKey ? pushScript(tag.id, p.pushKey) : ""}`);

  if (!on) {
    return page(html`<section class="card stack">
      <h2>Know when someone needs you at your car</h2>
      <p>People who scan your sticker can ask you to move your car, or tell you about lights left on, towing or damage. You reply with one tap, and your number can stay hidden.</p>
      ${p.pushKey ? turnOn("Turn on alerts", true) : ""}
      ${p.email ? html`<form method="post" action="/dashboard/${tag.id}/alerts"><input type="hidden" name="email" value="1" /><input type="hidden" name="start" value="1" /><button class="btn ${p.pushKey ? "btn-line" : "btn-main"} btn-big" type="submit">Use email alerts only</button></form>` : ""}
      ${p.pushKey ? html`<p class="muted">Your phone will ask to show notifications. Tap <b>Allow</b>.</p>` : ""}
    </section>`);
  }

  return page(html`
    ${isMuted(s!) ? html`<section class="card split" style="align-items:center"><p>Muted until ${time(s!.muted_until!)}. People who scan are told you're not taking alerts.</p><form method="post" action="/dashboard/${tag.id}/alerts/unmute"><button class="btn btn-line" type="submit">Unmute now</button></form></section>` : ""}
    <section class="card stack">
      <div><h2>${s!.tested_at ? "Test your alerts" : "One step left: test it"}</h2><p class="muted" style="margin-top:4px">${s!.tested_at ? `Last confirmed ${time(s!.tested_at)}.` : "Send yourself an alert and tap “It works”. After that, your number is hidden from people who scan. You can change that here."}</p></div>
      <form method="post" action="/dashboard/${tag.id}/alerts/test"><button class="btn ${s!.tested_at ? "btn-line" : "btn-main btn-big"}" type="submit">Send a test alert</button></form>
    </section>
    <form class="stack" method="post" action="/dashboard/${tag.id}/alerts">
      <section class="card stack">
        <h2>How we reach you</h2>
        <div class="stack" style="gap:10px">
          ${p.devices.length ? check("push", s!.push, "Phone notification", html`<span id="push-state">On for ${p.devices.length} phone${p.devices.length > 1 ? "s" : ""} or browser${p.devices.length > 1 ? "s" : ""}. Free.</span>`) : ""}
          ${p.pushKey ? html`<div class="stack" style="gap:10px">${turnOn(p.devices.length ? "Also turn on for this phone" : "Turn on phone notifications", false)}</div>` : ""}
          ${p.email ? check("email", s!.email, "Email", html`To ${user.email}, when your phone can't be reached or someone sends a reminder. Free.`) : ""}
          ${p.whatsapp.why === "setup"
            ? ""
            : waUsable
              ? html`${check("whatsapp", s!.whatsapp, "WhatsApp", whatsappWording(number, p.yearly))}
                <input type="hidden" name="whatsapp_shown" value="${number}" />
                ${p.whatsapp.why === "ended" ? html`<p class="muted"><b>Your WhatsApp year has ended.</b> Alerts still reach you by phone notification or email.</p>` : s!.whatsapp ? html`<p class="muted">${p.whatsapp.why === "unverified" ? html`<b>Not confirmed yet.</b> Send a test alert, then tap any reply in WhatsApp.` : html`${p.whatsapp.used} of ${WHATSAPP_PER_MONTH} used in the last 30 days.${s!.whatsapp_until ? ` On until ${new Date(s!.whatsapp_until).toLocaleDateString("en-IN", { timeZone: tz, dateStyle: "medium" })}.` : ""}`}${p.whatsapp.why === "month" ? ` ${WHY.month}` : ""}</p>` : ""}
                ${p.renew ? html`<div class="actions"><a class="btn ${p.whatsapp.why === "ended" ? "btn-main" : "btn-line"}" href="/dashboard/${tag.id}/alerts/renew">Renew WhatsApp for ${p.yearly} a year</a></div>` : ""}`
              : check("whatsapp", false, "WhatsApp", WHY[p.whatsapp.why ?? "country"], true)}
        </div>
      </section>
      <section class="card stack">
        <h2>Who can see your number?</h2>
        ${s!.tested_at
          ? html`<div class="stack" style="gap:10px">
              ${radio("nobody", "Nobody: alerts only", "Call, WhatsApp and Email buttons are hidden.")}
              ${radio("no_reply", "Show Call if I don't reply", tag.show_call && tag.phone ? "Appears 3 minutes after an alert, if you haven't replied." : "Turn on the Call button in the sticker's details to use this.")}
              ${radio("everyone", "Anyone who scans", "The buttons you turned on always show.")}
            </div>
            ${tag.emergency_enabled ? html`<p class="muted">Your emergency contact's number always shows.</p>` : ""}`
          : html`<p class="muted">For now, people who scan see the buttons you turned on. You can hide them once a test alert has reached you, so nobody is left without a way to contact you.</p>`}
      </section>
      <button class="btn btn-main btn-big" type="submit">Save changes</button>
      <p class="muted">To turn alerts off, untick every option and save. Your Call, WhatsApp and Email buttons then show again.</p>
    </form>
    <section class="card stack">
      <h2>Recent alerts</h2>
      ${p.recent.length
        ? html`<div class="list">${p.recent.map((a) => html`<div><span>${reasonLabel(a.reason)}<br /><span class="muted">${time(a.created_at)}</span></span><b style="text-align:right">${a.reported_at ? "Reported" : a.reply ? (isReply(a.reply) ? REPLIES[a.reply].text : "Confirmed") : a.failed ? "Couldn't be sent" : "No reply"}</b></div>`)}</div>`
        : html`<p class="muted">None yet. Alerts are deleted after 90 days.</p>`}
    </section>`);
};

/** On the sticker's own page. */
export const alertsCard = (tag: Tag, s: AlertSettings | null) =>
  html`<section class="card split" style="align-items:center"><div style="flex:1 1 240px"><h2>${anyOn(s) ? "Alerts are on" : "Get “move your car” alerts"}</h2><p class="muted" style="margin-top:4px">${anyOn(s) ? (s!.tested_at ? (s!.privacy === "everyone" ? "People who scan can alert you, and see your contact buttons." : "People who scan can alert you without seeing your number.") : "Send yourself a test to finish.") : "On your phone, with one-tap replies. Your number can stay hidden."}</p></div><a class="btn ${anyOn(s) && s!.tested_at ? "btn-line" : "btn-main"}" href="/dashboard/${tag.id}/alerts">${anyOn(s) ? (s!.tested_at ? "Alert settings" : "Finish setup") : "Set up alerts"}</a></section>`;

// ---------------------------------------------------------------- files the phone needs

export const SERVICE_WORKER = `// Shows alerts about your car, even when the site is closed. It doesn't touch anything else.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(m.title || "Smart Parking", {
    body: m.body || "Open to see this alert.", tag: m.tag || "alert", renotify: true, requireInteraction: !!(m.actions && m.actions.length), vibrate: [300, 150, 300, 150, 300],
    icon: "/icon-192.png", actions: m.actions || [], data: { url: m.url || "/dashboard" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  const url = e.notification.data.url;
  e.notification.close();
  const open = () => self.clients.openWindow(url);
  if (!e.action || e.action === "open") return e.waitUntil(open());
  e.waitUntil(
    fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: "reply=" + encodeURIComponent(e.action) })
      .then((r) => { if (!r.ok) throw new Error("not saved"); return self.clients.matchAll({ type: "window", includeUncontrolled: true }); })
      .then((all) => all.forEach((c) => c.postMessage("alert-answered")))
      .catch(open) // No internet or too late: the page explains.
  );
});
`;
export const MANIFEST = {
  name: "Smart Parking by RichLifeTools",
  short_name: "Parking",
  start_url: "/dashboard",
  scope: "/",
  display: "standalone",
  background_color: "#f8f9fb",
  theme_color: "#ffffff",
  icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png" })),
};
