import { html, raw } from "hono/html";
import type { OrderSummary, Tag, TagDetails, User } from "./db";
import { CONSENT_NOTE, CONSENT_QUESTION, consentLabel, type ConsentState } from "./consent";
import { canPay, EXTRA_DAYS, freeState, freeUntil, isPaused, lastExtraDay, lastFreeDay, money, periodText, zone, type Terms } from "./free-period";
import { ICON } from "./views";
import { alertsCard } from "./alert-views";
import type { AlertSettings } from "./alert-rules";

/**
 * Pages on account.richlifetools.com. They share the website's header, footer, colours and fonts,
 * so signing in feels like staying on the same site. Scan pages (views.ts) stay separate and tiny.
 */

const STYLE = raw(`<style>
:root{--ink:#0f1523;--muted:#5d6b89;--line:#e4e8f0;--bg:#f8f9fb;--brand:#4f46e5;--brand-dark:#4338ca;--brand-soft:#eef0fd;--green:#008d50;--green-soft:#e6f9ef;--red:#b42318;--radius:20px}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink);line-height:1.5;-webkit-font-smoothing:antialiased}
a{color:inherit}h1,h2,h3,p{margin:0}h1,h2,.logo-text{font-family:"Bricolage Grotesque",Inter,system-ui,sans-serif;letter-spacing:-.02em}
h1{font-size:clamp(28px,5vw,40px);line-height:1.1}h2{font-size:20px;line-height:1.25}h3{font-size:16px}
code{font-family:"JetBrains Mono",ui-monospace,Menlo,monospace;font-size:.93em}
:focus-visible{outline:3px solid #a5b4fc;outline-offset:2px}
.container{width:100%;max-width:1120px;margin:0 auto;padding:0 16px}
main{flex:1;padding:28px 0 64px}
[hidden]{display:none!important}.muted{color:var(--muted);font-size:14px}.stack{display:grid;gap:16px}.stack>*{min-width:0}.gap-lg{gap:32px}
/* header */
.site-head{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.94);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;height:64px}
.logo{display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:700}
.logo-mark{width:32px;height:32px;border-radius:50%;background:var(--brand);color:#fff;display:grid;place-items:center;font:700 12px "JetBrains Mono",ui-monospace,monospace;flex:none}
.links{display:none;gap:4px}.links a,.menu a,.menu button{padding:9px 14px;border-radius:12px;font-size:14px;font-weight:500;color:var(--muted);text-decoration:none}
.links a:hover,.menu a:hover,.menu button:hover{background:#f1f3f8;color:var(--ink)}
.menu{position:relative}.menu summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px;min-height:44px;padding:0 6px 0 12px;border:1px solid var(--line);border-radius:999px;background:#fff;font-size:14px;font-weight:600}
.menu summary::-webkit-details-marker{display:none}.menu .panel{position:absolute;right:0;top:52px;width:min(280px,calc(100vw - 32px));background:#fff;border:1px solid var(--line);border-radius:18px;box-shadow:0 18px 50px rgba(15,21,35,.16);padding:8px;display:grid}
.menu .panel a,.menu .panel button{display:block;width:100%;text-align:left;border:0;background:none;font-family:inherit;cursor:pointer;padding:11px 14px}
.menu .who{padding:10px 14px 12px;border-bottom:1px solid var(--line);margin-bottom:6px;overflow-wrap:anywhere}.menu hr{border:0;border-top:1px solid var(--line);margin:6px 0;width:100%}
.avatar{width:32px;height:32px;border-radius:50%;background:var(--brand);color:#fff;display:grid;place-items:center;font-weight:700;font-size:14px}
.burger{width:32px;height:32px;display:grid;place-items:center}.only-mobile{display:block}
/* cards, buttons */
.card{background:#fff;border:1px solid var(--line);border-radius:var(--radius);padding:20px;box-shadow:0 1px 3px rgba(15,21,35,.04)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 18px;border-radius:14px;border:1px solid transparent;font:600 14px/1.2 Inter,system-ui,sans-serif;text-decoration:none;cursor:pointer;text-align:center}
.btn-main{background:var(--brand);color:#fff}.btn-main:hover{background:var(--brand-dark)}.btn-line{background:#fff;border-color:#d8deea;color:var(--ink)}.btn-line:hover{background:#f4f6fa}
.btn-wa{background:#25d366;color:#063d1f}.btn-text{background:none;color:var(--muted);text-decoration:underline;text-underline-offset:3px;padding-inline:6px}.btn-danger{background:#fff;border-color:#f3c9c4;color:var(--red)}
.btn-big{min-height:52px;font-size:16px;width:100%}.actions{display:flex;gap:8px;flex-wrap:wrap}.actions form{display:contents}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:4px 10px;border-radius:999px;white-space:nowrap}.pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.on{background:var(--green-soft);color:#066b3f}.off{background:#f1f3f7;color:var(--muted)}.wait{background:#fff5df;color:#8a5a00}
.flash{padding:14px 16px;border-radius:14px;font-size:14px;font-weight:500}.ok{background:var(--green-soft);color:#0b5b36}.err{background:#fff1f1;color:#9b1c1c}
.split{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}.split>*{min-width:0}
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))}
.stats{display:grid;gap:12px;grid-template-columns:repeat(3,minmax(0,1fr))}.stat{background:#fff;border:1px solid var(--line);border-radius:16px;padding:14px}.stat b{display:block;font:700 26px/1.1 "Bricolage Grotesque",Inter,sans-serif}.stat span{font-size:13px;color:var(--muted)}
.plate{display:inline-block;max-width:100%;overflow-wrap:anywhere;border:2px solid var(--ink);border-radius:8px;padding:3px 10px;background:#fff;font:700 18px/1.35 "JetBrains Mono",ui-monospace,monospace;letter-spacing:.04em}
.chips{display:flex;gap:6px;flex-wrap:wrap}.chip{font-size:12px;color:var(--muted);background:#f4f6fa;border-radius:8px;padding:3px 8px}
.tag-card{display:flex;flex-direction:column;gap:14px}.tag-card .actions{margin-top:auto}.tag-card .btn-main{flex:1}
details.more summary{cursor:pointer;font-size:13px;font-weight:600;color:var(--muted);padding:6px 0}details.more .actions{margin-top:8px}
.empty{text-align:center;padding:40px 20px;display:grid;gap:12px;justify-items:center}.empty p{max-width:44ch}
.tile{display:grid;gap:4px;text-decoration:none}.tile:hover{border-color:#c7cdfb}.tile b{display:flex;justify-content:space-between;gap:8px}
.crumbs{display:flex;gap:8px;font-size:14px;color:var(--muted);flex-wrap:wrap}.crumbs a{color:var(--brand);font-weight:600;text-decoration:none}
/* forms */
fieldset{border:0;margin:0;padding:0;display:grid;gap:14px;min-width:0}legend{float:left;width:100%;padding:0;font:700 18px "Bricolage Grotesque",Inter,sans-serif}
.fields{display:grid;gap:14px}label.field{display:grid;gap:6px;font-size:14px;font-weight:600;align-content:start}label.field small{font-weight:400;color:var(--muted);font-size:13px}
input[type=text],input[type=tel],input[type=email],textarea{width:100%;padding:12px 14px;border:1px solid #cfd6e4;border-radius:12px;font:400 16px Inter,system-ui,sans-serif;background:#fff;color:var(--ink)}
input:focus,textarea:focus{outline:3px solid #c7d2fe;border-color:var(--brand)}textarea{font:12px/1.5 "JetBrains Mono",ui-monospace,monospace;resize:vertical}
label.check{display:flex;gap:12px;align-items:flex-start;font-size:14px;padding:12px;border:1px solid var(--line);border-radius:12px;cursor:pointer}label.check input{width:20px;height:20px;margin:0;accent-color:var(--brand);flex:none}
.two{display:grid;gap:24px;align-items:start}.two>*{min-width:0}.list{margin:0;padding:0;list-style:none;display:grid;gap:10px;font-size:14px}.list div{display:flex;justify-content:space-between;gap:12px}
/* sign in */
.card.signin{display:grid;overflow:hidden;padding:0;max-width:960px;margin:0 auto}.signin .pitch{background:#0f1523;color:#fff;padding:28px 24px;display:grid;gap:16px;align-content:center}
.signin .pitch p,.signin .pitch li{color:#c4cad9}.signin ul{margin:0;padding:0;list-style:none;display:grid;gap:10px;font-size:15px}.signin li{display:flex;gap:10px}.signin li::before{content:"✓";color:#34d399;font-weight:700}
.signin .form{padding:32px 24px;display:grid;gap:16px;align-content:center}
.google{display:flex;align-items:center;justify-content:center;gap:12px;min-height:52px;background:#fff;border:1px solid #cfd6e4;border-radius:14px;font-weight:600;font-size:16px;text-decoration:none}.google:hover{background:#f7f8fb}
/* footer */
.site-foot{background:#0f1523;color:#c4cad9;padding:36px 0;font-size:14px;text-align:center}.site-foot nav{display:flex;justify-content:center;gap:8px 22px;flex-wrap:wrap;margin-top:14px}.site-foot a{text-decoration:none;padding:6px 0}.site-foot a:hover{color:#fff}.site-foot .logo-text{color:#fff;font-size:20px;font-weight:700}
@media(min-width:640px){.container{padding:0 24px}.card{padding:24px}.fields.pair{grid-template-columns:1fr 1fr}.signin .pitch,.signin .form{padding:44px 40px}}
@media(min-width:900px){main{padding:40px 0 80px}.links{display:flex}.only-mobile{display:none!important}.two{grid-template-columns:minmax(0,1fr) 340px}.card.signin{grid-template-columns:1fr 1fr}.sticky{position:sticky;top:88px}}
@media(max-width:380px){.stat{padding:12px 10px}.stat b{font-size:22px}.stat span{font-size:12px}}
</style>`);

