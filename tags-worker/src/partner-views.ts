import { html } from "hono/html";
import type { BatchStats, NumberRange, Partner, PartnerActivity, PartnerPayment } from "./admin-db";
import { flashBox, shell } from "./account-views";
import { DEAL_LABEL, date, progress, showNumber, showRanges, STYLE } from "./admin-views";
import type { User } from "./db";
import { money as cash, periodLabel, periodOf, rupees } from "./free-period";
import type { PartnerAccount } from "./partner-account";

/** The same sums for both sides, in each side's words. */
export const accountLines = (a: PartnerAccount, side: "admin" | "partner") => {
  const us = side === "admin";
  const n = (count: number, word: string) => `${count} sticker${count === 1 ? "" : "s"} ${word}`;
  const lines: [string, string, boolean][] = [
    [n(a.soldLater, "sold"), us ? "Your share, pay later" : "Our share, pay later", !!a.owed.later],
    [n(a.takenNow, "taken"), us ? "Your share, paid now" : "Our share, paid now", !!a.owed.now],
    [`Commission`, `${a.kept} customer${a.kept === 1 ? "" : "s"} paid to keep a free sticker`, !!a.commission],
    [us ? "They paid you" : "You paid us", "", !!a.received],
    [us ? "You paid them" : "We paid you", "", !!a.paidOut],
  ];
  const amounts = [a.owed.later, a.owed.now, -a.commission, -a.received, a.paidOut];
  const shown = lines.map((l, i) => ({ l, amount: amounts[i] })).filter(({ l }) => l[2]);
  return html`<div class="list">${shown.map(({ l, amount }) => html`<div><span>${l[0]}${l[1] ? html`<br /><small class="muted">${l[1]}</small>` : ""}</span><b>${amount < 0 ? "−" : ""}${rupees(Math.abs(amount))}</b></div>`)}
    <div><b>${balanceText(a.balance, side)}</b><b class="${a.balance ? "owed" : ""}" style="font-size:20px">${rupees(Math.abs(a.balance))}</b></div></div>`;
};
export const balanceText = (balance: number, side: "admin" | "partner") =>
  !balance ? "All settled" : side === "admin" ? (balance > 0 ? "They owe you" : "You owe them") : balance > 0 ? "You owe us" : "We owe you";

/**
 * What a partner sees when they sign in. Only totals, sticker numbers and dates:
 * never a customer's name, phone, vehicle or sticker ID, our notes, or anything about other partners.
 */
export const partnerHomePage = (
  user: User, siteOrigin: string, x: Pick<Partner, "name">, a: PartnerAccount, batches: BatchStats[], numbers: NumberRange[], payments: PartnerPayment[], activity: PartnerActivity, preview?: string
) => {
  const deal = (b: BatchStats) =>
    b.channel === "free"
      ? `${!periodOf(b) ? "Always free for customers." : b.free_days === 0 ? `Customer pays ${cash(b.keep_price, b.keep_currency)} online to start using it.` : `${periodLabel(b)}, then ${cash(b.keep_price, b.keep_currency)} to keep it.`}${b.commission ? ` You earn ${rupees(b.commission)} when a customer pays.` : ""}`
      : `Sell for ${rupees(b.customer_price)}, you keep ${rupees(b.customer_price - b.my_price)}.`;
  return shell(
    { title: "Partner", siteOrigin, user, admin: !!preview },
    html`${STYLE}<div class="stack" style="gap:24px">
      ${preview ? html`<div class="flash ok">This is exactly what ${x.name} sees. <a href="${preview}">Back to admin</a></div>` : ""}
      <div><h1>${x.name}</h1><p class="muted" style="margin-top:6px">Your stickers, sales and payments</p></div>
      <section class="stats four"><div class="stat"><b>${a.activated}</b><span>Activated</span><small>${activity.month} this month</small></div><div class="stat"><b>${a.left}</b><span>Left with you</span><small>of ${a.given} given</small></div><div class="stat"><b>${rupees(a.earned)}</b><span>You've earned</span></div><div class="stat"><b class="${a.balance ? "owed" : ""}">${rupees(Math.abs(a.balance))}</b><span>${balanceText(a.balance, "partner")}</span></div></section>
      ${batches.length ? html`<p class="muted">A sticker counts when the customer activates it, so ask them to scan it and set it up straight away.</p>` : ""}
      <div class="two"><div class="stack">
        <section class="stack"><h2>Your stickers</h2>${batches.some((b) => b.quantity) ? html`<div class="rows">${batches.filter((b) => b.quantity).map((b) => html`<div class="row"><div><b>${showRanges(numbers.filter((r) => r.key === b.id))}</b><p class="muted">${DEAL_LABEL[b.channel] ?? ""} · given ${date(b.created_at)}<br />${deal(b)}</p></div>
          ${progress(b.activated, b.quantity)}<div class="nums"><span><b>${b.quantity}</b> given</span><span><b>${b.activated}</b> activated</span><span><b>${b.quantity - b.activated - b.blocked}</b> left</span>${b.blocked ? html`<span><b>${b.blocked}</b> turned off</span>` : ""}${b.channel === "free" && periodOf(b) ? html`<span><b>${b.kept}</b> paid to keep</span>` : ""}</div></div>`)}</div>` : html`<div class="card empty"><h3>No stickers yet</h3><p class="muted">They show here as soon as they're given to you.</p></div>`}</section>
        ${activity.latest.length ? html`<section class="card stack"><h2>Latest activations</h2><div class="list">${activity.latest.map((t) => html`<div><span>Sticker ${showNumber(t.serial)}</span><span class="muted">${date(t.activated_at)}</span></div>`)}</div></section>` : ""}
      </div>
      <aside class="stack first-on-phone">
        <section class="card stack"><h2>Money</h2>${accountLines(a, "partner")}</section>
        <section class="card stack"><h2>Payments</h2>${payments.length ? html`<div class="list">${payments.map((m) => html`<div><span>${m.direction === "in" ? "You paid us" : "We paid you"}${m.cancelled_at ? html` <span class="pill off">Cancelled</span>` : ""}<br /><small class="muted">${date(m.created_at)}${m.note ? ` · ${m.note}` : ""}</small></span>${m.cancelled_at ? html`<s>${rupees(m.amount)}</s>` : html`<b>${rupees(m.amount)}</b>`}</div>`)}</div>` : html`<p class="muted">None yet.</p>`}
          <p class="muted">Something not right? <a href="${siteOrigin}/contact">Tell us</a>.</p></section>
      </aside></div></div>`
  );
};
