import { html, raw } from "hono/html";
import { flashBox, shell } from "./account-views";
import { NEW_CHANNELS, saleRule, type AdminOrder, type AdminTag, type BatchStats, type Customer, type CustomerFilter, type Refund, type CustomerTag, type KeepPayment, type NumberRange, type Partner, type PartnerPayment, type Payment, type Staff } from "./admin-db";
import type { User } from "./db";
import { whatsappDigits } from "./util";
import type { Consent } from "./consent";
import { partnerAccount, type PartnerAccount, type PartnerPaid } from "./partner-account";
import { accountLines, balanceText } from "./partner-views";
import { freeState, isPaused, lastExtraDay, lastFreeDay, money as cash, periodLabel, periodOf, rupees } from "./free-period";
import { allCountries, canSell, countryName, CURRENCIES, ELSEWHERE, EUROPE, PRODUCT_IDS, PRODUCTS, type Market } from "./markets";

export type Access = { role: "owner" | "admin" | "manager"; create: boolean; money: boolean; stickers: boolean; team: boolean };
export type Page = { user: User; access: Access; siteOrigin: string; flash?: { kind: "ok" | "err"; text: string } };

export const CHANNEL_LABEL: Record<string, string> = {
  stock: "Stock for partners",
  amazon: "Amazon",
  shop: "Partner pays later",
  society: "Society or company",
  free: "Free giveaway",
  website: "Website orders to post",
  other: "Other sale",
  shop_paid: "Partner paid now",
};
export const DEAL_LABEL: Record<string, string> = { shop_paid: "Paid now", shop: "Pay later", free: "Free for customers" };
const channelLabel = (b: { channel: string; partner_id: string | null }) => (b.partner_id ? DEAL_LABEL[b.channel] : CHANNEL_LABEL[b.channel]) ?? b.channel;
/** 31 → "0031", the way it's printed on the sticker. */
export const showNumber = (n: number) => String(n).padStart(4, "0");
export const showRange = (r: { first: number; last: number }) => (r.first === r.last ? showNumber(r.first) : `${showNumber(r.first)} to ${showNumber(r.last)}`);
export const showRanges = (list: { first: number; last: number }[], max = 4) => `${list.slice(0, max).map(showRange).join(", ")}${list.length > max ? ` and ${list.length - max} more` : ""}`;
const RULE_TEXT = {
  report: "Counts as sold when you enter Amazon's sold and returned numbers.",
  activation: "Counts as sold when a customer activates the sticker.",
  upfront: "The whole batch counts as sold when you create it.",
  none: "No money is tracked here.",
};
const THEMES = [["lime", "Lime"], ["white", "White"], ["green", "Green"], ["bike", "Bike"]];

const refundPill = (o: { refund_state: number | null; refunded_inr: number }) =>
  o.refund_state === null ? "" : html`<br /><span class="pill wait">${o.refund_state ? "Refunded" : `${rupees(o.refunded_inr)} refunded`}</span>`;
/** "$4.99 (₹415)" for foreign orders, "₹99" for the rest. */
const paidText = (o: { amount: number; currency: string; amount_inr: number | null }) => cash(o.amount, o.currency) + (o.currency === "INR" ? "" : o.amount_inr ? ` (${rupees(o.amount_inr)})` : " (₹ value unknown)");
const plain = (paise: number) => (paise ? String(paise / 100) : "");
export const date = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const dateTime = (ms: number) => new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

export const STYLE = raw(`<style>
.tabs{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;margin-bottom:24px;scrollbar-width:none}.tabs a{padding:10px 16px;border-radius:12px;font-size:14px;font-weight:600;color:var(--muted);text-decoration:none;white-space:nowrap}.tabs a:hover{background:#eceff5}.tabs a[aria-current]{background:var(--ink);color:#fff}
.stats.four{grid-template-columns:repeat(2,minmax(0,1fr))}@media(min-width:760px){.stats.four{grid-template-columns:repeat(4,minmax(0,1fr))}}
.stat small{display:block;color:var(--muted);font-size:12px;margin-top:4px}
.rows{display:grid;gap:10px}.row{display:grid;gap:10px;text-decoration:none;background:#fff;border:1px solid var(--line);border-radius:16px;padding:16px}a.row:hover{border-color:#c7cdfb}
.nums{display:flex;gap:8px 20px;flex-wrap:wrap;font-size:14px}.nums span{color:var(--muted)}.nums b{color:var(--ink)}
.bar-track{height:8px;border-radius:99px;background:#e9edf4;overflow:hidden}.bar-fill{height:100%;background:var(--green)}
.owed{color:#8a5a00}select,input[type=number],input[type=search]{width:100%;padding:12px 14px;border:1px solid #cfd6e4;border-radius:12px;font:400 16px Inter,system-ui,sans-serif;background:#fff;color:var(--ink)}
textarea.note{font:400 16px Inter,system-ui,sans-serif}.designs{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}@media(min-width:640px){.designs{grid-template-columns:repeat(4,1fr)}}
.search{display:flex;gap:8px}.search input{min-width:0}.narrow{max-width:760px}
[hidden]{display:none!important}@media(max-width:899px){.first-on-phone{order:-1}}
</style>`);

const page = (p: Page, title: string, active: string, body: unknown) => {
  const tabs: [string, string, string, boolean][] = [
    ["home", "/admin", "Overview", true],
    ["batches", "/admin/batches", "Batches", true],
    ["partners", "/admin/partners", "Partners", p.access.create],
    ["customers", "/admin/customers", "Customers", p.access.team],
    ["orders", "/admin/orders", "Website orders", p.access.money],
    ["stickers", "/admin/stickers", "Find a sticker", true],
    ["countries", "/admin/countries", "Countries", p.access.team],
    ["team", "/admin/team", "Team", p.access.team],
  ];
  return shell(
    { title: `${title} · Admin`, siteOrigin: p.siteOrigin, user: p.user, admin: true },
    html`${STYLE}
      <nav class="tabs" aria-label="Admin">${tabs.filter((t) => t[3]).map(([id, href, label]) => html`<a href="${href}" ${id === active ? raw('aria-current="page"') : ""}>${label}</a>`)}</nav>
      <div class="stack" style="gap:24px">${flashBox(p.flash)}${body}</div>
      <script>
        // On a phone, bring the open tab into view.
        var tabs = document.querySelector(".tabs"), on = tabs.querySelector("[aria-current]");
        if (on) tabs.scrollLeft = on.offsetLeft - tabs.offsetLeft - 24;
        // A double tap must not create a batch or payment twice.
        document.addEventListener("submit", function (e) {
          if (e.target.dataset.sent) return e.preventDefault();
          if (e.target.method === "post") e.target.dataset.sent = "1";
        });
        window.addEventListener("pageshow", function () { document.querySelectorAll("form[data-sent]").forEach(function (f) { delete f.dataset.sent; }); });
      </script>`
  );
};

export const progress = (n: number, of: number) =>
  html`<div class="bar-track" role="img" aria-label="${n} of ${of} activated"><div class="bar-fill" style="width:${pct(n, of)}%"></div></div>`;

const batchRow = (b: BatchStats, money: boolean) => {
  const tracks = saleRule(b.channel) !== "none";
  return html`<a class="row" href="/admin/batches/${b.id}">
    <div class="split"><div><b>${b.name}</b><p class="muted">${channelLabel(b)}${b.contact_name && !b.partner_id ? ` · ${b.contact_name}` : ""} · ${date(b.created_at)}</p></div>
      ${money && tracks && !b.partner_id ? (b.my_price ? (b.due > 0 ? html`<span class="pill wait">${rupees(b.due)} due</span>` : b.earned ? html`<span class="pill on">Paid</span>` : "") : html`<span class="pill off">Price not set</span>`) : ""}</div>
    ${progress(b.activated, b.quantity)}
    <div class="nums"><span><b>${b.quantity}</b> stickers</span><span><b>${b.activated}</b> activated</span>${b.blocked ? html`<span><b>${b.blocked}</b> turned off</span>` : ""}${periodOf(b) ? html`<span>${periodLabel(b).toLowerCase()}</span>` : ""}${b.kept ? html`<span><b>${b.kept}</b> paid to keep${money ? html` (${rupees(b.kept_amount)})` : ""}</span>` : ""}${money && tracks ? html`<span><b>${rupees(b.earned)}</b> sales</span>` : ""}</div>
  </a>`;
};

// ---------------------------------------------------------------- overview

export type Totals = { tags: Record<string, number>; orders: Record<string, number>; receivedMonth: number; kept: Record<string, number>; renewals: { total: number; month: number; n: number } };