const GOOGLE_LOGO = raw(`<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.5 2.9-2.2 5.4-4.7 7.1l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.5z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>`);

const SITE_LINKS: [string, string][] = [
  ["/", "Home"],
  ["/tools", "Tools"],
  ["/products", "Products"],
  ["/blog", "Blog"],
  ["/contact", "Contact"],
];

const firstName = (user: User) => (user.name ?? "").trim().split(/\s+/)[0] || "";
const initial = (user: User) => (firstName(user) || user.email).charAt(0).toUpperCase();

type Shell = { title: string; siteOrigin: string; user?: User | null; /** Adds the admin link to the menu (team members only). */ admin?: boolean; /** Lets the payment window see which site opened it. */ payment?: boolean };

export const shell = ({ title, siteOrigin, user, admin, payment }: Shell, body: unknown) => html`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="referrer" content="${payment ? "strict-origin-when-cross-origin" : "same-origin"}" />
    <title>${title} · RichLifeTools</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap" />
    ${STYLE}
  </head>
  <body>
    <header class="site-head">
      <div class="container bar">
        <a class="logo" href="${siteOrigin}/"><span class="logo-mark">RL</span><span class="logo-text">RichLifeTools</span></a>
        <nav class="links" aria-label="Website">${SITE_LINKS.map(([path, label]) => html`<a href="${siteOrigin}${path}">${label}</a>`)}</nav>
        <details class="menu${user ? "" : " only-mobile"}">
          <summary>${user
            ? html`<span>My account</span><span class="avatar" aria-hidden="true">${initial(user)}</span>`
            : html`<span>Menu</span><span class="burger" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg></span>`}</summary>
          <div class="panel">
            ${user
              ? html`<div class="who">${user.name ? html`<b>${user.name}</b><br />` : ""}<span class="muted">${user.email}</span></div>
                  <a href="/dashboard">My stickers</a>
                  ${admin ? html`<a href="/admin">Admin</a>` : ""}
                  <a href="${siteOrigin}/products/smart-parking-sticker">Buy stickers</a>`
              : ""}
            <div class="only-mobile">${user ? html`<hr />` : ""}${SITE_LINKS.map(([path, label]) => html`<a href="${siteOrigin}${path}">${label}</a>`)}</div>
            ${user ? html`<hr /><form method="post" action="/logout"><button type="submit">Sign out</button></form>` : ""}
          </div>
        </details>
      </div>
    </header>
    <main><div class="container">${body}</div></main>
    <footer class="site-foot">
      <div class="container">
        <div class="logo-text">RichLifeTools</div>
        <nav aria-label="Footer">
          ${SITE_LINKS.map(([path, label]) => html`<a href="${siteOrigin}${path}">${label}</a>`)}
          <a href="${siteOrigin}/privacy">Privacy</a><a href="${siteOrigin}/terms">Terms</a><a href="${siteOrigin}/refund-policy">Refunds</a>
        </nav>
      </div>
    </footer>
    <script>
      document.querySelectorAll("[data-copy]").forEach(function (b) {
        var label = b.textContent;
        b.addEventListener("click", function () {
          navigator.clipboard.writeText(b.dataset.copy).then(function () {
            b.textContent = "Copied";
            setTimeout(function () { b.textContent = label; }, 2000);
          });
        });
      });
      var menu = document.querySelector("details.menu");
      document.addEventListener("click", function (e) { if (menu && menu.open && !menu.contains(e.target)) menu.open = false; });
      document.addEventListener("keydown", function (e) { if (menu && e.key === "Escape") menu.open = false; });
    </script>
  </body>
</html>`;

