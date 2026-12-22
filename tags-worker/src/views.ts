import { html, raw } from "hono/html";
import type { OrderSummary, Tag, TagDetails, User } from "./db";
import { whatsappDigits } from "./util";

const STYLE = raw(`<style>
:root{--ink:#0f1523;--muted:#6b7a99;--line:#e4e8f0;--bg:#f6f8fb;--green:#00b968;--green-dark:#008d50;--navy:#071421;--wa:#25d366;--red:#dc2626}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased}
a{color:inherit}.wrap{max-width:520px;margin:0 auto;padding:20px 16px 48px}.wide{max-width:760px}
.card{background:#fff;border:1px solid var(--line);border-radius:24px;overflow:hidden;box-shadow:0 10px 30px rgba(15,21,35,.06)}
.hero{background:var(--navy);color:#fff;padding:24px}.brand{display:flex;align-items:center;gap:10px;font-weight:700}
.logo{width:40px;height:40px;border-radius:12px;background:#00d978;color:var(--navy);display:grid;place-items:center;font-weight:900;font-size:14px}
.kicker{font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#cbd5e1}.hero h1{margin:22px 0 6px;font-size:28px;line-height:1.15}
.hero p{margin:0;color:#cbd5e1;font-size:14px}.body{padding:20px;display:grid;gap:14px}
.box{background:var(--bg);border-radius:16px;padding:16px}.label{font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.value{margin-top:6px;font-size:22px;font-weight:800;letter-spacing:.02em}.btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:16px;border-radius:16px;border:0;font-size:16px;font-weight:700;text-decoration:none;cursor:pointer}
.btn-green{background:var(--green);color:#fff}.btn-wa{background:var(--wa);color:#063d1f}.btn-line{background:#fff;border:1px solid #dbe2ec;color:var(--ink)}
.btn-navy{background:var(--navy);color:#fff}.btn-red{background:var(--red);color:#fff}.btn-sm{width:auto;padding:10px 16px;font-size:14px;border-radius:12px}
.emergency{border:1px solid #fecaca;background:#fff5f5;border-radius:16px;padding:16px;display:grid;gap:10px}.emergency .label{color:var(--red)}
.note{font-size:13px;color:var(--muted);line-height:1.5}.foot{text-align:center;font-size:13px;color:var(--muted);margin-top:18px}.foot a{color:var(--green-dark);font-weight:700;text-decoration:none}
.top .kicker{color:var(--muted)}code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.95em}.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}.top .brand{color:var(--ink)}
.row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:16px 20px;border-top:1px solid var(--line)}.row:first-child{border-top:0}
.pill{display:inline-block;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px}.pill-on{background:#e6f9ef;color:var(--green-dark)}.pill-off{background:#f1f3f7;color:var(--muted)}
form.stack{display:grid;gap:14px}fieldset{border:1px solid var(--line);border-radius:18px;padding:16px;display:grid;gap:12px;margin:0}legend{font-weight:800;padding:0 6px}
label.field{display:grid;gap:6px;font-size:13px;font-weight:600;color:#33405a}input[type=text],input[type=tel],input[type=email]{width:100%;padding:12px 14px;border:1px solid #dbe2ec;border-radius:12px;font-size:16px}
label.check{display:flex;gap:10px;align-items:flex-start;font-size:14px}label.check input{width:20px;height:20px;margin-top:1px;accent-color:var(--green)}
.flash{padding:12px 14px;border-radius:12px;font-size:14px}.ok{background:#e6f9ef;color:#0b5b36}.err{background:#fff1f1;color:#9b1c1c}
.muted{color:var(--muted)}h2{margin:0;font-size:20px}.stats{display:flex;gap:10px;flex-wrap:wrap}.stat{flex:1;min-width:90px;background:var(--bg);border-radius:14px;padding:12px}.stat b{display:block;font-size:20px}
.google{display:inline-flex;align-items:center;gap:10px;background:#fff;border:1px solid #dadce0;border-radius:999px;padding:12px 22px;font-weight:600;text-decoration:none;color:#1f1f1f}
</style>`);

const layout = (title: string, body: unknown) => html`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="referrer" content="same-origin" />
    <title>${title}</title>
    ${STYLE}
  </head>
  <body>
    ${body}
  </body>
</html>`;

