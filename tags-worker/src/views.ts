import { html, raw } from "hono/html";
import type { Tag, TagDetails } from "./db";
import { money, periodText, type Terms } from "./free-period";
import { whatsappDigits } from "./util";
import { maskPlate } from "./alert-rules";
import { alertSteps, alertStepsScript, alertStepsStyle } from "./alert-views";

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

export const ICON = {
  phone: raw(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>`),
  wa: raw(`<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3 2.4 1 2.9.8 3.4.7.5-.1 1.7-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3zM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zM12 0a12 12 0 0 0-10.3 18L0 24l6.2-1.6A12 12 0 1 0 12 0z"/></svg>`),
  mail: raw(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>`),
  alert: raw(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>`),
};

// ---------------------------------------------------------------- scan page

export const scanPage = (tag: Tag | (TagDetails & { id: string }), siteOrigin: string, opts: { demo?: boolean; /** The owner takes "move your car" alerts. */ alerts?: boolean; /** The owner hides Call, WhatsApp and Email. */ hideContacts?: boolean; /** Free period over and not paid: only the emergency contact stays. */ paused?: string; /** Medical help number where the scanner is. */ emergency?: string | null } = {}) => {
  const waNumber = whatsappDigits(tag.whatsapp_phone || tag.phone);
  const waText = encodeURIComponent(
    `Hi, I scanned the Smart Parking Sticker on your vehicle ${tag.vehicle_no}. `
  );
  const hide = opts.paused || opts.hideContacts;
  const showCall = !hide && tag.show_call && tag.phone;
  const showWa = !hide && tag.whatsapp_enabled && waNumber;
  const showEmail = !hide && tag.show_email && tag.email;
  const showEmergency = tag.emergency_enabled && tag.emergency_phone;
  const shownPlate = opts.alerts ? maskPlate(tag.vehicle_no) : tag.vehicle_no; // The hidden part is what the person must type.
  const nothingToShow = !opts.alerts && !showCall && !showWa && !showEmail && !showEmergency;

  return layout(
    `Contact owner · ${shownPlate}`,
    html`<main class="wrap">
      <div class="card">
        <div class="hero" id="hero">
          ${brand}
          <h1 id="h">${opts.paused ? "Contact options are paused" : opts.alerts ? "Tell the owner" : "Please contact the owner"}</h1>
          <p id="sub">${opts.alerts ? (opts.demo ? "This is a sample. No real alert is sent." : "We'll alert them on their phone.") : opts.demo ? "This is a sample. Real stickers show the owner's own details." : "This vehicle has a Smart Parking Sticker."}</p>
        </div>
        <div class="body">
          <div class="box">
            <div class="label">Vehicle</div>
            <div class="value">${shownPlate}</div>
          </div>
          ${tag.display_name
            ? html`<div class="box"><div class="label">Owner</div><div class="value" style="font-size:19px">${tag.display_name}</div></div>`
            : ""}
          ${opts.alerts ? alertSteps(tag) : ""}
          ${opts.alerts && (showCall || showWa || showEmail) ? html`<div class="label" style="margin-top:6px">Or contact them directly</div>` : ""}
          ${showCall
            ? html`<a class="btn ${opts.alerts ? "btn-line" : "btn-green"}" data-action="call" href="tel:${tag.phone}">${ICON.phone} Call owner</a>`
            : ""}
          ${showWa
            ? html`<a class="btn ${opts.alerts ? "btn-line" : "btn-wa"}" data-action="whatsapp" href="https://wa.me/${waNumber}?text=${waText}" rel="noopener">${ICON.wa} WhatsApp owner</a>`
            : ""}
          ${showEmail
            ? html`<a class="btn btn-line" data-action="email" href="mailto:${tag.email}?subject=${encodeURIComponent(`About your vehicle ${tag.vehicle_no}`)}">${ICON.mail} Email owner</a>`
            : ""}
          ${opts.paused
            ? html`<div class="box note" style="font-size:15px">The owner can't be contacted through this sticker right now.${showEmergency ? " For an accident or injury, use the emergency contact below." : ""}<br /><br /><b>Is this your sticker?</b> <a href="${opts.paused}" style="color:var(--green-dark);font-weight:700">Sign in to turn it back on</a></div>`
            : ""}
          ${nothingToShow && !opts.paused
            ? html`<div class="box note">The owner hasn't added a way to contact them yet.</div>`
            : ""}
          ${showEmergency
            ? html`<div class="emergency">
                <div class="label">${ICON.alert} Emergency only</div>
                <div class="note" style="color:#7f1d1d">Accident or someone hurt? Call the owner's emergency contact${tag.emergency_name ? html` (${tag.emergency_name})` : ""}.</div>
                <a class="btn btn-red" data-action="emergency" href="tel:${tag.emergency_phone}">${ICON.phone} Call emergency contact</a>
                ${opts.emergency
                  ? html`<a class="note" href="tel:${opts.emergency}" style="text-align:center">If someone needs medical help, call <b>${opts.emergency}</b> first.</a>`
                  : html`<p class="note" style="text-align:center;margin:0">If someone needs medical help, call your <b>local emergency number</b> first.</p>`}
              </div>`
            : ""}
        </div>
      </div>
      <p class="foot">Want one for your vehicle? <a href="${siteOrigin}/products/smart-parking-sticker">Get your Smart Parking Sticker</a></p>
    </main>
    ${opts.alerts ? html`${alertStepsStyle}${alertStepsScript(tag.id, !!opts.demo)}` : ""}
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

export const notActivatedPage = (tagId: string, accountOrigin: string, terms: Terms | null = null) =>
  layout(
    "Sticker not set up yet",
    html`<main class="wrap">
      <div class="card">
        <div class="hero">${brand}<h1>This sticker isn't set up yet</h1><p>The owner hasn't added their contact details.</p></div>
        <div class="body">
          <p class="note" style="font-size:15px;margin:0">Is this your sticker? Set it up in under a minute: sign in with Google and add your vehicle number and phone.</p>
          ${terms?.days === 0 ? html`<div class="box note" style="font-size:15px;color:var(--ink)"><b>Pay ${money(terms.price, terms.currency)} once</b> to start using it. No yearly fee.</div>` : terms ? html`<div class="box note" style="font-size:15px;color:var(--ink)"><b>Free for ${periodText(terms)}</b>, then ${money(terms.price, terms.currency)} once to keep using it. You don't pay anything now.</div>` : ""}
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