const crumbs = (current: unknown) => html`<nav class="crumbs" aria-label="Breadcrumb"><a href="/dashboard">← My stickers</a><span aria-hidden="true">/</span><span>${current}</span></nav>`;

export const flashBox = (flash?: { kind: "ok" | "err"; text: string }) =>
  flash ? html`<div class="flash ${flash.kind}" role="${flash.kind === "err" ? "alert" : "status"}">${flash.text}</div>` : "";

// ---------------------------------------------------------------- messages, sign in

export const accountMessagePage = (title: string, text: string, opts: { siteOrigin: string; cta?: { href: string; label: string } }) =>
  shell(
    { title, siteOrigin: opts.siteOrigin },
    html`<div class="card empty" style="max-width:620px;margin:24px auto">
      <h1 style="font-size:28px">${title}</h1>
      <p class="muted" style="font-size:16px">${text}</p>
      <div class="actions" style="justify-content:center">
        ${opts.cta ? html`<a class="btn btn-main" href="${opts.cta.href}">${opts.cta.label}</a>` : html`<a class="btn btn-main" href="/dashboard">My account</a>`}
        <a class="btn btn-line" href="${opts.siteOrigin}/">Go to home page</a>
      </div>
    </div>`
  );

export const loginPage = (next: string, devLogin: boolean, siteOrigin: string) =>
  shell(
    { title: "Sign in", siteOrigin },
    html`<div class="card signin">
      <div class="pitch">
        <h1>One account for your RichLifeTools products</h1>
        <ul>
          <li>Change your sticker's number or vehicle any time</li>
          <li>Turn on WhatsApp or an emergency contact</li>
          <li>See how often your sticker is scanned</li>
        </ul>
      </div>
      <div class="form">
        <h2 style="font-size:24px">Sign in</h2>
        <p class="muted">Use the Google account you gave when you ordered. New here? The same button creates your account.</p>
        <a class="google" href="/login/google?next=${encodeURIComponent(next)}">${GOOGLE_LOGO} Continue with Google</a>
        ${devLogin
          ? html`<form method="post" action="/dev/login" class="actions"><input type="hidden" name="next" value="${next}" /><input type="email" name="email" placeholder="test email" aria-label="Test email" /><button class="btn btn-line" type="submit">Local test sign-in</button></form>`
          : ""}
        <p class="muted">We only use your Google name and email to keep your stickers in your account. <a href="${siteOrigin}/privacy">Privacy policy</a></p>
        <p class="muted" style="border-top:1px solid var(--line);padding-top:16px">Don't have a sticker yet? <a href="${siteOrigin}/products/smart-parking-sticker" style="color:var(--brand);font-weight:600">See the Smart Parking Sticker</a></p>
      </div>
    </div>`
  );

// ---------------------------------------------------------------- permission to send offers

export type Offers = { state: ConsentState; email: string; phone: string };

/** Asked once, never required. After that it folds into a small settings line. */
const offersCard = ({ state, email, phone }: Offers, next: string) => {
  const asked = !!(state.email || state.whatsapp);
  const on = [state.email?.granted ? "email" : "", state.whatsapp?.granted ? "WhatsApp" : ""].filter(Boolean);
  const form = html`<form class="stack" method="post" action="/dashboard/offers">
    <input type="hidden" name="next" value="${next}" /><input type="hidden" name="phone" value="${phone}" />
    <label class="check"><input type="checkbox" name="email" value="1" ${state.email?.granted ? "checked" : ""} /><span style="overflow-wrap:anywhere">${consentLabel("email", email)}</span></label>
    ${phone ? html`<label class="check"><input type="checkbox" name="whatsapp" value="1" ${state.whatsapp?.granted ? "checked" : ""} /><span>${consentLabel("whatsapp", phone)}</span></label>` : ""}
    <p class="muted">${CONSENT_NOTE}</p>
    <div class="actions"><button class="btn btn-line" type="submit" name="answer" value="save">Save</button>${asked ? "" : html`<button class="btn btn-line" type="submit" name="answer" value="no">No thanks</button>`}</div>
  </form>`;
  return asked
    ? html`<section class="card" id="offers"><details class="more"><summary>Offers and news: ${on.length ? `on by ${on.join(" and ")}` : "off"}. Change</summary><div class="stack" style="margin-top:12px"><p>${CONSENT_QUESTION}</p>${form}</div></details></section>`
    : html`<section class="card stack" id="offers"><h2>${CONSENT_QUESTION}</h2>${form}</section>`;
};