export const adminHomePage = (p: Page, t: Totals, batches: BatchStats[], r: { ready: boolean; on_free: number; sent_30: number; failing: number }, refunded: number, paid: Map<string, PartnerPaid>) => {
  const money = p.access.money;
  const batchSales = batches.reduce((n, b) => n + b.earned, 0);
  const partners = [...new Set(batches.flatMap((b) => b.partner_id ?? []))].map((id) => partnerAccount(batches.filter((b) => b.partner_id === id), paid.get(id) ?? NOTHING_PAID).balance);
  const due = batches.reduce((n, b) => n + (b.partner_id ? 0 : Math.max(0, b.due)), 0) + partners.reduce((n, x) => n + Math.max(0, x), 0);
  const weOwe = partners.reduce((n, x) => n + Math.max(0, -x), 0);
  const channels = [...new Set(batches.map((b) => b.channel))].map((channel) => {
    const list = batches.filter((b) => b.channel === channel);
    const sum = (f: (b: BatchStats) => number) => list.reduce((n, b) => n + f(b), 0);
    return { label: CHANNEL_LABEL[channel] ?? channel, made: sum((b) => b.quantity), activated: sum((b) => b.activated), sales: sum((b) => b.earned + b.kept_amount), due: list.some((b) => b.partner_id) ? 0 : sum((b) => Math.max(0, b.due)), tracks: saleRule(channel) !== "none", kept: sum((b) => b.kept_amount) };
  });
  return page(p, "Overview", "home", html`
    <div class="split" style="align-items:center"><h1>Sticker sales</h1>${p.access.create ? html`<a class="btn btn-main" href="/admin/batches/new">Create stickers</a>` : ""}</div>
    ${p.access.team && r.on_free && !r.ready ? html`<div class="flash" style="background:#fff5df;color:#8a5a00">Reminder emails are off, because the Resend key hasn't been added. ${r.on_free} sticker${r.on_free === 1 ? " is" : "s are"} in a free period.</div>` : ""}
    ${p.access.team && r.ready && r.failing ? html`<div class="flash err" role="alert">${r.failing} reminder email${r.failing === 1 ? "" : "s"} couldn't be sent in the last 2 days. Check your Resend account.</div>` : ""}
    ${money
      ? html`<section class="stats four" aria-label="Money">
          <div class="stat"><b>${rupees(t.orders.amount + batchSales + t.kept.total + t.renewals.total)}</b><span>Total sales</span></div>
          <div class="stat"><b>${rupees(t.orders.amount)}</b><span>Website</span><small>${rupees(t.orders.amount_month)} this month</small></div>
          <div class="stat"><b>${rupees(batchSales)}</b><span>Amazon, shops, societies</span><small>${rupees(t.receivedMonth)} received this month</small></div>
          <div class="stat"><b class="${due ? "owed" : ""}">${rupees(due)}</b><span>Still to collect</span>${weOwe ? html`<small>You owe partners ${rupees(weOwe)}</small>` : ""}</div>
        </section>
        ${t.kept.total ? html`<p class="muted">Total sales include <b>${rupees(t.kept.total)}</b> from customers who paid to keep a free sticker (${rupees(t.kept.month)} this month).</p>` : ""}${t.renewals.total ? html`<p class="muted">Total sales include <b>${rupees(t.renewals.total)}</b> from WhatsApp renewals (${rupees(t.renewals.month)} this month).</p>` : ""}`
      : ""}
    <section class="stats four" aria-label="Stickers">
      <div class="stat"><b>${t.tags.total}</b><span>Stickers made</span></div>
      <div class="stat"><b>${t.tags.activated}</b><span>Activated</span><small>${t.tags.activated_month} this month</small></div>
      <div class="stat"><b>${t.tags.waiting}</b><span>Not activated</span></div>
      <div class="stat"><b>${t.tags.blocked}</b><span>Turned off by us</span></div>
    </section>
    <section class="stack"><h2>By channel</h2><div class="rows">
      <div class="row"><b>Website downloads and printed orders</b>${progress(t.tags.web_activated, t.tags.web_total)}<div class="nums"><span><b>${t.tags.web_total}</b> made</span><span><b>${t.tags.web_activated}</b> activated</span>${money ? html`<span><b>${t.orders.orders}</b> orders</span><span><b>${rupees(t.orders.amount)}</b> sales</span>` : ""}</div></div>
      ${channels.map((c) => html`<div class="row"><b>${c.label}</b>${progress(c.activated, c.made)}<div class="nums"><span><b>${c.made}</b> made</span><span><b>${c.activated}</b> activated</span>${money && c.tracks ? html`<span><b>${rupees(c.sales)}</b> sales</span>${c.due ? html`<span><b>${rupees(c.due)}</b> due</span>` : ""}` : money && c.kept ? html`<span><b>${rupees(c.kept)}</b> from customers who paid to keep it</span>` : ""}</div></div>`)}
    </div></section>
    <section class="stack"><div class="split"><h2>Latest batches</h2>${batches.length > 5 ? html`<a class="btn-text" href="/admin/batches">See all ${batches.length}</a>` : ""}</div>
      ${batches.length ? html`<div class="rows">${batches.slice(0, 5).map((b) => batchRow(b, money))}</div>` : html`<div class="card empty"><h3>No batches yet</h3><p class="muted">Create stickers for Amazon, a shop, a society or to give away. No payment needed.</p></div>`}
    </section>
    ${money ? html`<p class="muted">Website sales are the amounts paid at checkout.${refunded ? html` <b>${rupees(refunded)}</b> was refunded and isn't counted.` : ""} Razorpay fees aren't subtracted.</p>` : ""}`);
};

// ---------------------------------------------------------------- batches

export const batchesPage = (p: Page, batches: BatchStats[], channel: string, used: Set<string>) =>
  page(p, "Batches", "batches", html`
    <div class="split" style="align-items:center"><h1>Batches</h1>${p.access.create ? html`<a class="btn btn-main" href="/admin/batches/new">Create stickers</a>` : ""}</div>
    <div class="chips">${[["", "All"], ...Object.entries(CHANNEL_LABEL).filter(([id]) => used.has(id))].map(([id, label]) => html`<a class="btn ${id === channel ? "btn-main" : "btn-line"}" href="/admin/batches${id ? `?channel=${id}` : ""}">${label}</a>`)}</div>
    ${batches.length ? html`<div class="rows">${batches.map((b) => batchRow(b, p.access.money))}</div>` : html`<div class="card empty"><h3>Nothing here yet</h3></div>`}`);

export type BatchForm = Record<string, string>;
const priceFields = (v: BatchForm) => html`
  <label class="field">Price the customer pays (₹)<input type="number" name="customer_price" min="0" max="100000" step="0.01" inputmode="decimal" value="${v.customer_price ?? ""}" placeholder="199" /></label>
  <label class="field">You get per sticker (₹)<input type="number" name="my_price" min="0" max="100000" step="0.01" inputmode="decimal" value="${v.my_price ?? ""}" placeholder="150" /><small>After the shop's share or Amazon's fees. Used for your sales total.</small></label>`;
const freeFields = (v: BatchForm) => html`
  <label class="field">How long are they free?<select name="free_months"><option value="">Choose one</option>${[["0d", "0 days, pay before using it"], ...[1, 2, 3, 4, 5, 6, 7].map((n) => [`${n}d`, `${n} day${n === 1 ? "" : "s"}`]), ["1", "1 month"], ["2", "2 months"], ["3", "3 months"], ["6", "6 months"], ["12", "12 months"], ["0", "Always free, no end date"]].map(([id, label]) => html`<option value="${id}" ${v.free_months === id ? "selected" : ""}>${label}</option>`)}</select><small>Starts when the customer activates the sticker.</small></label>
  <label class="field" data-ends>One-time price the customer pays<span style="display:flex;gap:8px"><select name="keep_currency" aria-label="Currency" style="width:96px;flex:none">${CURRENCIES.map((x) => html`<option ${(v.keep_currency || "INR") === x ? "selected" : ""}>${x}</option>`)}</select><input type="number" name="keep_price" min="1" max="100000" step="0.01" inputmode="decimal" value="${v.keep_price ?? ""}" placeholder="99" /></span><small>Paid once by the customer. They see it before they activate.</small></label>
  <p class="muted" data-always hidden>Customers never pay for these, so there's no price or commission.</p>
  <script>
    (function () {
      var form = document.currentScript.closest("form"), pick = form.elements.free_months;
      function show() {
        var ends = pick.value !== "" && pick.value !== "0";
        form.querySelectorAll("[data-ends]").forEach(function (el) {
          el.hidden = !ends;
          el.querySelectorAll("input, select").forEach(function (x) { x.disabled = !ends; });
        });
        form.querySelector("[data-always]").hidden = pick.value !== "0";
      }
      pick.addEventListener("change", show);
      document.addEventListener("DOMContentLoaded", show);
    })();
  </script>`;
const whoFields = (v: BatchForm) => html`
  <label class="field">Batch name<input type="text" name="name" maxlength="80" required value="${v.name ?? ""}" placeholder="Sharma Auto, January" /></label>
  <label class="field">Who is it for? (optional)<input type="text" name="contact_name" maxlength="80" value="${v.contact_name ?? ""}" placeholder="Shop, society or person" /></label>
  <label class="field">Their phone (optional)<input type="tel" name="contact_phone" maxlength="20" value="${v.contact_phone ?? ""}" placeholder="+919876543210" /></label>
  <label class="field">Note (optional)<textarea class="note" name="note" rows="2" maxlength="300">${v.note ?? ""}</textarea></label>`;

const commissionField = (v: BatchForm) => html`<label class="field" data-ends>Commission per sticker (₹, optional)<input type="number" name="commission" min="0" max="100000" step="0.01" inputmode="decimal" value="${v.commission ?? ""}" placeholder="40" /><small>Earned only when a customer pays to keep the sticker.</small></label>`;
const rangeFields = (v: BatchForm) => html`<div class="fields" style="grid-template-columns:1fr 1fr"><label class="field">From number<input type="text" name="from" inputmode="numeric" maxlength="9" required value="${v.from ?? ""}" placeholder="0031" /></label><label class="field">To number<input type="text" name="to" inputmode="numeric" maxlength="9" value="${v.to ?? ""}" placeholder="0060" /></label></div>`;

const NEW_TEXT: Record<(typeof NEW_CHANNELS)[number], [string, string]> = {
  stock: ["Stock for partners", "For shops, salespeople and societies. You choose the price or free trial when you give them out."],
  amazon: ["Amazon", "Counts as sold when you enter Amazon's numbers."],
  free: ["Free giveaway by me", "You hand them out yourself. Choose the free trial now."],
  website: ["Website orders to post", "Printed stickers you post to people who ordered on your website."],
};
export const newBatchPage = (p: Page, v: BatchForm = {}) =>
  page(p, "Create stickers", "batches", html`<div class="stack narrow">
    <h1>Create stickers</h1>
    <p class="muted">No payment is taken. You get a print file with a different QR on every sticker. Whoever scans one first and signs in can activate it.</p>
    <form class="stack" method="post" action="/admin/batches" id="create">
      <fieldset class="card"><legend>What are they for?</legend>
        ${NEW_CHANNELS.filter((id) => id !== "free" || p.access.money).map((id) => html`<label class="check"><input type="radio" name="channel" value="${id}" required ${(v.channel || "stock") === id ? "checked" : ""} /><span><b>${NEW_TEXT[id][0]}</b><br /><span class="muted">${NEW_TEXT[id][1]}</span></span></label>`)}
        <label class="field">Batch name<input type="text" name="name" maxlength="80" required value="${v.name ?? ""}" placeholder="January stock" /></label>
        <label class="field">Note (optional)<textarea class="note" name="note" rows="2" maxlength="300">${v.note ?? ""}</textarea></label>
      </fieldset>
      <fieldset class="card"><legend>Stickers</legend>
        <label class="field">How many?<input type="number" name="quantity" min="1" max="500" required inputmode="numeric" value="${v.quantity ?? ""}" placeholder="50" /><small>Up to 500 in one batch.</small></label>
        <div class="designs" role="radiogroup" aria-label="Design">${THEMES.map(([id, label]) => html`<label class="check"><input type="radio" name="theme" value="${id}" ${(v.theme || "lime") === id ? "checked" : ""} style="width:20px;height:20px;margin:0;accent-color:var(--brand)" /><span>${label}</span></label>`)}</div>
      </fieldset>
      ${p.access.money ? html`<fieldset class="card" id="price"><legend>Price</legend><div class="fields pair">${priceFields(v)}</div><p class="muted">You can leave these empty and fill them in later.</p></fieldset>
        <fieldset class="card" id="free"><legend>Free period</legend><div class="fields pair">${freeFields(v)}</div><p class="muted">After a free period in months they get 7 extra days. A trial in days has no extra days. Then Call, WhatsApp and Email pause until they pay. The emergency contact keeps working.</p></fieldset>
        <script>
          (function () {
            var form = document.getElementById("create");
            function show() {
              var v = form.elements.channel.value, free = v === "free";
              document.getElementById("price").hidden = v !== "amazon";
              document.getElementById("free").hidden = !free;
              document.querySelector("[name=free_months]").required = free;
            }
            form.addEventListener("change", show); show();
          })();
        </script>` : ""}
      <button class="btn btn-main btn-big" type="submit">Create stickers</button>
    </form></div>`);

export const batchPage = (p: Page, b: BatchStats, payments: Payment[], printUrl: string, kept: KeepPayment[], o: { printed: { batch_id: string | null }[]; numbers: { first: number; last: number }[] }) => {
  const rule = saleRule(b.channel);
  const money = p.access.money && rule !== "none";
  const unused = b.quantity - b.activated - b.blocked;
  const partner = !!b.partner_id;
  const given = o.printed.filter((t) => t.batch_id !== b.id).length;
  const mayGive = p.access.create && p.access.money;
  return page(p, b.name, "batches", html`
    <nav class="crumbs" aria-label="Breadcrumb">${partner && p.access.create ? html`<a href="/admin/partners/${b.partner_id}">← ${b.contact_name}</a>` : html`<a href="/admin/batches">← Batches</a>`}</nav>
    <div class="split" style="align-items:center"><div><h1>${b.name}</h1><p class="muted" style="margin-top:6px">${channelLabel(b)} · ${partner ? "given" : "made"} ${date(b.created_at)}${b.created_by ? ` by ${b.created_by}` : ""}${o.numbers.length ? html`<br />Numbers ${showRanges(o.numbers)}` : ""}</p></div>
      <div class="actions">${partner ? "" : html`<a class="btn btn-main" href="${printUrl}" target="_blank" rel="noopener">Print files</a>`}${partner && mayGive && unused > 0 ? html`<a class="btn btn-line" href="#numbers">Take back</a>` : ""}<a class="btn btn-line" href="/admin/batches/${b.id}/stickers.csv">List (CSV)</a></div></div>
    <section class="stats four"><div class="stat"><b>${b.quantity}</b><span>Stickers</span></div><div class="stat"><b>${b.activated}</b><span>Activated (${pct(b.activated, b.quantity)}%)</span></div><div class="stat"><b>${Math.max(0, unused)}</b><span>Not activated</span></div><div class="stat"><b>${b.blocked}</b><span>Turned off</span></div></section>
    ${given || b.channel === "stock" ? html`<section class="card split" style="align-items:center"><p>${given ? html`<b>${given}</b> of the ${o.printed.length} printed are with partners. <b>${b.quantity}</b> are still here.` : html`Nobody has these yet. Keep them in number order, so handing them out is quick.`}</p>${mayGive && b.channel === "stock" && unused > 0 ? html`<a class="btn btn-main" href="/admin/partners/give">Give stickers</a>` : ""}</section>` : ""}
    <div class="two"><div class="stack">
      ${periodOf(b) || b.on_free || b.ended || b.kept ? html`<section class="card stack"><h2>Free period</h2>
        <p>${periodOf(b) ? html`New activations: <b>${periodLabel(b).toLowerCase()}</b>${p.access.money ? html`, <b>${cash(b.keep_price, b.keep_currency)}</b> once` : ""}.` : "New activations have no end date."}</p>
        <div class="list"><div><span class="muted">In their free period</span><b>${b.on_free}</b></div><div><span class="muted">Ended, refunded or not paid yet</span><b>${b.ended}</b></div><div><span class="muted">Paid to keep it</span><b>${b.kept}</b></div>${p.access.money ? html`<div><span class="muted">Received from them</span><b>${rupees(b.kept_amount)}</b></div>${b.commission ? html`<div><span class="muted">Commission earned</span><b>${b.kept} × ${rupees(b.commission)} = ${rupees(b.commission_earned)}</b></div>` : ""}` : ""}</div>
        ${kept.length ? html`<details class="more"><summary>Payments</summary><div class="rows" style="margin-top:8px">${kept.map((k) => html`<div class="split" style="border-top:1px solid var(--line);padding-top:8px"><div><a href="/admin/stickers?q=${k.tag_id}"><code>${k.tag_id}</code></a><p class="muted" style="overflow-wrap:anywhere">${dateTime(k.paid_at)} · ${k.payment_id}</p></div><b>${cash(k.amount, k.currency)}</b></div>`)}</div></details>` : ""}</section>` : ""}
      ${money ? html`<section class="card stack"><h2>Money</h2>
        <div class="list"><div><span class="muted">Sold</span><b>${b.counted} × ${rupees(b.my_price)}</b></div><div><span class="muted">Sales</span><b>${rupees(b.earned)}</b></div>${partner ? "" : html`<div><span class="muted">Received</span><b>${rupees(b.received)}</b></div>`}<div ${partner ? "hidden" : ""}><span class="muted">${b.due < 0 ? "Paid extra" : "Still to collect"}</span><b class="${b.due > 0 ? "owed" : ""}">${rupees(Math.abs(b.due))}</b></div></div>
        <p class="muted">${partner && rule === "upfront" ? "They pay for all of them when they take them." : RULE_TEXT[rule]}</p>
        ${rule === "report" ? html`<form class="stack" method="post" action="/admin/batches/${b.id}/sold"><div class="fields pair"><label class="field">Total sold so far<input type="number" name="sold" min="0" max="${b.quantity}" required inputmode="numeric" value="${b.sold}" /></label><label class="field">Total returned<input type="number" name="returned" min="0" max="${b.quantity}" required inputmode="numeric" value="${b.returned}" /></label></div><div class="actions"><button class="btn btn-line" type="submit">Save Amazon numbers</button></div></form>` : ""}
      </section>
      ${partner ? html`<p class="muted">Payments and the balance for all their stickers are on <a href="/admin/partners/${b.partner_id}#pay">${b.contact_name}'s page</a>.</p>` : html`<section class="card stack"><h2>Payments received</h2>
        <form class="stack" method="post" action="/admin/batches/${b.id}/payments"><div class="fields pair"><label class="field">Amount (₹)<input type="number" name="amount" min="0.01" max="1000000" step="0.01" required inputmode="decimal" /></label><label class="field">Note (optional)<input type="text" name="note" maxlength="120" placeholder="UPI, cash…" /></label></div><div class="actions"><button class="btn btn-main" type="submit">Add payment</button></div></form>
        ${payments.length ? html`<div class="rows">${payments.map((x) => html`<div class="split" style="border-top:1px solid var(--line);padding-top:10px;align-items:center"><div>${x.cancelled_at ? html`<s>${rupees(x.amount)}</s> <span class="pill off">Cancelled</span>` : html`<b>${rupees(x.amount)}</b>`}<p class="muted">${date(x.created_at)}${x.note ? ` · ${x.note}` : ""} · ${x.created_by}</p></div>${x.cancelled_at ? "" : html`<form method="post" action="/admin/batches/${b.id}/payments/${x.id}/cancel"><button class="btn btn-text" type="submit">Cancel</button></form>`}</div>`)}</div>` : html`<p class="muted">None yet.</p>`}
      </section>`}` : ""}
      ${p.access.create ? html`<form class="card stack" method="post" action="/admin/batches/${b.id}"><h2>${partner ? "Details and deal" : "Details"}</h2>${partner || b.channel === "stock" ? html`<input type="hidden" name="contact_name" value="${b.contact_name}" /><input type="hidden" name="contact_phone" value="${b.contact_phone}" /><label class="field">Name<input type="text" name="name" maxlength="80" required value="${b.name}" /></label><label class="field">Note (optional)<textarea class="note" name="note" rows="2" maxlength="300">${b.note}</textarea></label>` : whoFields({ name: b.name, contact_name: b.contact_name, contact_phone: b.contact_phone, note: b.note })}
        ${p.access.money && rule !== "none" ? (b.locked ? html`<p>The customer pays <b>${rupees(b.customer_price)}</b> and you get <b>${rupees(b.my_price)}</b>.</p><p class="muted">These prices are fixed now, because ${rule === "upfront" ? "a payment is recorded" : "stickers have been sold"}. Use a new price for the next lot.</p>` : html`<div class="fields pair">${priceFields({ customer_price: plain(b.customer_price), my_price: plain(b.my_price) })}</div><p class="muted">You can change these until the first ${rule === "upfront" ? "payment" : "sale"}. After that they're fixed.</p>`) : ""}
        ${p.access.money && b.channel === "free" ? html`<div class="fields pair">${freeFields({ free_months: b.free_days === null ? String(b.free_months) : `${b.free_days}d`, keep_price: plain(b.keep_price), keep_currency: b.keep_currency })}${partner ? (b.locked ? html`<p class="muted">Commission is fixed at ${rupees(b.commission)} for each customer who pays.</p>` : commissionField({ commission: plain(b.commission) })) : ""}</div><p class="muted">Changes apply to stickers activated from now on. Customers who already activated keep what they were shown.</p>` : ""}
        <div class="actions"><button class="btn btn-main" type="submit">Save</button></div></form>`
        : html`<section class="card stack"><h2>Details</h2><p>${b.contact_name || "No contact added"}</p>${b.note ? html`<p class="muted">${b.note}</p>` : ""}</section>`}
    </div>
    <aside class="stack">${o.numbers.length && b.quantity > 0 && ((partner && mayGive) || p.access.stickers) ? html`<section class="card stack" id="numbers" style="scroll-margin-top:84px"><h2>${partner ? "Returned or lost" : "Lost some?"}</h2><p class="muted">${partner && mayGive ? html`<b>Take back</b> puts unused stickers in your stock again. ` : ""}${p.access.stickers ? html`<b>Turn off</b> stops lost ones from being activated. ` : ""}Activated stickers never change.</p>
      <form class="stack" method="post" action="/admin/batches/${b.id}/numbers">${rangeFields({})}<div class="actions">${partner && mayGive ? html`<button class="btn btn-main" type="submit" name="action" value="back">Take back</button>` : ""}${p.access.stickers ? html`<button class="btn btn-danger" type="submit" name="action" value="lost">Turn off</button>` : ""}</div></form></section>` : ""}
      ${p.access.stickers ? html`<section class="card stack"><h2>${o.numbers.length ? "Turn off all unused" : "Lost or returned stock?"}</h2><p class="muted">Turn off every sticker in this batch that nobody has activated. Active customers aren't affected.</p>
      ${unused > 0 ? html`<form class="stack" method="post" action="/admin/batches/${b.id}/unused"><input type="hidden" name="block" value="1" /><label class="check"><input type="checkbox" name="sure" value="1" required /><span>Yes, turn off ${unused} unused stickers</span></label><button class="btn btn-danger" type="submit">Turn off unused</button></form>` : ""}
      ${b.blocked ? html`<form method="post" action="/admin/batches/${b.id}/unused"><button class="btn btn-line" type="submit">Turn unused stickers back on</button></form>` : ""}
      ${unused <= 0 && !b.blocked ? html`<p class="muted">Every sticker in this batch is activated.</p>` : ""}</section>` : ""}
      ${p.access.team && !partner ? html`<section class="card stack"><h2>Delete batch</h2>${
        given
          ? html`<p class="muted">This batch can't be deleted because partners have stickers from it.</p>`
          : b.activated || b.sold || b.received
          ? html`<p class="muted">This batch can't be deleted because ${b.activated ? "customers have activated stickers from it" : b.sold ? "it has Amazon sales" : "it has a payment. Cancel the payment first if it was a mistake"}.${b.activated || b.sold ? " You can turn off its unused stickers instead." : ""}</p>`
          : html`<p class="muted">For tests and mistakes. If any were printed, their QR codes will never work again.</p>
            <form class="stack" method="post" action="/admin/batches/${b.id}/delete"><label class="check"><input type="checkbox" name="sure" value="1" required /><span>Yes, delete this batch and its ${b.quantity} stickers for good</span></label><button class="btn btn-danger" type="submit">Delete batch</button></form>`
      }</section>` : ""}
      <section class="card stack"><h2>Batch ID</h2><p><code>${b.id}</code></p></section></aside></div>`);
};

// ---------------------------------------------------------------- partners

const KIND_LABEL: Record<string, string> = { shop: "Shop", salesperson: "Salesperson", other: "Society or other" };
const total = (list: BatchStats[], f: (b: BatchStats) => number) => list.reduce((n, b) => n + f(b), 0);
const duePill = (due: number) => (due > 0 ? html`<span class="pill wait">Owes you ${rupees(due)}</span>` : due < 0 ? html`<span class="pill wait">You owe ${rupees(-due)}</span>` : "");
const partnerNums = (s: PartnerAccount) => html`<div class="nums"><span><b>${s.given}</b> given</span><span><b>${s.activated}</b> activated</span><span><b>${s.left}</b> left</span>${s.off ? html`<span><b>${s.off}</b> turned off</span>` : ""}${s.hasFree || s.kept ? html`<span><b>${s.kept}</b> paid to keep</span>` : ""}</div>`;
const NOTHING_PAID: PartnerPaid = { in: 0, out: 0 };
const giveButton = (p: Page, to = "") => (p.access.money ? html`<a class="btn btn-main" href="/admin/partners/give${to ? `?to=${to}` : ""}">Give stickers</a>` : "");

const partnerFields = (v: BatchForm) => html`
  <label class="field">Name<input type="text" name="name" maxlength="80" required value="${v.name ?? ""}" placeholder="Sharma Auto" /></label>
  <label class="field">They are a<select name="kind">${Object.entries(KIND_LABEL).map(([id, label]) => html`<option value="${id}" ${v.kind === id ? "selected" : ""}>${label}</option>`)}</select></label>
  <label class="field">Phone (optional)<input type="tel" name="phone" maxlength="20" value="${v.phone ?? ""}" placeholder="+919876543210" /></label>
  <label class="field">Their Gmail (optional)<input type="email" name="email" maxlength="120" value="${v.email ?? ""}" placeholder="name@gmail.com" /><small>They sign in with this to see their own page.</small></label>
  <label class="field">Note (optional)<textarea class="note" name="note" rows="2" maxlength="300">${v.note ?? ""}</textarea></label>`;

export const partnersPage = (p: Page, partners: Partner[], batches: BatchStats[], ready: NumberRange[], numbers: NumberRange[], loose: { id: string; serial: number }[], paid: Map<string, PartnerPaid>) => {
  const stock = total(batches.filter((b) => b.channel === "stock"), (b) => b.quantity - b.activated - b.blocked);
  const owner = new Map(batches.map((b) => [b.id, b.partner_id]));
  const rows = partners.map((x) => ({ x, s: partnerAccount(batches.filter((b) => b.partner_id === x.id), paid.get(x.id) ?? NOTHING_PAID), numbers: numbers.filter((r) => owner.get(r.key) === x.id) }));
  return page(p, "Partners", "partners", html`
    <div class="split" style="align-items:center"><div><h1>Partners</h1><p class="muted" style="margin-top:6px">Shops and salespeople who sell or give out your stickers.</p></div><div class="actions">${partners.length && stock ? giveButton(p) : ""}<a class="btn ${partners.length ? "btn-line" : "btn-main"}" href="/admin/partners/new">Add partner</a></div></div>
    <section class="stats" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div class="stat"><b>${stock}</b><span>In your stock, ready to give</span></div><div class="stat"><b>${rows.reduce((n, r) => n + r.s.given, 0)}</b><span>With partners</span></div></section>
    ${stock ? html`<p class="muted">Ready to give: ${readyText(ready)}</p>` : html`<div class="card stack"><p>You have no stock yet. Create stickers, choose <b>Stock for partners</b>, and print them.</p><div class="actions"><a class="btn btn-line" href="/admin/batches/new">Create stickers</a></div></div>`}
    ${loose.length ? html`<div class="flash" style="background:#fff5df;color:#8a5a00"><b>Activated, but not handed out:</b> ${loose.map((t, i) => html`${i ? ", " : ""}<a href="/admin/stickers?q=${t.id}">${showNumber(t.serial)}</a>`)}. They work for the customer. If a partner sold them, give those numbers to that partner now and they'll count.</div>` : ""}
    ${rows.length ? html`<div class="rows">${rows.map(({ x, s, numbers }) => html`<a class="row" href="/admin/partners/${x.id}">
      <div class="split" style="flex-wrap:nowrap"><div><b>${x.name}</b><p class="muted">${KIND_LABEL[x.kind]}${numbers.length ? ` · ${showRanges(numbers, 3)}` : ""}</p></div>${p.access.money && s.balance ? duePill(s.balance) : x.active ? "" : html`<span class="pill off">Stopped</span>`}</div>
      ${progress(s.activated, s.given)}${partnerNums(s)}</a>`)}</div>` : html`<div class="card empty"><h3>No partners yet</h3><p class="muted">Add a shop or salesperson, then give them stickers from your stock.</p></div>`}`);
};
const readyText = (ready: NumberRange[]) => [...new Set(ready.map((r) => r.key))].map((theme) => `${THEMES.find((t) => t[0] === theme)?.[1] ?? theme} ${showRanges(ready.filter((r) => r.key === theme))}`).join(" · ");

export const newPartnerPage = (p: Page, v: BatchForm = {}) =>
  page(p, "Add partner", "partners", html`<div class="stack narrow"><nav class="crumbs" aria-label="Breadcrumb"><a href="/admin/partners">← Partners</a></nav><h1>Add partner</h1>
    <form class="card stack" method="post" action="/admin/partners">${partnerFields(v)}<button class="btn btn-main btn-big" type="submit">Add partner</button></form></div>`);

/** One number box with ₹ or % next to it. */
const shareField = (label: string, name: "keeps" | "commission", v: BatchForm, help?: string) => html`<label class="field" ${name === "commission" ? "data-ends" : ""}>${label}<span style="display:flex;gap:8px"><input type="number" name="${name}" min="0" max="100000" step="0.01" inputmode="decimal" value="${v[name] ?? ""}" style="min-width:0" /><select name="${name}_unit" aria-label="${label}: rupees or percent" style="width:72px;flex:none;padding-left:12px;padding-right:6px"><option value="amount">₹</option><option value="percent" ${v[`${name}_unit`] === "percent" ? "selected" : ""}>%</option></select></span>${help ? html`<small>${help}</small>` : ""}</label>`;

export const givePage = (p: Page, partners: Partner[], ready: NumberRange[], v: BatchForm) =>
  page(p, "Give stickers", "partners", html`<div class="stack narrow"><nav class="crumbs" aria-label="Breadcrumb"><a href="/admin/partners">← Partners</a></nav><h1>Give stickers</h1>
    ${!partners.length || !ready.length
      ? html`<div class="card stack"><p>${partners.length ? "You have no stock to give. Create stickers and choose Stock for partners." : "Add the shop or salesperson first."}</p><div class="actions"><a class="btn btn-main" href="${partners.length ? "/admin/batches/new" : "/admin/partners/new"}">${partners.length ? "Create stickers" : "Add partner"}</a></div></div>`
      : html`<form class="stack" method="post" action="/admin/partners/give" id="give">
      <fieldset class="card"><legend>Stickers</legend>
        <label class="field">Who is taking them?<select name="partner" required><option value="">Choose one</option>${partners.map((x) => html`<option value="${x.id}" ${x.id === v.partner ? "selected" : ""}>${x.name}</option>`)}</select></label>
        ${rangeFields(v)}<p class="muted">Ready to give: ${readyText(ready)}</p></fieldset>
      <fieldset class="card"><legend>Deal</legend>
        ${[["now", "Paid now", "They pay you for all of them today."], ["later", "Pay later", "They owe you when a customer activates one."], ["free", "Free for customers", "Always free, or a free trial and then they pay online. You choose below."]].map(([id, label, text]) => html`<label class="check"><input type="radio" name="deal" value="${id}" required ${v.deal === id ? "checked" : ""} /><span><b>${label}</b><br /><span class="muted">${text}</span></span></label>`)}
        <div class="stack" id="sale"><div class="fields" style="grid-template-columns:1fr 1fr"><label class="field">Customer pays (₹)<input type="number" name="customer_price" min="0.01" max="100000" step="0.01" inputmode="decimal" value="${v.customer_price ?? ""}" /></label>${shareField("Partner keeps", "keeps", v)}</div><p class="muted" id="sum" aria-live="polite">Both are for one sticker. You get the rest.</p></div>
        <div class="stack" id="free"><div class="fields pair">${freeFields(v)}${shareField("Commission per sticker (optional)", "commission", v, "Earned only when a customer pays to keep the sticker.")}</div><p class="muted" id="earns" aria-live="polite"></p></div>
        <label class="field">Note (optional)<input type="text" name="note" maxlength="300" value="${v.note ?? ""}" /></label></fieldset>
      <button class="btn btn-main btn-big" type="submit">Give stickers</button>
      </form>
      <script>
        (function () {
          var f = document.getElementById("give"), q = function (n) { return f.elements[n]; };
          var money = function (n) { return "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 }); };
          function show() {
            var deal = q("deal").value, sale = deal === "now" || deal === "later";
            document.getElementById("sale").hidden = !sale;
            document.getElementById("free").hidden = deal !== "free";
            q("customer_price").required = sale; q("free_months").required = deal === "free";
            var a = parseInt(q("from").value, 10), b = q("to").value ? parseInt(q("to").value, 10) : a, n = b >= a ? b - a + 1 : 0;
            f.querySelector("button[type=submit]").textContent = n ? "Give " + n + " sticker" + (n === 1 ? "" : "s") : "Give stickers";
            // Same rounding as the server: a percentage becomes whole rupees.
            function part(name, price) {
              var v = Number(q(name).value), pct = q(name + "_unit").value === "percent";
              q(name).max = pct ? 100 : 100000;
              return pct ? Math.round((Math.round(price * 100) * Math.round(v * 100)) / 1000000) : v;
            }
            var price = Number(q("customer_price").value), keeps = part("keeps", price), mine = price - keeps;
            var rupee = q("keep_currency").value === "INR", keep = Number(q("keep_price").value), earns = part("commission", keep);
            var pctOnly = q("commission_unit").value === "percent";
            document.getElementById("earns").textContent = q("commission").disabled || !q("commission").value ? "" : pctOnly && !rupee ? "A percentage works only when the customer pays in ₹. Type the commission in ₹ instead." : earns && (keep || !pctOnly) ? "Partner earns " + money(earns) + " for each customer who pays." : "";
            document.getElementById("sum").textContent = price && mine > 0 && q("keeps").value ? "Partner keeps " + money(keeps) + ", you get " + money(mine) + " for each one" + (n && deal === "now" ? ". Collect " + money(mine * n) + " now." : " sold.") : "Both are for one sticker. You get the rest.";
          }
          f.addEventListener("input", show); f.addEventListener("change", show); show();
        })();
      </script>`}</div>`);

export const partnerPage = (p: Page, x: Partner, batches: BatchStats[], numbers: NumberRange[], payments: PartnerPayment[], s: PartnerAccount, pageUrl: string) => {
  const money = p.access.money;
  const deal = (b: BatchStats) => b.channel === "free"
    ? `${periodLabel(b)}${b.commission ? `, commission ${rupees(b.commission)}` : ""}`
    : `Customer pays ${rupees(b.customer_price)}, you get ${rupees(b.my_price)}`;
  const wa = whatsappDigits(x.phone);
  const invite = `Hi ${x.name}, you can see your stickers, sales and payments here any time: ${pageUrl}\n\nSign in with ${x.email}`;
  return page(p, x.name, "partners", html`<nav class="crumbs" aria-label="Breadcrumb"><a href="/admin/partners">← Partners</a></nav>
    <div class="split" style="align-items:center"><div><h1>${x.name}</h1><p class="muted" style="margin-top:6px">${[KIND_LABEL[x.kind], x.phone, x.email].filter(Boolean).join(" · ")}</p></div><div class="actions" style="align-items:center">${x.active ? giveButton(p, x.id) : html`<span class="pill off">Stopped</span>`}${money ? html`<a class="btn btn-line" href="#pay">Add payment</a>` : ""}</div></div>
    <section class="stats four"><div class="stat"><b>${s.given}</b><span>Given</span></div><div class="stat"><b>${s.activated}</b><span>Activated</span></div><div class="stat"><b>${s.left}</b><span>Left with them</span></div>${money ? html`<div class="stat"><b class="${s.balance ? "owed" : ""}">${rupees(Math.abs(s.balance))}</b><span>${balanceText(s.balance, "admin")}</span></div>` : ""}</section>
    <div class="two"><div class="stack"><section class="stack"><h2>Stickers given</h2>${batches.length ? html`<div class="rows">${batches.map((b) => html`<a class="row" href="/admin/batches/${b.id}">
      <div><b>${b.quantity ? showRanges(numbers.filter((r) => r.key === b.id)) : "All taken back"}</b><p class="muted">${channelLabel(b)} · ${date(b.created_at)}${money ? html`<br />${deal(b)}` : ""}</p></div>
      ${b.quantity ? html`${progress(b.activated, b.quantity)}${partnerNums(partnerAccount([b], NOTHING_PAID))}` : ""}</a>`)}</div><p class="muted">Open one to take stickers back or turn off lost ones.</p>` : html`<div class="card empty"><h3>Nothing given yet</h3></div>`}</section>
    ${money ? html`<section class="card stack"><h2>Money</h2>${accountLines(s, "admin")}<p class="muted">They've earned ${rupees(s.earned)} so far. They see these same figures.</p></section>
    <section class="card stack" id="pay" style="scroll-margin-top:84px"><h2>Payments</h2>
      <form class="stack" method="post" action="/admin/partners/${x.id}/payments"><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${[["in", "They paid you"], ["out", "You paid them"]].map(([id, label]) => html`<label class="check"><input type="radio" name="direction" value="${id}" required ${(s.balance < 0 ? "out" : "in") === id ? "checked" : ""} /><span>${label}</span></label>`)}</div>
        <div class="fields pair"><label class="field">Amount (₹)<input type="number" name="amount" min="0.01" max="1000000" step="0.01" required inputmode="decimal" /></label><label class="field">Note (optional)<input type="text" name="note" maxlength="120" placeholder="UPI, cash…" /><small>The partner can see this.</small></label></div><div class="actions"><button class="btn btn-main" type="submit">Add payment</button></div></form>
      ${payments.length ? html`<div class="rows">${payments.map((m) => html`<div class="split" style="border-top:1px solid var(--line);padding-top:10px;align-items:center;flex-wrap:nowrap"><div>${m.cancelled_at ? html`<s>${rupees(m.amount)}</s> <span class="pill off">Cancelled</span>` : html`<b>${rupees(m.amount)}</b>`} ${m.direction === "in" ? "from them" : "to them"}<p class="muted" style="overflow-wrap:anywhere">${date(m.created_at)}${m.note ? ` · ${m.note}` : ""} · ${m.created_by}</p></div>${m.cancelled_at ? "" : html`<form method="post" action="/admin/partners/${x.id}/payments/${m.key}/cancel"><button class="btn btn-text" type="submit">Cancel</button></form>`}</div>`)}</div>` : html`<p class="muted">None yet.</p>`}</section>` : ""}</div>
    <aside class="stack">${money ? html`<section class="card stack"><h2>Their own page</h2>${!x.active ? html`<p class="muted">They're stopped, so they can't open it.</p>` : x.email ? html`<p class="muted">They sign in at <b style="overflow-wrap:anywhere">${pageUrl.replace(/^https?:\/\//, "")}</b> with ${x.email}. They see only their own numbers, never customers' details.</p>` : html`<p class="muted">Add their Gmail under Details, so they can sign in and see their own stickers, sales and payments.</p>`}
      <div class="actions">${x.active && x.email && wa ? html`<a class="btn btn-main" href="https://wa.me/${wa}?text=${encodeURIComponent(invite)}" target="_blank" rel="noopener">Send link on WhatsApp</a>` : ""}<a class="btn btn-line" href="/admin/partners/${x.id}/page">See their page</a></div></section>` : ""}
      <form class="card stack" method="post" action="/admin/partners/${x.id}"><h2>Details</h2>${partnerFields({ name: x.name, kind: x.kind, phone: x.phone, email: x.email, note: x.note })}<div class="actions"><button class="btn btn-line" type="submit">Save</button></div></form>
      <form class="card stack" method="post" action="/admin/partners/${x.id}/active"><input type="hidden" name="active" value="${x.active ? "0" : "1"}" /><p class="muted">${x.active ? "Not working with them any more? Stop them here. Their login stops, their records stay, and stickers already sold keep working." : "You've stopped them. You can still add payments."}</p><div class="actions"><button class="btn ${x.active ? "btn-danger" : "btn-line"}" type="submit">${x.active ? "Stop" : "Start again"}</button></div></form></aside></div>`);
};

// ---------------------------------------------------------------- orders

export const ordersPage = (p: Page, orders: AdminOrder[], refunds: Refund[], pageNo: number, more: boolean) =>
  page(p, "Website orders", "orders", html`<div class="split" style="align-items:center"><div><h1>Website orders</h1><p class="muted" style="margin-top:6px">Delivery addresses for printed orders are in your support inbox. Refunds you make in Razorpay show here within an hour.</p></div><form method="post" action="/admin/refunds/check"><button class="btn btn-line" type="submit">Check refunds now</button></form></div>
    ${orders.length ? html`<div class="rows">${orders.map((o) => html`<div class="row"><div class="split"><div><b>${o.quantity} × ${o.delivery === "physical" ? "printed" : "download"}</b><p class="muted">${dateTime(o.created_at)} · ${o.theme}${o.country ? ` · ${countryName(o.country)}` : ""}</p></div><div style="text-align:right"><b>${o.refund_state === 1 ? html`<s>${paidText(o)}</s>` : paidText(o)}</b>${refundPill(o)}</div></div>
      <div class="nums">${o.total ? html`<span><b>${o.set_up}</b> of ${o.total} activated</span>` : html`<span>Post from your printed stock</span>`}<span style="overflow-wrap:anywhere">${o.emails ?? ""}</span><span>${o.buyer_phone}</span></div><p class="muted"><code style="overflow-wrap:anywhere">${o.id}</code></p></div>`)}</div>` : html`<div class="card empty"><h3>No orders here</h3></div>`}
    <div class="actions">${pageNo > 1 ? html`<a class="btn btn-line" href="/admin/orders?page=${pageNo - 1}">Newer</a>` : ""}${more ? html`<a class="btn btn-line" href="/admin/orders?page=${pageNo + 1}">Older</a>` : ""}</div>
    ${refunds.length ? html`<section class="stack"><h2>Latest refunds</h2><div class="rows">${refunds.map((r) => html`<div class="row"><div class="split"><div><b>${r.tag_id ? html`${r.whatsapp ? "WhatsApp year for sticker" : "Payment to keep sticker"} <a href="/admin/stickers?q=${r.tag_id}"><code>${r.tag_id}</code></a>` : "Website order"}</b><p class="muted">${dateTime(r.created_at)} · ${r.whatsapp ? (r.full ? "Full refund, that year is taken back" : "Part refund") : r.full ? "Full refund, paused until paid again" : "Part refund, stickers keep working"}</p></div><b>${cash(r.amount, r.currency)}</b></div><p class="muted" style="overflow-wrap:anywhere"><code>${r.order_id}</code> · <code>${r.payment_id}</code></p></div>`)}</div></section>` : ""}`);

// ---------------------------------------------------------------- customers

const who = (c: Customer) => c.name || c.email || c.phone || "Website buyer";
const FILTER_LABEL: Record<CustomerFilter, string> = { all: "All", stickers: "Has a sticker", free: "In free period", unpaid: "Ended, refunded or not paid yet", none: "No sticker set up", email: "Said yes to offers by email", whatsapp: "Said yes to offers by WhatsApp" };

export const customersPage = (
  p: Page,
  list: Customer[],
  counts: Record<"total" | "month" | "active" | "unpaid", number>,
  o: { q: string; filter: CustomerFilter; country: string; countries: { country: string; n: number }[]; pageNo: number; more: boolean }
) => {
  const link = (filter: string, pageNo = 1) => `/admin/customers?${new URLSearchParams({ ...(o.q ? { q: o.q } : {}), ...(filter !== "all" ? { show: filter } : {}), ...(o.country ? { country: o.country } : {}), ...(pageNo > 1 ? { page: String(pageNo) } : {}) })}`;
  return page(p, "Customers", "customers", html`<h1>Customers</h1>
    <section class="stats four"><div class="stat"><b>${counts.total}</b><span>Customers</span></div><div class="stat"><b>${counts.month}</b><span>New this month</span></div><div class="stat"><b>${counts.active}</b><span>With a working sticker</span></div><div class="stat"><b class="${counts.unpaid ? "owed" : ""}">${counts.unpaid}</b><span>Ended, refunded or not paid yet</span></div></section>
    <form class="stack" method="get" action="/admin/customers" id="find">
      <div class="search"><input type="search" name="q" value="${o.q}" maxlength="80" aria-label="Search customers" placeholder="Name, email, phone or vehicle" /><button class="btn btn-main" type="submit">Find</button></div>
      <div class="fields pair"><select name="show" aria-label="Show">${Object.entries(FILTER_LABEL).map(([id, label]) => html`<option value="${id}" ${id === o.filter ? "selected" : ""}>${label}</option>`)}</select>
      ${o.countries.length > 1 || o.country ? html`<select name="country" aria-label="Country"><option value="">All countries</option>${o.countries.map((x) => html`<option value="${x.country}" ${x.country === o.country ? "selected" : ""}>${countryName(x.country)} (${x.n})</option>`)}</select>` : ""}</div>
    </form>
    <script>document.querySelectorAll("#find select").forEach(function (x) { x.addEventListener("change", function () { x.form.submit(); }); });</script>
    ${o.filter === "email" || o.filter === "whatsapp" ? html`<div class="card stack"><p>Only these people agreed to offers by ${o.filter === "email" ? "email" : "WhatsApp"}. Download a fresh list before each campaign, because people can change their mind.</p><div class="actions"><a class="btn btn-line" href="/admin/customers/offers.csv?channel=${o.filter}">Download list (CSV)</a></div><p class="muted">Every offer must include the person's unsubscribe link from the list${o.filter === "email" ? " and your postal address" : ""}.</p></div>` : ""}
    ${list.length ? html`<div class="rows">${list.map((c) => html`<a class="row" href="/admin/customers/${c.key}">
      <div class="split"><div style="overflow-wrap:anywhere"><b>${who(c)}</b><p class="muted">${[c.name ? c.email : "", c.name || c.email ? c.phone : ""].filter(Boolean).join(" · ")}</p></div>${c.unpaid ? html`<span class="pill wait">Not paid</span>` : c.on_free ? html`<span class="pill on">Free period</span>` : ""}</div>
      <div class="nums"><span><b>${c.stickers}</b> sticker${c.stickers === 1 ? "" : "s"}</span><span><b>${rupees(c.paid)}</b> paid online</span><span>${c.user_id ? "Joined" : "Ordered"} ${date(c.since)}</span>${c.user_id ? "" : html`<span>Never signed in</span>`}${c.country ? html`<span>${countryName(c.country)}</span>` : ""}${c.email_ok || c.whatsapp_ok ? html`<span>Offers: ${[c.email_ok ? "email" : "", c.whatsapp_ok ? "WhatsApp" : ""].filter(Boolean).join(", ")}</span>` : ""}</div></a>`)}</div>`
      : html`<div class="card empty"><h3>${o.q || o.filter !== "all" ? "Nobody matches" : "No customers yet"}</h3><p class="muted">${o.q ? "Try part of the name, email, phone or vehicle number." : "People appear here when they sign in, activate a sticker or order on the website."}</p></div>`}
    <div class="actions">${o.pageNo > 1 ? html`<a class="btn btn-line" href="${link(o.filter, o.pageNo - 1)}">Newer</a>` : ""}${o.more ? html`<a class="btn btn-line" href="${link(o.filter, o.pageNo + 1)}">Older</a>` : ""}</div>`);
};

const SOURCE_LABEL: Record<string, string> = { activation: "After activating", account: "In their account", unsubscribe: "Unsubscribe link" };

const REMINDER_LABEL: Record<string, string> = { week: "Week before", last_day: "Last day", pausing: "Before pausing", start: "To finish paying" };

const stickerState = (t: CustomerTag): [string, string] =>
  t.blocked_at ? ["wait", "Turned off by us"]
    : t.status === "unactivated" ? ["wait", "Not set up"]
    : t.status === "disabled" ? ["off", "Turned off by owner"]
    : freeState(t) === "refunded" ? ["wait", "Paused, refunded"]
    : isPaused(t) ? ["wait", "Paused, not paid"]
    : ["on", "Active"];

const freeLine = (t: CustomerTag) => {
  const price = cash(t.keep_price ?? 0, t.keep_currency);
  switch (freeState(t)) {
    case "due": return `Not started. ${price} not paid yet`;
    case "free": return `Free until ${lastFreeDay(t.free_until!, t.time_zone)}, then ${price}`;
    case "extra": return `Ended ${lastFreeDay(t.free_until!, t.time_zone)}. Pauses after ${lastExtraDay(t.free_until!, t.time_zone, t.extra_days)} unless ${price} is paid`;
    case "ended": return `Ended ${lastFreeDay(t.free_until!, t.time_zone)}. ${price} not paid`;
    case "refunded": return `Refunded ${date(t.refunded_at!)}. ${price} to use it again`;
    case "paid": return t.kept_amount ? `Paid ${cash(t.kept_amount, t.kept_currency ?? "INR")} on ${date(t.paid_at!)}` : "Paid";
    default: return "";
  }
};

export const customerPage = (p: Page, c: Customer, tags: CustomerTag[], orders: AdminOrder[], consents: Consent[]) => {
  const wa = whatsappDigits(c.phone);
  return page(p, who(c), "customers", html`
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/admin/customers">← Customers</a></nav>
    <div style="overflow-wrap:anywhere"><h1>${who(c)}</h1><p class="muted" style="margin-top:6px">${c.user_id ? `Joined ${date(c.since)}` : `First order ${date(c.since)}. Has never signed in.`}${c.country ? ` · ${countryName(c.country)}` : ""}</p></div>
    <section class="stats"><div class="stat"><b>${c.stickers}</b><span>Stickers</span></div><div class="stat"><b>${c.active}</b><span>Working</span></div><div class="stat"><b>${rupees(c.paid)}</b><span>Paid online</span></div></section>
    <div class="two"><div class="stack">
      <section class="stack"><h2>Stickers</h2>${tags.length ? html`<div class="rows">${tags.map((t) => {
        const [tone, label] = stickerState(t);
        const shown = [t.show_call && t.phone ? "Call" : "", t.whatsapp_enabled ? "WhatsApp" : "", t.show_email && t.email ? "Email" : "", t.emergency_enabled ? "Emergency contact" : ""].filter(Boolean);
        return html`<div class="row"><div class="split"><span class="plate">${t.vehicle_no || "No number"}</span><span class="pill ${tone}">${label}</span></div>
          <div class="list">
            <div><span class="muted">Sticker</span><a href="/admin/stickers?q=${t.id}"><code>${t.id}</code></a></div>
            <div><span class="muted">Came from</span>${t.batch_id ? html`<a href="/admin/batches/${t.batch_id}" style="text-align:right"><b>${t.batch_name}</b></a>` : html`<b>Website order</b>`}</div>
            ${t.activated_at ? html`<div><span class="muted">Activated</span><b>${date(t.activated_at)}</b></div>` : ""}
            ${freeLine(t) ? html`<div><span class="muted">Payment</span><b style="text-align:right">${freeLine(t)}</b></div>` : ""}
            ${t.reminders ? html`<div><span class="muted">Reminder emails</span><b style="text-align:right">${t.reminders.split(",").map((x) => x.split(":")).sort((a, b) => Number(a[1]) - Number(b[1])).map(([stage, sent]) => `${REMINDER_LABEL[stage] ?? stage}: ${Number(sent) ? date(Number(sent)) : "not sent yet"}`).join(", ")}</b></div>` : ""}
            ${t.display_name ? html`<div><span class="muted">Name on scan page</span><b style="text-align:right">${t.display_name}</b></div>` : ""}
            ${t.phone ? html`<div><span class="muted">Phone</span><b>${t.phone}</b></div>` : ""}
            <div><span class="muted">Buttons on</span><b style="text-align:right">${shown.join(", ") || "None"}</b></div>
            <div><span class="muted">Scans, last 30 days</span><b>${t.scans_30}</b></div>
            <div><span class="muted">Last scan</span><b style="text-align:right">${t.last_scan ? dateTime(t.last_scan) : "Never"}</b></div>
            ${t.payment_id ? html`<div><span class="muted">Payment ID</span><code style="overflow-wrap:anywhere">${t.payment_id}</code></div>` : ""}
          </div></div>`;
      })}</div>` : html`<div class="card empty"><p class="muted">No sticker set up yet.</p></div>`}</section>
      ${orders.length ? html`<section class="stack"><h2>Website orders</h2><div class="rows">${orders.map((o) => html`<div class="row"><div class="split"><div><b>${o.quantity} × ${o.delivery === "physical" ? "printed" : "download"}</b><p class="muted">${dateTime(o.created_at)}</p></div><div style="text-align:right"><b>${o.refund_state === 1 ? html`<s>${paidText(o)}</s>` : paidText(o)}</b>${refundPill(o)}</div></div>
        <div class="nums">${o.total ? html`<span><b>${o.set_up}</b> of ${o.total} activated</span>` : html`<span>Post from your printed stock</span>`}</div><p class="muted" style="overflow-wrap:anywhere"><code>${o.id}</code> · <code>${o.payment_id}</code></p></div>`)}</div></section>` : ""}
    </div>
    <aside class="stack first-on-phone"><section class="card stack"><h2>Contact</h2>
      <div class="list" style="overflow-wrap:anywhere"><div><span class="muted">Email</span><b style="text-align:right;min-width:0">${c.email || "Not given"}</b></div><div><span class="muted">Phone</span><b>${c.phone || "Not given"}</b></div></div>
      <div class="actions">${c.phone ? html`<a class="btn btn-line" href="tel:${c.phone}">Call</a>` : ""}${c.phone.startsWith("+") ? html`<a class="btn btn-wa" href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ""}${c.email ? html`<a class="btn btn-line" href="mailto:${c.email}">Email</a>` : ""}</div>
      <p class="muted">Use these to help with their order or sticker, not for promotions they didn't agree to.</p></section>
      <section class="card stack"><h2>Offers</h2><div class="list">${([["email", "Email"], ["whatsapp", "WhatsApp"]] as const).map(([ch, label]) => {
        const last = consents.find((x) => x.channel === ch);
        return html`<div><span class="muted">${label}</span>${last ? html`<span style="text-align:right"><b>${last.granted ? "Yes" : "No"}</b><br /><span class="muted">since ${date(last.created_at)}</span></span>` : html`<b>Not asked yet</b>`}</div>`;
      })}</div>
      ${consents.length ? html`<details class="more"><summary>Proof and history</summary><div class="rows" style="margin-top:8px">${consents.map((x) => html`<div style="border-top:1px solid var(--line);padding-top:8px;overflow-wrap:anywhere"><b>${x.granted ? "Yes" : "No"} · ${x.channel === "email" ? "Email" : "WhatsApp"}</b><p class="muted">${dateTime(x.created_at)} India time · ${SOURCE_LABEL[x.source] ?? x.source}${x.country ? ` · ${countryName(x.country)}` : ""}</p><p class="muted">${x.address}</p><p class="muted">They saw: “${x.wording}”</p></div>`)}</div></details>` : ""}</section></aside></div>`);
};

// ---------------------------------------------------------------- stickers

const mask = (phone: string) => (phone ? `••••••${phone.slice(-4)}` : "Not added");

export const stickersPage = (p: Page, q: string, found: AdminTag[], tagOrigin: string) =>
  page(p, "Find a sticker", "stickers", html`<div class="stack narrow"><h1>Find a sticker</h1>
    <form class="search" method="get" action="/admin/stickers"><input type="search" name="q" value="${q}" maxlength="80" aria-label="Sticker number, ID or vehicle number" placeholder="Number, ID or vehicle" /><button class="btn btn-main" type="submit">Find</button></form>
    ${q && !found.length ? html`<div class="card empty"><h3>No sticker found</h3><p class="muted">Check the small number on the sticker, the ID (the 8 characters at the end of the QR link), or type the full vehicle number.</p></div>` : ""}
    ${found.map((t) => html`<section class="card stack"><div class="split"><h2>${t.serial ? html`${showNumber(t.serial)} ` : ""}<code>${t.id}</code></h2>${t.blocked_at ? html`<span class="pill wait">Turned off by us</span>` : t.status === "active" ? html`<span class="pill on">Active</span>` : t.status === "disabled" ? html`<span class="pill off">Turned off by owner</span>` : html`<span class="pill wait">Not activated</span>`}</div>
      <div class="list"><div><span class="muted">Came from</span>${t.batch_id ? html`<a href="/admin/batches/${t.batch_id}"><b>${t.batch_name || "Batch"}</b></a>` : html`<b>Website order</b>`}</div>${p.access.team && t.owner_id ? html`<div><span class="muted">Customer</span><a href="/admin/customers/${t.owner_id}"><b>See details</b></a></div>` : ""}<div><span class="muted">Vehicle</span><b>${t.vehicle_no || "Not added"}</b></div><div><span class="muted">Phone</span><b>${mask(t.phone)}</b></div><div><span class="muted">Activated</span><b>${t.activated_at ? date(t.activated_at) : "No"}</b></div>${freeState(t) === "none" ? "" : html`<div><span class="muted">Free period</span><b>${freeState(t) === "refunded" ? "Refunded, paused until paid" : freeState(t) === "paid" ? "Paid, no end date" : freeState(t) === "due" ? "None, not paid yet" : `${freeState(t) === "free" ? "Until" : "Ended"} ${lastFreeDay(t.free_until!, t.time_zone)}`}</b></div>`}</div>
      <div class="actions"><a class="btn btn-line" href="${tagOrigin}/${t.id}" target="_blank" rel="noopener">See scan page</a>
      ${p.access.stickers ? html`<form method="post" action="/admin/stickers/${t.id}/block"><input type="hidden" name="block" value="${t.blocked_at ? "0" : "1"}" /><button class="btn ${t.blocked_at ? "btn-main" : "btn-danger"}" type="submit">${t.blocked_at ? "Turn back on" : "Turn off"}</button></form>` : ""}</div></section>`)}</div>`);

// ---------------------------------------------------------------- countries

export const countriesPage = (p: Page, markets: Market[], sales: { country: string; orders: number; amount: number }[], open?: string, usage?: { alerts: number; replied: number; failed: number; reported: number; whatsapp: number } | null) => {
  const order = (m: Market) => (m.country === "IN" ? "0" : m.country === ELSEWHERE ? "2" : `1${countryName(m.country)}`);
  const list = [...markets].sort((a, b) => order(a).localeCompare(order(b)));
  const have = new Set(markets.map((m) => m.country));
  const sold = new Map(sales.map((x) => [x.country, x]));
  const unknown = sold.get("");
  const foreign = markets.some((m) => m.currency !== "INR" && PRODUCT_IDS.some((id) => m.products[id].on));
  const outside = sales.filter((x) => x.country && !have.has(x.country));
  return page(p, "Countries", "countries", html`<div><h1>Countries</h1><p class="muted" style="margin-top:6px">What the website sells in each country, and for how much. Turning something off only stops new sales. Stickers people already have keep working everywhere.</p></div>
    ${foreign ? html`<div class="card"><p><b>Selling in a foreign currency?</b> International payments must be turned on in your Razorpay account first, or those payments fail. Razorpay pays you in rupees.</p></div>` : ""}
    <div class="rows">${list.map((m) => {
      const live = PRODUCT_IDS.filter((id) => m.products[id].on);
      const s = sold.get(m.country);
      return html`<details class="row" id="c-${m.country === ELSEWHERE ? "else" : m.country}" ${open === m.country ? "open" : ""}><summary style="cursor:pointer;list-style:none"><div class="split"><div><b>${countryName(m.country)}</b><p class="muted">${live.length ? live.map((id) => `${PRODUCTS[id].label} ${cash(m.products[id].price, m.currency)}`).join(" · ") : "Nothing on sale"}${s ? ` · ${s.orders} order${s.orders === 1 ? "" : "s"}, ${rupees(s.amount)}` : ""}</p></div><span class="pill ${live.length ? "on" : "off"}">${live.length ? "On" : "Off"}</span></div><span class="btn-text" style="font-size:13px;padding:0">Change</span></summary>
        <form class="stack" method="post" action="/admin/countries" style="margin-top:14px"><input type="hidden" name="country" value="${m.country}" />
          ${EUROPE.includes(m.country) ? html`<p class="flash" style="background:#fff5df;color:#8a5a00">Ask a tax adviser about VAT before selling here. It can apply from the first sale.</p>` : m.country === ELSEWHERE ? html`<p class="muted">Used for every country that isn't listed here. Turn everything off to sell only in the countries you've added.</p>` : ""}
          <label class="field">Currency<select name="currency">${CURRENCIES.map((x) => html`<option ${x === m.currency ? "selected" : ""}>${x}</option>`)}</select></label>
          ${PRODUCT_IDS.map((id) => canSell(id, m.country)
            ? html`<div class="fields pair" style="align-items:end"><label class="check"><input type="checkbox" name="on_${id}" value="1" ${m.products[id].on ? "checked" : ""} /><span>${PRODUCTS[id].label}</span></label><label class="field">Price each<input type="number" name="price_${id}" min="0" max="100000" step="0.01" inputmode="decimal" value="${plain(m.products[id].price)}" /></label></div>`
            : html`<p class="muted">${PRODUCTS[id].label}: India only for now.</p>`)}
          ${m.alerts === undefined ? "" : html`<input type="hidden" name="alerts_shown" value="1" /><div class="stack" style="gap:10px"><h3>“Move your car” alerts</h3>
            <label class="check"><input type="checkbox" name="alerts" value="1" ${m.alerts ? "checked" : ""} /><span><b>Owners can turn on alerts</b><br /><span class="muted">Push and email. Turning this off doesn't stop alerts for people who already have them.</span></span></label>
            <label class="check"><input type="checkbox" name="whatsapp_alerts" value="1" ${m.whatsapp_alerts ? "checked" : ""} /><span><b>WhatsApp alerts too</b><br /><span class="muted">Meta charges you for each message, and prices differ by country. Turning this off stops WhatsApp messages there straight away.</span></span></label>
            <label class="field">Another year of WhatsApp, per sticker<input type="number" name="whatsapp_year" min="0" max="100000" step="0.01" inputmode="decimal" value="${plain(m.whatsapp_year ?? 0)}" /><small>In the currency above. The first year is included. 0 = nobody can renew, and WhatsApp stops after the first year.</small></label></div>`}
          <div class="actions"><button class="btn btn-main" type="submit">Save</button></div></form>
        ${m.country === "IN" || m.country === ELSEWHERE ? "" : html`<form method="post" action="/admin/countries/remove"><input type="hidden" name="country" value="${m.country}" /><button class="btn btn-text" type="submit">Remove, and treat like Everywhere else</button></form>`}</details>`;
    })}</div>
    ${usage ? html`<section class="stack"><h2>Alerts, last 30 days</h2><div class="card"><div class="list"><div><span>Alerts sent by people who scanned</span><b>${usage.alerts}</b></div><div><span>Owner replied</span><b>${usage.replied}</b></div><div><span>Couldn't be sent</span><b>${usage.failed}</b></div><div><span>Reported as misuse</span><b>${usage.reported}</b></div><div><span>WhatsApp messages (Meta charges for these)</span><b>${usage.whatsapp}</b></div></div></div></section>` : ""}
    <form class="card stack narrow" method="post" action="/admin/countries"><h2>Add a country</h2><input type="hidden" name="add" value="1" /><div class="search"><select name="country" required aria-label="Country"><option value="">Choose one</option>${allCountries().filter(([code]) => !have.has(code)).map(([code, name]) => html`<option value="${code}">${name}</option>`)}</select><button class="btn btn-main" type="submit">Add</button></div><p class="muted">It starts with everything off. Set the currency and prices, then turn products on.</p></form>
    ${outside.length || unknown ? html`<section class="stack"><h2>Other website sales</h2><div class="card"><div class="list">${outside.map((x) => html`<div><span>${countryName(x.country)}</span><b>${x.orders} · ${rupees(x.amount)}</b></div>`)}${unknown ? html`<div><span class="muted">Before countries were recorded</span><b>${unknown.orders} · ${rupees(unknown.amount)}</b></div>` : ""}</div></div></section>` : ""}`);
};

// ---------------------------------------------------------------- team

const permissionChecks = (s?: Staff) => html`
  <label class="check"><input type="checkbox" name="can_create" value="1" ${!s || s.can_create ? "checked" : ""} /><span><b>Create stickers</b> and edit batch details</span></label>
  <label class="check"><input type="checkbox" name="can_money" value="1" ${s?.can_money ? "checked" : ""} /><span><b>See money:</b> prices, sales, payments and website orders with customer contacts</span></label>
  <label class="check"><input type="checkbox" name="can_stickers" value="1" ${s?.can_stickers ? "checked" : ""} /><span><b>Turn stickers off and on</b></span></label>`;

export const teamPage = (p: Page, staff: Staff[], owners: string[], log: { email: string; action: string; created_at: number }[]) => {
  const isOwner = p.access.role === "owner";
  return page(p, "Team", "team", html`<div><h1>Team</h1><p class="muted" style="margin-top:6px">People sign in with the Google account you add here. Removing someone stops their access straight away.</p></div>
    <div class="two"><div class="stack">
      <section class="stack"><h2>People</h2><div class="rows">
        ${owners.map((e) => html`<div class="row"><div class="split"><b style="overflow-wrap:anywhere">${e}</b><span class="pill on">Owner</span></div><p class="muted">Full access. Can't be removed here.</p></div>`)}
        ${staff.map((s) => {
          const canEdit = isOwner || s.role === "manager";
          return html`<div class="row"><div class="split"><b style="overflow-wrap:anywhere">${s.email}</b><span class="pill off">${s.role === "admin" ? "Admin" : "Manager"}</span></div>
            <p class="muted">${s.role === "admin" ? "Everything, except adding or removing admins." : ["Sees batches and finds stickers", s.can_create ? "creates stickers" : "", s.can_money ? "sees money" : "", s.can_stickers ? "turns stickers off" : ""].filter(Boolean).join(", ") + "."}</p>
            ${canEdit ? html`<div class="actions" style="align-items:flex-start">${s.role === "manager" ? html`<details class="more"><summary>Change access</summary><form class="stack" method="post" action="/admin/team" style="display:grid"><input type="hidden" name="email" value="${s.email}" /><input type="hidden" name="role" value="manager" /><input type="hidden" name="update" value="1" />${permissionChecks(s)}<button class="btn btn-line" type="submit">Save</button></form></details>` : ""}<form method="post" action="/admin/team/remove"><input type="hidden" name="email" value="${s.email}" /><button class="btn btn-danger" type="submit">Remove</button></form></div>` : ""}</div>`;
        })}</div></section>
      <section class="card stack"><h2>Recent activity</h2>${log.length ? html`<div class="rows">${log.map((l) => html`<div style="overflow-wrap:anywhere"><span>${l.action}</span><p class="muted">${l.email} · ${dateTime(l.created_at)}</p></div>`)}</div>` : html`<p class="muted">Nothing yet.</p>`}</section>
    </div>
    <aside><form class="card stack" method="post" action="/admin/team"><h2>Add a person</h2>
      <label class="field">Google account email<input type="email" name="email" required maxlength="120" placeholder="name@gmail.com" /></label>
      ${isOwner ? html`<label class="field">Role<select name="role"><option value="manager">Manager (limited)</option><option value="admin">Admin (everything except admins)</option></select></label>` : html`<input type="hidden" name="role" value="manager" />`}
      <p class="muted">A manager can always see batches and find a sticker. Choose what else they can do${isOwner ? " (ignored for admins)" : ""}:</p>${permissionChecks()}
      <button class="btn btn-main" type="submit">Add</button></form></aside></div>`);
};