const brand = html`<div class="brand"><div class="logo">RL</div><div>TheRichLifePlan<div class="kicker">Smart Parking</div></div></div>`;

const accountBrand = html`<div class="brand"><div class="logo">RL</div><div>RichLifeTools<div class="kicker">My account</div></div></div>`;

const ICON = {
  phone: raw(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>`),
  wa: raw(`<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3 2.4 1 2.9.8 3.4.7.5-.1 1.7-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3zM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zM12 0a12 12 0 0 0-10.3 18L0 24l6.2-1.6A12 12 0 1 0 12 0z"/></svg>`),
  mail: raw(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>`),
  alert: raw(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>`),
};

// ---------------------------------------------------------------- scan page

export const scanPage = (tag: Tag | (TagDetails & { id: string }), siteOrigin: string, opts: { demo?: boolean } = {}) => {
  const waNumber = whatsappDigits(tag.whatsapp_phone || tag.phone);
  const waText = encodeURIComponent(
    `Hi, I scanned the Smart Parking Sticker on your vehicle ${tag.vehicle_no}. `
  );
  const showCall = tag.show_call && tag.phone;
  const showWa = tag.whatsapp_enabled && waNumber;
  const showEmail = tag.show_email && tag.email;
  const showEmergency = tag.emergency_enabled && tag.emergency_phone;
  const nothingToShow = !showCall && !showWa && !showEmail && !showEmergency;

  return layout(
    `Contact owner · ${tag.vehicle_no}`,
    html`<main class="wrap">
      <div class="card">
        <div class="hero">
          ${brand}
          <h1>Please contact the owner</h1>
          <p>${opts.demo ? "This is a sample. Real stickers show the owner's own details." : "This vehicle has a Smart Parking Sticker."}</p>
        </div>
        <div class="body">
          <div class="box">
            <div class="label">Vehicle</div>
            <div class="value">${tag.vehicle_no}</div>
          </div>
          ${tag.display_name
            ? html`<div class="box"><div class="label">Owner</div><div class="value" style="font-size:19px">${tag.display_name}</div></div>`
            : ""}
          ${showCall
            ? html`<a class="btn btn-green" data-action="call" href="tel:${tag.phone}">${ICON.phone} Call owner</a>`
            : ""}
          ${showWa
            ? html`<a class="btn btn-wa" data-action="whatsapp" href="https://wa.me/${waNumber}?text=${waText}" rel="noopener">${ICON.wa} WhatsApp owner</a>`
            : ""}
          ${showEmail
            ? html`<a class="btn btn-line" data-action="email" href="mailto:${tag.email}?subject=${encodeURIComponent(`About your vehicle ${tag.vehicle_no}`)}">${ICON.mail} Email owner</a>`
            : ""}
          ${nothingToShow
            ? html`<div class="box note">The owner hasn't added a way to contact them yet.</div>`
            : ""}
          ${showEmergency
            ? html`<div class="emergency">
                <div class="label">${ICON.alert} Emergency only</div>
                <div class="note" style="color:#7f1d1d">Accident or someone hurt? Call the owner's emergency contact${tag.emergency_name ? html` (${tag.emergency_name})` : ""}.</div>
                <a class="btn btn-red" data-action="emergency" href="tel:${tag.emergency_phone}">${ICON.phone} Call emergency contact</a>
                <a class="note" href="tel:112" style="text-align:center">If someone needs medical help, call <b>112</b> first.</a>
              </div>`
            : ""}
        </div>
      </div>
      <p class="foot">Want one for your vehicle? <a href="${siteOrigin}/products/smart-parking-sticker">Get your Smart Parking Sticker</a></p>
    </main>
    ${opts.demo ? "" : html`<script>
      document.querySelectorAll("[data-action]").forEach(function (el) {
        el.addEventListener("click", function () {
          try {
            navigator.sendBeacon("/api/events", JSON.stringify({ tag: ${raw(JSON.stringify(tag.id))}, action: el.dataset.action }));
          } catch (e) {}
        });
      });
    </script>`}`
  );
};

export const notActivatedPage = (tagId: string, accountOrigin: string) =>
  layout(
    "Sticker not set up yet",
    html`<main class="wrap">
      <div class="card">
        <div class="hero">${brand}<h1>This sticker isn't set up yet</h1><p>The owner hasn't added their contact details.</p></div>
        <div class="body">
          <p class="note" style="font-size:15px;margin:0">Is this your sticker? Set it up in under a minute: sign in with Google and add your vehicle number and phone.</p>
          <a class="btn btn-green" href="${accountOrigin}/activate/${tagId}">Activate this sticker</a>
        </div>
      </div>
    </main>`
  );

// ---------------------------------------------------------------- simple message pages

export const messagePage = (title: string, text: string, cta?: { href: string; label: string }) =>
  layout(
    title,
    html`<main class="wrap">
      <div class="card">
        <div class="hero">${brand}<h1>${title}</h1></div>
        <div class="body">
          <p class="note" style="font-size:15px">${text}</p>
          ${cta ? html`<a class="btn btn-navy" href="${cta.href}">${cta.label}</a>` : ""}
        </div>
      </div>
    </main>`
  );

export const loginPage = (next: string, devLogin: boolean) =>
  layout(
    "Sign in · RichLifeTools",
    html`<main class="wrap">
      <div class="card">
        <div class="hero">${accountBrand}<h1>Sign in to your account</h1><p>Manage your Smart Parking Stickers: edit your contact details, turn on WhatsApp or an emergency contact, and see scans.</p></div>
        <div class="body" style="justify-items:center;padding:28px 20px">
          <a class="google" href="/login/google?next=${encodeURIComponent(next)}">
            ${raw(`<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.5 2.9-2.2 5.4-4.7 7.1l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.5z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>`)}
            Continue with Google
          </a>
          ${devLogin
            ? html`<form method="post" action="/dev/login" style="display:flex;gap:8px"><input type="hidden" name="next" value="${next}" /><input type="email" name="email" placeholder="test email" style="padding:8px 10px;border:1px solid #dbe2ec;border-radius:10px" /><button class="btn btn-line btn-sm" type="submit">Local test sign-in</button></form>`
            : ""}
          <p class="note" style="text-align:center">We only use your Google name and email to keep your stickers in your account.</p>
        </div>
      </div>
    </main>`
  );

// ---------------------------------------------------------------- dashboard

const topBar = (user: User) => html`<div class="top">
  ${accountBrand}
  <form method="post" action="/logout"><button class="btn btn-line btn-sm" type="submit" title="${user.email}">Sign out</button></form>
</div>`;

export type PendingTag = { tag: Tag; activateUrl: string };
export type BulkOrder = { order: OrderSummary; links: string[]; tagIds: string[] };

const stickerPageUrl = (siteOrigin: string, ids: string[], theme: string) =>
  `${siteOrigin}/parking/sticker?tag=${ids.join(",")}&theme=${theme || "dark"}`;

const bulkOrderCard = ({ order, links, tagIds }: BulkOrder, siteOrigin: string) => html`<div class="card" style="margin-bottom:16px">
  <div class="body">
    <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
      <div><h2>Bulk order · ${order.quantity} stickers</h2><div class="note">Order <code>${order.id}</code></div></div>
      <span class="pill pill-on">${order.set_up} of ${order.total} set up</span>
    </div>
    ${order.open_activation
      ? html`<p class="note" style="margin:0">Hand out the printed stickers. Each person <b>scans theirs and sets it up</b> with their own Google account. No links needed.</p>`
      : html`<p class="note" style="margin:0"><b>Links only:</b> a sticker can only be set up by you or someone you send its link to. Copy the links below into your WhatsApp group or send them one by one.</p>`}
    ${!order.open_activation && links.length
      ? html`<textarea readonly rows="${Math.min(8, links.length)}" style="width:100%;font-family:ui-monospace,monospace;font-size:12px;border:1px solid #dbe2ec;border-radius:12px;padding:10px">${links.join("\n")}</textarea>
          <button class="btn btn-line btn-sm" type="button" data-copy="${links.join("\n")}">Copy all ${links.length} links</button>`
      : ""}
    <a class="btn btn-navy btn-sm" href="${stickerPageUrl(siteOrigin, tagIds, order.theme)}" target="_blank" rel="noopener">Print or download the stickers</a>
    ${!order.open_activation && links.length
      ? html`<form method="post" action="/dashboard/orders/${order.id}/cancel-links"><button class="btn btn-line btn-sm" type="submit">Cancel links already sent</button></form>`
      : ""}
    <form method="post" action="/dashboard/orders/${order.id}/access">
      <input type="hidden" name="open" value="${order.open_activation ? "0" : "1"}" />
      <button class="btn btn-line btn-sm" type="submit">${order.open_activation
        ? "Switch to links only (more control)"
        : "Let anyone who scans set up their sticker"}</button>
    </form>
  </div>
</div>`;

export const dashboardPage = (user: User, tags: Tag[], pending: PendingTag[], bulk: BulkOrder[], printed: OrderSummary[], siteOrigin: string, flash?: string) =>
  layout(
    "My account · RichLifeTools",
    html`<main class="wrap wide">
      ${topBar(user)}
      ${flash ? html`<div class="flash ok" style="margin-bottom:14px">${flash}</div>` : ""}

      ${bulk.map((b) => bulkOrderCard(b, siteOrigin))}

      ${printed.map(
        (o) => html`<div class="card" style="margin-bottom:16px"><div class="body">
          <div><h2>Printed order · ${o.quantity} sticker${o.quantity > 1 ? "s" : ""}</h2><div class="note">Order <code>${o.id}</code></div></div>
          <p class="note" style="margin:0">Paid. We post these to your address. When they arrive, scan each one and tap <b>Activate</b> before sticking it.</p>
        </div></div>`
      )}

      ${pending.length
        ? html`<div class="card" style="margin-bottom:16px">
            <div class="body" style="padding-bottom:6px">
              <h2>Ready to activate (${pending.length})</h2>
              <div class="note">Stickers you bought that nobody has set up yet. Activate one for your own vehicle, or share the link with whoever will use it.</div>
            </div>
            ${pending.map(
              ({ tag: t, activateUrl }) => html`<div class="row">
                <div><div style="font-weight:800">Sticker <code>${t.id}</code></div><div class="note">Not activated</div></div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
                  <a class="btn btn-green btn-sm" href="/activate/${t.id}">Activate</a>
                  <a class="btn btn-wa btn-sm" href="https://wa.me/?text=${encodeURIComponent(`Here's your Smart Parking Sticker. Tap to set it up for your vehicle: ${activateUrl}`)}" rel="noopener">Share</a>
                  <button class="btn btn-line btn-sm" type="button" data-copy="${activateUrl}">Copy link</button>
                  <a class="btn btn-line btn-sm" href="${stickerPageUrl(siteOrigin, [t.id], t.theme)}" target="_blank" rel="noopener">Download</a>
                  <form method="post" action="/dashboard/pending/${t.id}/cancel-links"><button class="btn btn-line btn-sm" type="submit">Cancel sent link</button></form>
                </div>
              </div>`
            )}
          </div>`
        : ""}

      <div class="card">
        <div class="body" style="padding-bottom:6px"><h2>My stickers</h2><div class="note">Signed in as ${user.email}</div></div>
        ${tags.length
          ? tags.map(
              (t) => html`<a class="row" href="${t.status === "unactivated" ? `/activate/${t.id}` : `/dashboard/${t.id}`}" style="text-decoration:none">
                <div>
                  <div style="font-weight:800;font-size:17px">${t.vehicle_no || (t.status === "unactivated" ? "Sticker given to you" : "Untitled sticker")}</div>
                  <div class="note">ID <code>${t.id}</code></div>
                </div>
                <span class="pill ${t.status === "active" ? "pill-on" : "pill-off"}">${t.status === "active" ? "Active" : t.status === "unactivated" ? "Tap to set up" : "Turned off"}</span>
              </a>`
            )
          : html`<div class="row"><div class="note">No active stickers yet. To add one, scan your sticker and tap <b>Activate</b>, or use the activation link you were sent.</div></div>`}
      </div>
      <p class="foot"><a href="${siteOrigin}/products/smart-parking-sticker">Buy more stickers</a></p>
    </main>
    <script>
      document.querySelectorAll("[data-copy]").forEach(function (b) {
        b.addEventListener("click", function () {
          navigator.clipboard.writeText(b.dataset.copy).then(function () { b.textContent = "Copied"; });
        });
      });
    </script>`
  );

const checkbox = (name: string, checked: number, label: unknown) =>
  html`<label class="check"><input type="checkbox" name="${name}" value="1" ${checked ? "checked" : ""} /><span>${label}</span></label>`;

const detailsFields = (t: TagDetails) => html`
  <fieldset>
    <legend>Shown on the scan page</legend>
    <label class="field">Vehicle number<input type="text" name="vehicle_no" value="${t.vehicle_no}" maxlength="40" placeholder="DL01AB1234" required /></label>
    <label class="field">Your name (optional, first name is enough)<input type="text" name="display_name" value="${t.display_name}" maxlength="80" /></label>
    <label class="field">Phone with country code<input type="tel" name="phone" value="${t.phone}" placeholder="+919876543210" maxlength="20" /></label>
    ${checkbox("show_call", t.show_call, html`Show a <b>Call owner</b> button`)}
    <label class="field">Email (optional)<input type="email" name="email" value="${t.email}" maxlength="120" /></label>
    ${checkbox("show_email", t.show_email, html`Show an <b>Email owner</b> button`)}
  </fieldset>

  <fieldset>
    <legend>WhatsApp</legend>
    ${checkbox("whatsapp_enabled", t.whatsapp_enabled, html`Show a <b>WhatsApp owner</b> button. The message opens pre-filled with your vehicle number.`)}
    <label class="field">WhatsApp number (leave empty to use your phone above)<input type="tel" name="whatsapp_phone" value="${t.whatsapp_phone}" placeholder="+919876543210" maxlength="20" /></label>
    <p class="note" style="margin:0">Note: the person messaging you will see this number in their WhatsApp.</p>
  </fieldset>

  <fieldset>
    <legend>Emergency contact</legend>
    ${checkbox("emergency_enabled", t.emergency_enabled, html`Show an <b>Emergency</b> section for accidents, with a call button for this person`)}
    <label class="field">Contact name (e.g. "Wife", "Brother")<input type="text" name="emergency_name" value="${t.emergency_name}" maxlength="40" /></label>
    <label class="field">Contact phone with country code<input type="tel" name="emergency_phone" value="${t.emergency_phone}" placeholder="+919812345678" maxlength="20" /></label>
  </fieldset>`;

export const activatePage = (
  user: User,
  tagId: string,
  values: TagDetails,
  opts: { token?: string; flash?: { kind: "ok" | "err"; text: string } }
) =>
  layout(
    "Activate your sticker",
    html`<main class="wrap wide">
      ${topBar(user)}
      ${opts.flash ? html`<div class="flash ${opts.flash.kind}" style="margin-bottom:14px">${opts.flash.text}</div>` : ""}
      <div class="card" style="margin-bottom:16px">
        <div class="body">
          <h2>Activate your sticker</h2>
          <div class="note">Sticker ID <code>${tagId}</code>. Add the details people should see when they scan it. You can change them anytime.</div>
        </div>
      </div>
      <form class="stack" method="post" action="/activate/${tagId}">
        ${opts.token ? html`<input type="hidden" name="t" value="${opts.token}" />` : ""}
        ${detailsFields(values)}
        <button class="btn btn-green" type="submit">Activate sticker</button>
      </form>
    </main>`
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
  }
) => {
  const { counts, lastViewAt } = opts.summary;
  const lastView = lastViewAt
    ? new Date(lastViewAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })
    : "Not scanned yet";
  const downloadUrl = stickerPageUrl(opts.siteOrigin, [tag.id], tag.theme);

  return layout(
    `Edit · ${tag.vehicle_no}`,
    html`<main class="wrap wide">
      ${topBar(user)}
      <p style="margin:0 0 12px"><a class="note" href="/dashboard">← All stickers</a></p>
      ${opts.flash ? html`<div class="flash ${opts.flash.kind}" style="margin-bottom:14px">${opts.flash.text}</div>` : ""}

      <div class="card" style="margin-bottom:16px">
        <div class="body">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
            <div><h2>${tag.vehicle_no || "Sticker"}</h2><div class="note">Sticker ID <code>${tag.id}</code></div></div>
            <span class="pill ${tag.status === "active" ? "pill-on" : "pill-off"}">${tag.status === "active" ? "Active" : "Turned off"}</span>
          </div>
          <div class="stats">
            <div class="stat"><b>${counts.view ?? 0}</b><span class="note">Scans (30 days)</span></div>
            <div class="stat"><b>${(counts.call ?? 0) + (counts.whatsapp ?? 0) + (counts.email ?? 0) + (counts.emergency ?? 0)}</b><span class="note">Contact taps</span></div>
            <div class="stat"><b style="font-size:14px">${lastView}</b><span class="note">Last scan</span></div>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <a class="btn btn-line btn-sm" href="${opts.publicUrl}" target="_blank" rel="noopener">See what scanners see</a>
            <a class="btn btn-line btn-sm" href="${downloadUrl}" target="_blank" rel="noopener">Download sticker</a>
            <a class="btn btn-line btn-sm" href="/dashboard/${tag.id}/qr.svg">Download QR only</a>
          </div>
        </div>
      </div>

      <form class="stack" method="post" action="/dashboard/${tag.id}">
        ${detailsFields(tag)}
        <button class="btn btn-green" type="submit">Save changes</button>
      </form>

      <form method="post" action="/dashboard/${tag.id}/status" style="margin-top:16px">
        <input type="hidden" name="status" value="${tag.status === "active" ? "disabled" : "active"}" />
        <button class="btn ${tag.status === "active" ? "btn-line" : "btn-navy"}" type="submit">
          ${tag.status === "active" ? "Turn off this sticker (lost, sold the car…)" : "Turn this sticker back on"}
        </button>
        <p class="note" style="text-align:center">When turned off, scanning shows no contact details.</p>
      </form>

      <div class="card" style="margin-top:16px">
        <div class="body">
          <h2 style="font-size:17px">Give this sticker to someone else</h2>
          <p class="note" style="margin:0">Sold the car, or set this up for a family member? Send them a one-time link. When they open it and sign in with their Google account, the sticker becomes theirs, your details are removed, and they add their own.</p>
          ${opts.transferUrl
            ? html`<textarea readonly rows="2" style="width:100%;font-family:ui-monospace,monospace;font-size:12px;border:1px solid #dbe2ec;border-radius:12px;padding:10px">${opts.transferUrl}</textarea>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <a class="btn btn-wa btn-sm" href="https://wa.me/?text=${encodeURIComponent(`I'm giving you my Smart Parking Sticker. Open this link and sign in to make it yours: ${opts.transferUrl}`)}" rel="noopener">Send on WhatsApp</a>
                  <button class="btn btn-line btn-sm" type="button" data-copy="${opts.transferUrl}">Copy link</button>
                </div>
                <form method="post" action="/dashboard/${tag.id}/cancel-links"><button class="btn btn-line btn-sm" type="submit">Cancel this link</button></form>`
            : html`<a class="btn btn-line btn-sm" href="/dashboard/${tag.id}?transfer=1">Create transfer link</a>`}
        </div>
      </div>
    </main>
    <script>
      document.querySelectorAll("[data-copy]").forEach(function (b) {
        b.addEventListener("click", function () {
          navigator.clipboard.writeText(b.dataset.copy).then(function () { b.textContent = "Copied"; });
        });
      });
    </script>`
  );
};

export const acceptTransferPage = (user: User, tagId: string, token: string) =>
  layout(
    "Accept sticker",
    html`<main class="wrap">
      ${topBar(user)}
      <div class="card">
        <div class="hero">${brand}<h1>Someone is giving you a sticker</h1><p>Sticker ID <code style="color:#fff">${tagId}</code></p></div>
        <div class="body">
          <p class="note" style="font-size:15px;margin:0">Accept it to add it to your account (${user.email}). The previous owner's details are removed, and you add your own vehicle number and phone next.</p>
          <form method="post" action="/transfer/${tagId}">
            <input type="hidden" name="t" value="${token}" />
            <button class="btn btn-green" type="submit">Accept and set up</button>
          </form>
        </div>
      </div>
    </main>`
  );