export const unsubscribePage = (token: { u: string; t: string }, siteOrigin: string, done: boolean) =>
  shell(
    { title: "Stop offers", siteOrigin },
    html`<div class="card empty" style="max-width:620px;margin:24px auto">
      ${done
        ? html`<h1 style="font-size:28px">You won't get any more offers</h1><p class="muted" style="font-size:16px">We've turned off offers by email and WhatsApp. You'll still get messages about your own stickers and orders.</p>`
        : html`<h1 style="font-size:28px">Stop offers from RichLifeTools?</h1><p class="muted" style="font-size:16px">This turns off offers by email and WhatsApp straight away. Your stickers keep working.</p>
          <form method="post" action="/unsubscribe?u=${token.u}&t=${token.t}"><button class="btn btn-main btn-big" type="submit">Stop all offers</button></form>`}
    </div>`
  );

// ---------------------------------------------------------------- dashboard

export type PendingTag = { tag: Tag; activateUrl: string };
export type BulkOrder = { order: OrderSummary; links: string[]; tagIds: string[] };

const stickerPageUrl = (siteOrigin: string, ids: string[], theme: string) =>
  `${siteOrigin}/parking/sticker?tag=${ids.join(",")}&theme=${theme || "lime"}`;

/** One line about a free sticker's end date, for its owner. */
const freeText = (t: Tag) => {
  const price = money(t.keep_price ?? 0, t.keep_currency);
  switch (freeState(t)) {
    case "due":
      return `Pay ${price} once to turn on Call, WhatsApp and Email.${t.emergency_enabled ? " Your emergency contact already works." : ""}`;
    case "free":
      return `Free until ${lastFreeDay(t.free_until!, t.time_zone)}, then ${price} once to keep using it.`;
    case "extra":
      return `Your free period has ended. Pay ${price} once by ${lastExtraDay(t.free_until!, t.time_zone, t.extra_days)} to keep your contact buttons on.`;
    case "ended":
      return `Your free period has ended, so Call, WhatsApp and Email are paused.${t.emergency_enabled ? " Your emergency contact still works." : ""} Pay ${price} once to turn them back on.`;
    case "refunded":
      return `Your payment was refunded, so Call, WhatsApp and Email are paused.${t.emergency_enabled ? " Your emergency contact still works." : ""} Pay ${price} once to turn them back on.`;
    default:
      return "";
  }
};

const stickerCard = (t: Tag, siteOrigin: string) => {
  if (t.status === "unactivated") {
    return html`<article class="card tag-card">
      <div class="split"><h3>Sticker given to you</h3><span class="pill wait">Not set up</span></div>
      <p class="muted">Sticker <code>${t.id}</code>. Add your vehicle number and phone to start using it.</p>
      <div class="actions"><a class="btn btn-main" href="/activate/${t.id}">Set up</a></div>
    </article>`;
  }
  const active = t.status === "active";
  const options = [
    t.show_call && t.phone ? "Call" : "",
    t.whatsapp_enabled ? "WhatsApp" : "",
    t.show_email && t.email ? "Email" : "",
    t.emergency_enabled ? "Emergency contact" : "",
  ].filter(Boolean);
  return html`<article class="card tag-card">
    <div class="split"><span class="plate">${t.vehicle_no || "No number"}</span>${isPaused(t) && active ? html`<span class="pill wait">Paused</span>` : html`<span class="pill ${active ? "on" : "off"}">${active ? "Active" : "Turned off"}</span>`}</div>
    <div class="chips">${options.length ? options.map((o) => html`<span class="chip">${o}</span>`) : html`<span class="chip">No contact option turned on</span>`}</div>
    <p class="muted">Sticker <code>${t.id}</code></p>
    ${canPay(t) ? html`<p style="font-size:14px">${freeText(t)}</p>` : ""}
    <div class="actions">
      ${canPay(t) && freeState(t) !== "free" ? html`<a class="btn btn-main" style="flex:1 0 100%" href="/dashboard/${t.id}/pay">Pay ${money(t.keep_price ?? 0, t.keep_currency)}</a>` : ""}
      <a class="btn ${canPay(t) && freeState(t) !== "free" ? "btn-line" : "btn-main"}" href="/dashboard/${t.id}">Edit details</a>
      <a class="btn btn-line" href="${stickerPageUrl(siteOrigin, [t.id], t.theme)}" target="_blank" rel="noopener">Download</a>
    </div>
  </article>`;
};

const pendingCard = ({ tag: t, activateUrl }: PendingTag, siteOrigin: string) => html`<article class="card tag-card">
  <div class="split"><h3>Sticker <code>${t.id}</code></h3><span class="pill wait">Not set up</span></div>
  <p class="muted">Set it up for your own vehicle, or send it to whoever will use it.</p>
  <div class="actions">
    <a class="btn btn-main" href="/activate/${t.id}">Set up</a>
    <a class="btn btn-wa" href="https://wa.me/?text=${encodeURIComponent(`Here's your Smart Parking Sticker. Tap to set it up for your vehicle: ${activateUrl}`)}" rel="noopener">${ICON.wa} Send</a>
  </div>
  <details class="more"><summary>More options</summary>
    <div class="actions">
      <button class="btn btn-line" type="button" data-copy="${activateUrl}">Copy link</button>
      <a class="btn btn-line" href="${stickerPageUrl(siteOrigin, [t.id], t.theme)}" target="_blank" rel="noopener">Download</a>
      <form method="post" action="/dashboard/pending/${t.id}/cancel-links"><button class="btn btn-danger" type="submit">Cancel sent link</button></form>
    </div>
  </details>
</article>`;

const bulkCard = ({ order, links, tagIds }: BulkOrder, siteOrigin: string) => html`<article class="card stack">
  <div class="split">
    <div><h3>Bulk order · ${order.quantity} stickers</h3><p class="muted">Order <code>${order.id}</code></p></div>
    <span class="pill ${order.set_up === order.total ? "on" : "wait"}">${order.set_up} of ${order.total} set up</span>
  </div>
  ${order.open_activation
    ? html`<p class="muted">Hand out the printed stickers. Each person <b>scans theirs and sets it up</b> with their own Google account. No links needed.</p>`
    : html`<p class="muted"><b>Links only:</b> a sticker can only be set up by you or someone you send its link to.</p>`}
  ${!order.open_activation && links.length
    ? html`<textarea readonly aria-label="Setup links" rows="${Math.min(8, links.length)}">${links.join("\n")}</textarea>`
    : ""}
  <div class="actions">
    <a class="btn btn-main" href="${stickerPageUrl(siteOrigin, tagIds, order.theme)}" target="_blank" rel="noopener">Print or download</a>
    ${!order.open_activation && links.length ? html`<button class="btn btn-line" type="button" data-copy="${links.join("\n")}">Copy all ${links.length} links</button>` : ""}
  </div>
  <details class="more"><summary>Who can set these up?</summary>
    <div class="actions">
      <form method="post" action="/dashboard/orders/${order.id}/access">
        <input type="hidden" name="open" value="${order.open_activation ? "0" : "1"}" />
        <button class="btn btn-line" type="submit">${order.open_activation ? "Switch to links only (more control)" : "Let anyone who scans set up their sticker"}</button>
      </form>
      ${!order.open_activation && links.length
        ? html`<form method="post" action="/dashboard/orders/${order.id}/cancel-links"><button class="btn btn-danger" type="submit">Cancel links already sent</button></form>`
        : ""}
    </div>
  </details>
</article>`;

const printedCard = (o: OrderSummary) => html`<article class="card stack">
  <div><h3>Printed order · ${o.quantity} sticker${o.quantity > 1 ? "s" : ""}</h3><p class="muted">Order <code>${o.id}</code></p></div>
  <p class="muted">Paid. We post these to your address. When they arrive, scan each one and tap <b>Activate</b> before sticking it.</p>
</article>`;

export const dashboardPage = (user: User, tags: Tag[], pending: PendingTag[], bulk: BulkOrder[], printed: OrderSummary[], siteOrigin: string, flash?: string, admin = false, offers?: Offers, partner = false) => {
  const buyUrl = `${siteOrigin}/products/smart-parking-sticker`;
  const active = tags.filter((t) => t.status === "active").length;
  const toSetUp =
    pending.length + tags.filter((t) => t.status === "unactivated").length + bulk.reduce((n, b) => n + (b.order.total - b.order.set_up), 0);
  const nothing = !tags.length && !pending.length && !bulk.length && !printed.length;

  return shell(
    { title: "My account", siteOrigin, user, admin },
    html`<div class="stack gap-lg">
      <div class="split" style="align-items:center">
        <div><h1>${firstName(user) ? `Hi, ${firstName(user)}` : "My account"}</h1><p class="muted" style="margin-top:6px;overflow-wrap:anywhere">Signed in as ${user.email}</p></div>
        <div class="actions">${admin ? html`<a class="btn btn-line" href="/admin">Admin dashboard</a>` : ""}${partner ? html`<a class="btn btn-line" href="/partner">Partner page</a>` : ""}${nothing ? "" : html`<a class="btn btn-main" href="${buyUrl}">Buy more stickers</a>`}</div>
      </div>
      ${flash ? flashBox({ kind: "ok", text: flash }) : ""}

      ${nothing
        ? html`<section class="card empty">
            <h2>No stickers in your account yet</h2>
            <p class="muted">Get a Smart Parking Sticker so people can reach you when your vehicle needs attention, without searching for your number.</p>
            <a class="btn btn-main" href="${buyUrl}">Get a sticker</a>
            <p class="muted">Already have one? Scan its QR and tap <b>Activate</b>. If you ordered with another email, sign out and use that Google account.</p>
          </section>`
        : html`<section class="stats" aria-label="Summary">
            <div class="stat"><b>${active}</b><span>Active</span></div>
            <div class="stat"><b>${toSetUp}</b><span>To set up</span></div>
            <div class="stat"><b>${tags.filter((t) => t.status === "disabled").length}</b><span>Turned off</span></div>
          </section>`}

      ${pending.length
        ? html`<section class="stack"><h2>Ready to set up</h2><div class="grid">${pending.map((p) => pendingCard(p, siteOrigin))}</div></section>`
        : ""}
      ${tags.length ? html`<section class="stack"><h2>My stickers</h2><div class="grid">${tags.map((t) => stickerCard(t, siteOrigin))}</div></section>` : ""}
      ${bulk.length || printed.length
        ? html`<section class="stack"><h2>Orders</h2>${bulk.map((b) => bulkCard(b, siteOrigin))}${printed.map(printedCard)}</section>`
        : ""}

      ${offers && tags.length ? offersCard(offers, "/dashboard") : ""}

      <section class="stack">
        <h2>More from RichLifeTools</h2>
        <div class="grid">
          <a class="card tile" href="${siteOrigin}/products"><b>All products <span aria-hidden="true">→</span></b><span class="muted">Planners, guides and stickers</span></a>
          <a class="card tile" href="${siteOrigin}/tools"><b>Free tools <span aria-hidden="true">→</span></b><span class="muted">Calculators, resume and Shorts checkers</span></a>
          <a class="card tile" href="${siteOrigin}/contact"><b>Get help <span aria-hidden="true">→</span></b><span class="muted">Questions about an order or sticker</span></a>
        </div>
      </section>
    </div>`
  );
};

// ---------------------------------------------------------------- set up and edit

/** What the customer was shown, checked again when they submit. */
export const termsKey = (t: Terms) => `${t.days === null ? t.months : `${t.days}d`}:${t.price}:${t.currency}`;

const checkbox = (name: string, checked: number, label: unknown) =>
  html`<label class="check"><input type="checkbox" name="${name}" value="1" ${checked ? "checked" : ""} /><span>${label}</span></label>`;

const VEHICLE = (t: TagDetails) => html`<label class="field">Vehicle number<input type="text" name="vehicle_no" value="${t.vehicle_no}" maxlength="40" placeholder="DL01AB1234" autocapitalize="characters" required /></label>
      <label class="field">Your name (optional)<input type="text" name="display_name" value="${t.display_name}" maxlength="80" placeholder="First name is enough" /></label>
      <label class="field">Phone with country code<input type="tel" name="phone" value="${t.phone}" placeholder="+919876543210" maxlength="20" /></label>`;
const EMAIL = (t: TagDetails) => html`<label class="field">Email (optional)<input type="email" name="email" value="${t.email}" maxlength="120" /></label>`;
const CALL_EMAIL = (t: TagDetails) => html`<div class="fields pair">
      ${checkbox("show_call", t.show_call, html`Show a <b>Call owner</b> button`)}
      ${checkbox("show_email", t.show_email, html`Show an <b>Email owner</b> button`)}
    </div>`;
const WHATSAPP = (t: TagDetails) => html`${checkbox("whatsapp_enabled", t.whatsapp_enabled, html`Show a <b>WhatsApp owner</b> button. The message opens with your vehicle number filled in.`)}
    <label class="field">WhatsApp number<input type="tel" name="whatsapp_phone" value="${t.whatsapp_phone}" placeholder="+919876543210" maxlength="20" /><small>Leave empty to use your phone above. The person messaging you will see this number.</small></label>`;
const EMERGENCY = (t: TagDetails) => html`${checkbox("emergency_enabled", t.emergency_enabled, html`Show an <b>Emergency</b> section for accidents, with a call button for this person`)}
    <div class="fields pair">
      <label class="field">Contact name<input type="text" name="emergency_name" value="${t.emergency_name}" maxlength="40" placeholder="Wife, Brother…" /></label>
      <label class="field">Contact phone with country code<input type="tel" name="emergency_phone" value="${t.emergency_phone}" placeholder="+919812345678" maxlength="20" /></label>
    </div>`;

const detailsFields = (t: TagDetails) => html`
  <fieldset class="card">
    <legend>Shown when someone scans</legend>
    <div class="fields pair">
      ${VEHICLE(t)}
      ${EMAIL(t)}
    </div>
    ${CALL_EMAIL(t)}
  </fieldset>

  <fieldset class="card">
    <legend>WhatsApp</legend>
    ${WHATSAPP(t)}
  </fieldset>

  <fieldset class="card">
    <legend>Emergency contact</legend>
    ${EMERGENCY(t)}
  </fieldset>`;

/** The same boxes for someone about to pay: three to fill in, the rest folded away until they want them. */
const quickFields = (t: TagDetails) => html`
  <fieldset class="card">
    <legend>Shown when someone scans</legend>
    <div class="fields pair">${VEHICLE(t)}</div>
  </fieldset>
  <details class="card" ${t.show_email || t.whatsapp_enabled || t.emergency_enabled || !t.show_call ? "open" : ""}>
    <summary style="cursor:pointer;font-weight:600;font-size:15px;min-height:28px">Add WhatsApp, email or emergency contact (optional)</summary>
    <div class="stack" style="margin-top:14px">
      <h3>WhatsApp</h3>${WHATSAPP(t)}
      <h3>Call and email</h3>${EMAIL(t)}${CALL_EMAIL(t)}
      <h3>Emergency contact</h3>${EMERGENCY(t)}
    </div>
  </details>`;

export const activatePage = (
  user: User,
  tagId: string,
  values: TagDetails,
  opts: { siteOrigin: string; token?: string; flash?: { kind: "ok" | "err"; text: string }; terms?: Terms | null; /** Handed over with a free period already running. */ given?: Tag; timeZone?: string }
) =>
  shell(
    { title: "Set up your sticker", siteOrigin: opts.siteOrigin, user },
    html`<div class="stack" style="max-width:760px;margin:0 auto">
      ${crumbs(html`Sticker <code>${tagId}</code>`)}
      <div><h1>Set up your sticker</h1><p class="muted" style="margin-top:8px;font-size:15px">Add what people should see when they scan it. You can change it any time.</p></div>
      ${opts.terms?.days === 0 ? html`<div class="card" style="display:grid;gap:4px"><b>Step 1 of 2: your details</b><span class="muted" style="font-size:15px">Step 2: pay ${money(opts.terms.price, opts.terms.currency)} once to turn it on. No yearly fee.</span></div>` : ""}
      ${flashBox(opts.flash)}
      <form class="stack" method="post" action="/activate/${tagId}">
        ${opts.token ? html`<input type="hidden" name="t" value="${opts.token}" />` : ""}
        ${opts.terms?.days === 0 ? quickFields(values) : detailsFields(values)}
        ${opts.terms
          ? opts.terms.days === 0
            ? html`<input type="hidden" name="terms" value="${termsKey(opts.terms)}" />`
            : html`<section class="card stack"><h2>Free for ${periodText(opts.terms)}</h2>
              <ul class="muted" style="margin:0;padding-left:18px;display:grid;gap:6px;font-size:15px">
                <li>Free until <b>${lastFreeDay(freeUntil(Date.now(), opts.terms, opts.timeZone), opts.timeZone)}</b> if you activate today. You don't pay anything now.</li>
                <li>To keep using it after that, pay <b>${money(opts.terms.price, opts.terms.currency)} once</b>. No yearly fee, and nothing is charged automatically.</li>
                <li>If you don't pay, Call, WhatsApp and Email pause ${opts.terms.days === null ? `${EXTRA_DAYS} days later` : "after that day"}. Your emergency contact keeps working.</li>
              </ul></section><input type="hidden" name="terms" value="${termsKey(opts.terms)}" />`
          : opts.given && canPay(opts.given)
            ? html`<section class="card"><p style="font-size:15px">${freeText(opts.given)}</p></section>`
            : ""}
        <button class="btn btn-main btn-big" type="submit">${opts.terms?.days === 0 ? `Save and pay ${money(opts.terms.price, opts.terms.currency)}` : "Activate sticker"}</button>
        ${opts.terms?.days === 0 ? html`<p class="muted" style="text-align:center">You pay on the next page. Nothing is charged before that.</p>` : ""}
      </form>
    </div>`
  );

export const editPage = (
  user: User,
  tag: Tag,
  opts: {
    publicUrl: string;
    siteOrigin: string;
    summary: { counts: Record<string, number>; lastViewAt: number | null };
    flash?: { kind: "ok" | "err"; text: string };
    transferUrl?: string;
    /** Missing where alerts aren't offered. */
    alerts?: { settings: AlertSettings | null };
    /** Only right after activating or paying, and only if never answered. */
    offers?: Offers;
  }
) => {
  const { counts, lastViewAt } = opts.summary;
  const lastView = lastViewAt
    ? new Date(lastViewAt).toLocaleString("en-IN", { timeZone: zone(tag.time_zone), dateStyle: "medium", timeStyle: "short" })
    : "Not scanned yet";
  const taps = (counts.call ?? 0) + (counts.whatsapp ?? 0) + (counts.email ?? 0) + (counts.emergency ?? 0);
  const active = tag.status === "active";

  return shell(
    { title: tag.vehicle_no || "Sticker", siteOrigin: opts.siteOrigin, user },
    html`<div class="stack">
      ${crumbs(tag.vehicle_no || "Sticker")}
      <div class="split" style="align-items:center">
        <div class="actions" style="align-items:center"><h1 class="plate" style="font-size:24px">${tag.vehicle_no || "Sticker"}</h1><span class="pill ${active ? "on" : "off"}">${active ? "Active" : "Turned off"}</span></div>
        <div class="actions">
          <a class="btn btn-line" href="${opts.publicUrl}" target="_blank" rel="noopener">See scan page</a>
          <a class="btn btn-line" href="${stickerPageUrl(opts.siteOrigin, [tag.id], tag.theme)}" target="_blank" rel="noopener">Download sticker</a>
        </div>
      </div>
      ${flashBox(opts.flash)}
      ${opts.alerts ? alertsCard(tag, opts.alerts.settings) : ""}
      ${opts.offers ? offersCard(opts.offers, `/dashboard/${tag.id}`) : ""}

      <div class="two">
        <form class="stack" method="post" action="/dashboard/${tag.id}">
          ${detailsFields(tag)}
          <button class="btn btn-main btn-big" type="submit">Save changes</button>
        </form>

        <aside class="stack">
          ${canPay(tag)
            ? html`<section class="card stack"><div class="split"><h2>${freeState(tag) === "free" ? "Free period" : freeState(tag) === "refunded" ? "Payment refunded" : freeState(tag) === "due" ? "Pay once to start" : "Free period ended"}</h2>${isPaused(tag) ? html`<span class="pill wait">Paused</span>` : ""}</div>
                <p style="font-size:15px">${freeText(tag)}</p>
                <div class="actions"><a class="btn ${freeState(tag) === "free" ? "btn-line" : "btn-main"}" href="/dashboard/${tag.id}/pay">Pay ${money(tag.keep_price ?? 0, tag.keep_currency)} once</a></div></section>`
            : freeState(tag) === "paid"
              ? html`<section class="card stack"><div class="split"><h2>Paid</h2><span class="pill on">No end date</span></div><p class="muted">One-time payment received. There's nothing more to pay for this sticker.</p></section>`
              : ""}
          <section class="card stack">
            <h2>Activity</h2>
            <div class="list">
              <div><span class="muted">Scans, last 30 days</span><b>${counts.view ?? 0}</b></div>
              <div><span class="muted">Contact taps, last 30 days</span><b>${taps}</b></div>
              <div><span class="muted">Last scan</span><b style="text-align:right">${lastView}</b></div>
            </div>
            <p class="muted">Sticker ID <code>${tag.id}</code> · <a href="/dashboard/${tag.id}/qr.svg">Download QR only</a></p>
          </section>

          <section class="card stack" id="transfer">
            <h2>Give it to someone else</h2>
            <p class="muted">Sold the car, or set this up for family? Send a one-time link. When they open it and sign in, the sticker becomes theirs and your details are removed.</p>
            ${opts.transferUrl
              ? html`<textarea readonly rows="3" aria-label="Transfer link">${opts.transferUrl}</textarea>
                  <div class="actions">
                    <a class="btn btn-wa" href="https://wa.me/?text=${encodeURIComponent(`I'm giving you my Smart Parking Sticker. Open this link and sign in to make it yours: ${opts.transferUrl}`)}" rel="noopener">${ICON.wa} Send</a>
                    <button class="btn btn-line" type="button" data-copy="${opts.transferUrl}">Copy link</button>
                    <form method="post" action="/dashboard/${tag.id}/cancel-links"><button class="btn btn-danger" type="submit">Cancel link</button></form>
                  </div>`
              : html`<div class="actions"><a class="btn btn-line" href="/dashboard/${tag.id}?transfer=1#transfer">Create transfer link</a></div>`}
          </section>

          <section class="card stack">
            <h2>${active ? "Turn off this sticker" : "This sticker is turned off"}</h2>
            <p class="muted">${active ? "Lost it or sold the car? When it's off, scanning shows no contact details. You can turn it back on." : "Scanning it shows no contact details."}</p>
            <form method="post" action="/dashboard/${tag.id}/status">
              <input type="hidden" name="status" value="${active ? "disabled" : "active"}" />
              <button class="btn ${active ? "btn-danger" : "btn-main"}" type="submit">${active ? "Turn off" : "Turn back on"}</button>
            </form>
          </section>
        </aside>
      </div>
    </div>`
  );
};

export const acceptTransferPage = (user: User, tagId: string, token: string, siteOrigin: string, tag?: Tag) =>
  shell(
    { title: "Accept sticker", siteOrigin, user },
    html`<div class="card empty" style="max-width:620px;margin:24px auto">
      <h1 style="font-size:28px">Someone is giving you a sticker</h1>
      <p class="muted" style="font-size:16px">Sticker <code>${tagId}</code> will be added to your account (${user.email}). The previous owner's details are removed, and you add your own next.</p>
      ${tag && canPay(tag) ? html`<p style="font-size:15px">${freeText(tag)}</p>` : ""}
      <form method="post" action="/transfer/${tagId}">
        <input type="hidden" name="t" value="${token}" />
        <button class="btn btn-main btn-big" type="submit">Accept and set up</button>
      </form>
    </div>`
  );

// ---------------------------------------------------------------- pay to keep a free sticker

/** What's being paid for. `here` also answers /order and /confirm. */
type Payment = { here: string; paidUrl: string; title: string; heading: unknown; price: string; text: string; points: unknown[]; description: string };

export const payPage = (user: User, tag: Tag, opts: { siteOrigin: string; keyId: string }) => {
  const price = money(tag.keep_price ?? 0, tag.keep_currency);
  return paymentPage(user, tag, opts, {
    here: `/dashboard/${tag.id}/pay`,
    paidUrl: `/dashboard/${tag.id}?paid=1`,
    title: "Keep your sticker",
    heading: freeState(tag) === "due" ? html`<p class="muted" style="margin-bottom:6px;font-size:15px"><b>Step 2 of 2</b></p><h1>Pay once to start</h1>` : html`<h1>Keep your sticker</h1>`,
    price,
    text: freeText(tag),
    points: ["One payment for this sticker. No yearly fee.", freeState(tag) === "free" ? "You can pay now or wait until the free period ends." : "Your contact buttons work as soon as the payment is confirmed."],
    description: "Smart Parking Sticker, one-time payment",
  });
};

export const paymentPage = (user: User, tag: Tag, opts: { siteOrigin: string; keyId: string }, p: Payment) => {
  const price = p.price;
  return shell(
    { title: p.title, siteOrigin: opts.siteOrigin, user, payment: true },
    html`<div class="stack" style="max-width:560px;margin:0 auto">
      ${crumbs(tag.vehicle_no || "Sticker")}
      <div>${p.heading}</div>
      <section class="card stack">
        <div class="split" style="align-items:center"><span class="plate">${tag.vehicle_no || tag.id}</span><b style="font-size:26px">${price}</b></div>
        <p>${p.text}</p>
        <ul class="muted" style="margin:0;padding-left:18px;display:grid;gap:6px">
          ${p.points.map((x) => html`<li>${x}</li>`)}
        </ul>
        <div id="pay-error" class="flash err" role="alert" hidden></div>
        <button id="pay" class="btn btn-main btn-big" type="button">Pay ${price}</button>
        <p class="muted">UPI, card or net banking, handled by Razorpay. <a href="${opts.siteOrigin}/refund-policy">Refund policy</a></p>
      </section>
      <form id="confirm" method="post" action="${p.here}/confirm">
        <input type="hidden" name="razorpay_order_id" /><input type="hidden" name="razorpay_payment_id" /><input type="hidden" name="razorpay_signature" />
      </form>
    </div>
    <script src="https://checkout.razorpay.com/v1/checkout.js" async></script>
    <script>
      (function () {
        var button = document.getElementById("pay"), error = document.getElementById("pay-error"), form = document.getElementById("confirm");
        var label = button.textContent, here = ${raw(JSON.stringify(p.here))};
        function ready() { button.disabled = false; button.textContent = label; }
        function fail(text) { error.textContent = text; error.hidden = false; ready(); }
        button.addEventListener("click", function () {
          error.hidden = true;
          if (!window.Razorpay) return fail("The payment window didn't load. Check your connection, turn off any ad blocker and try again.");
          button.disabled = true; button.textContent = "Opening payment…";
          fetch(here + "/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
            .then(function (r) { return r.json(); })
            .then(function (o) {
              if (o.paid) { location.href = ${raw(JSON.stringify(p.paidUrl))}; return; }
              if (!o.orderId) throw new Error(o.error);
              new window.Razorpay({
                key: ${raw(JSON.stringify(opts.keyId))}, order_id: o.orderId, amount: o.amount, currency: o.currency,
                name: "RichLifeTools", description: ${raw(JSON.stringify(p.description))},
                prefill: { email: ${raw(JSON.stringify(user.email).replace(/</g, "\\u003c"))}, contact: ${raw(JSON.stringify(tag.phone))} },
                theme: { color: "#4f46e5" },
                modal: { ondismiss: ready },
                handler: function (res) {
                  button.disabled = true; button.textContent = "Confirming payment…";
                  ["razorpay_order_id", "razorpay_payment_id", "razorpay_signature"].forEach(function (k) { form.elements[k].value = res[k]; });
                  form.submit();
                }
              }).open();
            })
            .catch(function (e) { fail((e && e.message) || "Couldn't start the payment. Please try again."); });
        });
      })();
    </script>`
  );
};
