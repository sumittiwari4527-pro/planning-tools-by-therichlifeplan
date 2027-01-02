// Admin dashboard at /admin. Every request checks the signed-in person's access again,
// so removing someone from the team takes effect on their next click.
import { Hono } from "hono";
import type { Context } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { accountMessagePage } from "./account-views";
import { partnerAccount } from "./partner-account";
import { partnerHomePage } from "./partner-views";
import { NEW_CHANNELS, createAdminDb, CUSTOMER_FILTERS, DEALS, type AdminTag, type CustomerFilter, type Deal, type Partner, saleRule, type Channel } from "./admin-db";
import {
  adminHomePage, batchesPage, batchPage, countriesPage, customerPage, customersPage, givePage, newBatchPage, newPartnerPage, ordersPage, partnerPage, partnersPage, stickersPage, teamPage,
  showNumber, showRange,
  type Access, type BatchForm, type Page,
} from "./admin-views";
import { currentUser } from "./auth";
import { countryName, CURRENCIES, canSell, DEFAULT_MARKETS, ELSEWHERE, isCountry, PRODUCT_IDS, PRODUCTS, type Market } from "./markets";
import { createAlertsDb } from "./alerts-db";
import { createDb, type User } from "./db";
import type { Bindings, Env } from "./env";
import { money as showMoney, periodLabel, periodOf, rupees } from "./free-period";
import { checkRefunds } from "./refunds";
import { remindersReady } from "./reminders";
import { cleanEmail, cleanPhone, cleanText, TAG_ID_PATTERN, unsubscribeToken } from "./util";

type AdminEnv = Env & { Variables: { user: User; access: Access } };
type Ctx = Context<AdminEnv>;

const ownerEmails = (env: Bindings) => (env.OWNER_EMAIL ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);

/** What this person may do, or null if they aren't on the team. */
export const adminAccess = async (env: Bindings, email: string): Promise<Access | null> => {
  const who = email.toLowerCase();
  if (ownerEmails(env).includes(who)) return { role: "owner", create: true, money: true, stickers: true, team: true };
  const s = await createAdminDb(env.DB).getStaff(who).catch(() => null);
  if (!s) return null;
  if (s.role === "admin") return { role: "admin", create: true, money: true, stickers: true, team: true };
  return { role: "manager", create: !!s.can_create, money: !!s.can_money, stickers: !!s.can_stickers, team: false };
};

const admin = new Hono<AdminEnv>();
const adb = (c: Ctx) => createAdminDb(c.env.DB);
const message = (c: Ctx, title: string, text: string, href = "/admin", label = "Back to admin") =>
  accountMessagePage(title, text, { siteOrigin: c.env.SITE_ORIGIN, cta: { href, label } });

admin.use("*", csrf());
admin.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  const user = await currentUser(c as unknown as Context<Env>, createDb(c.env.DB));
  if (!user) {
    const url = new URL(c.req.url);
    return c.redirect(`/login?next=${encodeURIComponent(c.req.method === "GET" ? url.pathname + url.search : "/admin")}`);
  }
  const access = await adminAccess(c.env, user.email);
  if (!access) return c.html(accountMessagePage("Page not found", "This page doesn't exist.", { siteOrigin: c.env.SITE_ORIGIN }), 404);
  c.set("user", user);
  c.set("access", access);
  await next();
});
const need = (what: "create" | "money" | "stickers" | "team") => async (c: Ctx, next: () => Promise<void>) => {
  if (!c.get("access")[what]) return c.html(message(c, "You don't have access to this", "Ask the owner to change your access."), 403);
  await next();
};
admin.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  const missing = /no such (table|column)|has no column named/i.test(String(err));
  return c.html(
    message(c, missing ? "One step left" : "Something went wrong", missing ? "The database update for the admin dashboard hasn't been run yet. Run: npm run db:migrate:remote" : "Please try again in a moment."),
    missing ? 503 : 500
  );
});

const DONE: Record<string, string> = {
  created: "Stickers created. Open Print files to download the PDF.",
  deleted: "Batch deleted.",
  partner: "Partner added. Now give them stickers.",
  given: "Stickers given. Every activation from now on counts for this partner.",
  stopped: "Stopped. They can't open their page any more. Their stickers, sales and payments stay here.",
  back: "Taken back. They're in your stock again.",
  lost: "Turned off. Nobody can activate them.",
  country: "Saved. The website uses this straight away.",
  uncountry: "Removed. That country now follows Everywhere else.",
  refunds: "New refunds found. Sales and stickers are updated.",
  norefunds: "Checked with Razorpay. No new refunds.",
  saved: "Saved.",
  paid: "Payment added.",
  cancelled: "Payment cancelled.",
  off: "Turned off.",
  on: "Turned back on.",
  added: "Access saved. They can sign in with that Google account and open the admin page.",
  removed: "Removed. They no longer have access.",
};
const view = (c: Ctx, err?: string): Page => {
  let done = DONE[c.req.query("done") ?? ""];
  // "16 of 18" when activated stickers in the range were left alone.
  const [n, of] = [Number(c.req.query("n")), Number(c.req.query("of"))];
  if (done && n > 0 && of >= n) done = `${n} sticker${n === 1 ? "" : "s"}: ${done}${of > n ? ` The other ${of - n} were already activated or weren't in this batch, so they didn't change.` : ""}`;
  return {
    user: c.get("user"),
    access: c.get("access"),
    siteOrigin: c.env.SITE_ORIGIN,
    flash: err ? { kind: "err", text: err } : done ? { kind: "ok", text: done } : undefined,
  };
};
const log = (c: Ctx, action: string) => adb(c).log(c.get("user").email, action);
const formOf = async (c: Ctx): Promise<BatchForm> =>
  Object.fromEntries(Object.entries(await c.req.parseBody()).map(([k, v]) => [k, typeof v === "string" ? v : ""]));

/** Start of this month in India (UTC+5:30). */
export const monthStart = () => {
  const ist = new Date(Date.now() + 19_800_000);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 19_800_000;
};

/** "" → 0, "149.50" → 14950 paise, anything odd → null. */
const paise = (value: string | undefined, max: number) => {
  const v = (value ?? "").trim();
  if (!v) return 0;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(v)) return null;
  const n = Math.round(Number(v) * 100);
  return n <= max * 100 ? n : null;
};
const whole = (value: string | undefined, min: number, max: number) => {
  const n = /^\d{1,6}$/.test((value ?? "").trim()) ? Number(value) : NaN;
  return n >= min && n <= max ? n : null;
};
/** "0031" → 31 */
const stickerNo = (value: string | undefined) => (/^\d{1,9}$/.test((value ?? "").trim()) && Number(value) > 0 ? Number(value) : null);
/** From and to boxes. An empty "to" means just the one sticker. */
const readRange = (f: BatchForm) => {
  const first = stickerNo(f.from);
  const last = (f.to ?? "").trim() ? stickerNo(f.to) : first;
  return first && last && first <= last && last - first < 500 ? { first, last } : null;
};
const RANGE_HELP = "Enter the first and last number, such as 0031 and 0060. Up to 500 at a time.";
/** Joins 31, 32, 33, 40 into "0031 to 0033, 0040". */
const joinRanges = (list: number[]): { first: number; last: number }[] => {
  const out: { first: number; last: number }[] = [];
  for (const n of list) {
    const end = out[out.length - 1];
    if (end && end.last === n - 1) end.last = n;
    else out.push({ first: n, last: n });
  }
  return out;
};
const numbersOf = (tags: AdminTag[]) => joinRanges(tags.flatMap((t) => (t.serial ? [t.serial] : [])));
/** "2" = two months, "3d" = three days, "0d" = pay first, "0" = no end date. */
const FREE_FOR = /^(0|1|2|3|6|12|[0-7]d)$/;
const readBatch = (f: BatchForm, money: boolean, channel: string) => {
  const errors: string[] = [];
  const customer = money ? paise(f.customer_price, 100_000) : 0;
  const mine = money ? paise(f.my_price, 100_000) : 0;
  if (customer === null || mine === null) errors.push("Prices must be amounts such as 199 or 149.50.");
  let months = 0;
  let days: number | null = null;
  let keep = 0;
  let currency = "INR";
  if (channel === "free" && money) {
    if (!FREE_FOR.test(f.free_months ?? "")) errors.push("Choose how long the stickers are free.");
    if (FREE_FOR.test(f.free_months ?? "")) {
      if (f.free_months.endsWith("d")) days = parseInt(f.free_months, 10);
      else months = Number(f.free_months);
    }
    const ends = months > 0 || days !== null;
    const price = paise(f.keep_price, 100_000);
    if (ends && (!price || price < 100)) errors.push("Enter the price after the free period, at least 1.");
    if (ends) currency = (CURRENCIES as readonly string[]).includes(f.keep_currency) ? f.keep_currency : "INR";
    keep = ends ? price ?? 0 : 0;
  }
  const name = cleanText(f.name, 80);
  if (name.length < 2) errors.push("Give the batch a name.");
  const phone = cleanPhone(f.contact_phone);
  if ((f.contact_phone ?? "").trim() && !phone) errors.push("Their phone number doesn't look right.");
  return {
    errors,
    input: { name, contact_name: cleanText(f.contact_name, 80), contact_phone: phone, note: cleanText(f.note, 300), customer_price: customer ?? 0, my_price: mine ?? 0, free_months: months, free_days: days, keep_price: keep, keep_currency: currency },
  };
};

// ---------------------------------------------------------------- overview

admin.get("/", async (c) => {
  const [totals, batches, reminders, refunded, paid] = await Promise.all([adb(c).totals(monthStart()), adb(c).listBatches(), adb(c).reminderHealth(), adb(c).refundTotal(), adb(c).allPaid()]);
  return c.html(adminHomePage(view(c), totals, batches, { ...reminders, ready: remindersReady(c.env) }, refunded, paid));
});

// ---------------------------------------------------------------- batches

admin.get("/batches", async (c) => {
  const channel = c.req.query("channel") ?? "";
  const all = await adb(c).listBatches();
  return c.html(batchesPage(view(c), channel ? all.filter((b) => b.channel === channel) : all, channel, new Set(all.map((b) => b.channel))));
});
admin.get("/batches/new", need("create"), (c) => c.html(newBatchPage(view(c))));

admin.post("/batches", need("create"), async (c) => {
  const f = await formOf(c);
  const { errors, input } = readBatch(f, c.get("access").money, f.channel);
  if (f.channel === "free" && !c.get("access").money) errors.unshift("Free giveaway stickers need someone with money access, because they set a price.");
  const quantity = whole(f.quantity, 1, 500);
  if (!(NEW_CHANNELS as readonly string[]).includes(f.channel)) errors.unshift("Choose what the stickers are for.");
  if (quantity === null) errors.push("Enter a quantity from 1 to 500.");
  if (!["lime", "white", "green", "bike"].includes(f.theme)) errors.push("Choose a design.");
  if (errors.length || quantity === null) return c.html(newBatchPage(view(c, errors.join(" ")), f), 400);
  const channel = f.channel as Channel;
  if (saleRule(channel) === "none") input.customer_price = input.my_price = 0;
  const id = await adb(c).createBatch({ ...input, channel, theme: f.theme, quantity, created_by: c.get("user").email });
  await log(c, `Created ${quantity} stickers: ${input.name}`);
  return c.redirect(`/admin/batches/${id}?done=created`);
});

const loadBatch = (c: Ctx) => adb(c).getBatch(c.req.param("id") ?? "");
const noBatch = (c: Ctx) => c.html(message(c, "Batch not found", "It may have been typed wrong.", "/admin/batches", "All batches"), 404);
const renderBatch = async (c: Ctx, err?: string) => {
  const b = await loadBatch(c);
  if (!b) return noBatch(c);
  const money = c.get("access").money;
  const [payments, now, printed, kept, ranges] = await Promise.all([
    money ? adb(c).listPayments(b.id) : [], adb(c).batchTags(b.id), adb(c).printedTags(b.id), money && b.kept ? adb(c).listKept(b.id) : [], b.partner_id ? adb(c).partnerNumbers(b.partner_id) : [],
  ]);
  const tags = (printed.length ? printed : now).filter((t) => !t.blocked_at);
  // After "#", so a long list of sticker IDs never reaches a server log or hits a length limit.
  const printUrl = `${c.env.SITE_ORIGIN}/parking/sticker#batch=1&theme=${b.theme}&tag=${tags.map((t) => t.id).join(",")}${tags.some((t) => t.serial) ? `&no=${tags.map((t) => t.serial ?? "").join(",")}` : ""}`;
  return c.html(batchPage(view(c, err), b, payments, printUrl, kept, { printed, numbers: b.partner_id ? ranges.filter((r) => r.key === b.id) : numbersOf(printed) }), err ? 400 : 200);
};
admin.get("/batches/:id", (c) => renderBatch(c));

admin.post("/batches/:id", need("create"), async (c) => {
  const b = await loadBatch(c);
  if (!b) return noBatch(c);
  const money = c.get("access").money && (saleRule(b.channel) !== "none" || b.channel === "free");
  const f = await formOf(c);
  const { errors, input } = readBatch(f, money, b.channel);
  if (saleRule(b.channel) === "none") input.customer_price = input.my_price = 0;
  // Once something is sold or paid, the old price must keep counting for it.
  if (b.locked && b.channel !== "free") Object.assign(input, { customer_price: b.customer_price, my_price: b.my_price });
  const commission = b.partner_id && b.channel === "free" && !b.locked ? paise(f.commission, 100_000) : b.commission;
  if (commission === null) errors.push("The commission must be an amount such as 40.");
  if (errors.length || commission === null) return renderBatch(c, errors.join(" "));
  await adb(c).updateBatch(b.id, { ...input, commission }, money);
  await log(c, `Edited batch: ${input.name}${money && input.my_price !== b.my_price ? ` (you get ${rupees(b.my_price)} → ${rupees(input.my_price)})` : ""}${money && (input.free_months !== b.free_months || input.free_days !== b.free_days || input.keep_price !== b.keep_price || input.keep_currency !== b.keep_currency) ? ` (${periodLabel(input).toLowerCase()}${periodOf(input) ? `, ${showMoney(input.keep_price, input.keep_currency)}` : ""})` : ""}`);
  return c.redirect(`/admin/batches/${b.id}?done=saved`);
});
admin.post("/batches/:id/sold", need("money"), async (c) => {
  const b = await loadBatch(c);
  if (!b || saleRule(b.channel) !== "report") return noBatch(c);
  const f = await formOf(c);
  const sold = whole(f.sold, 0, b.quantity);
  const returned = whole(f.returned, 0, b.quantity);
  if (sold === null || returned === null || returned > sold) return renderBatch(c, `Sold must be 0 to ${b.quantity}, and returned can't be more than sold.`);
  await adb(c).setSold(b.id, sold, returned);
  await log(c, `Amazon numbers for ${b.name}: ${sold} sold, ${returned} returned`);
  return c.redirect(`/admin/batches/${b.id}?done=saved`);
});
admin.post("/batches/:id/payments", need("money"), async (c) => {
  const b = await loadBatch(c);
  if (!b || b.partner_id || saleRule(b.channel) === "none") return noBatch(c); // a partner has one account for everything
  const f = await formOf(c);
  const amount = paise(f.amount, 1_000_000);
  if (!amount) return renderBatch(c, "Enter the amount you received, such as 1500.");
  await adb(c).addPayment(b.id, amount, cleanText(f.note, 120), c.get("user").email);
  await log(c, `Payment ${rupees(amount)} for ${b.name}`);
  return c.redirect(`/admin/batches/${b.id}?done=paid`);
});
admin.post("/batches/:id/payments/:pid{[0-9]+}/cancel", need("money"), async (c) => {
  const b = await loadBatch(c);
  if (!b) return noBatch(c);
  if (await adb(c).cancelPayment(b.id, Number(c.req.param("pid")))) await log(c, `Cancelled a payment for ${b.name}`);
  return c.redirect(`/admin/batches/${b.id}?done=cancelled`);
});
admin.post("/batches/:id/unused", need("stickers"), async (c) => {
  const b = await loadBatch(c);
  if (!b) return noBatch(c);
  const f = await formOf(c);
  const block = f.block === "1";
  if (block && f.sure !== "1") return renderBatch(c, "Tick the box to confirm.");
  await adb(c).blockUnused(b.id, block);
  await log(c, `Turned unused stickers ${block ? "off" : "back on"}: ${b.name}`);
  return c.redirect(`/admin/batches/${b.id}?done=${block ? "off" : "on"}`);
});
// Owner and admins only.
admin.post("/batches/:id/delete", need("team"), async (c) => {
  const b = await loadBatch(c);
  if (!b) return noBatch(c);
  if ((await formOf(c)).sure !== "1") return renderBatch(c, "Tick the box to confirm.");
  if (!(await adb(c).deleteBatch(b.id))) return renderBatch(c, "This batch can't be deleted because it has activated stickers, stickers given to a partner, Amazon sales or a payment.");
  await log(c, `Deleted batch: ${b.name} (${b.quantity} stickers)`);
  return c.redirect("/admin/batches?done=deleted");
});
admin.get("/batches/:id/stickers.csv", async (c) => {
  const b = await loadBatch(c);
  if (!b) return noBatch(c);
  const rows = (await adb(c).batchTags(b.id)).map((t) =>
    [t.id, `${c.env.TAG_ORIGIN}/${t.id}`, t.blocked_at ? "turned off" : t.owner_id || t.activated_at ? "activated" : "not activated", t.activated_at ? new Date(t.activated_at).toISOString().slice(0, 10) : "", t.serial ? showNumber(t.serial) : ""].join(",")
  );
  return c.body(["sticker_id,link,status,activated_on,number", ...rows].join("\n") + "\n", 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="stickers-${b.id}.csv"`,
  });
});

// Lost stickers, or ones a partner gives back.
admin.post("/batches/:id/numbers", async (c) => {
  const f = await formOf(c);
  const lost = f.action === "lost";
  const access = c.get("access");
  if (lost ? !access.stickers : !(access.create && access.money)) return c.html(message(c, "You don't have access to this", "Ask the owner to change your access."), 403);
  const b = await loadBatch(c);
  if (!b || (!lost && !b.partner_id)) return noBatch(c);
  const range = readRange(f);
  if (!range) return renderBatch(c, RANGE_HELP);
  const n = lost ? await adb(c).blockRange(b.id, range.first, range.last) : await adb(c).takeBack(b.id, range.first, range.last);
  if (!n) return renderBatch(c, "None of those numbers are unused stickers in this batch.");
  await log(c, `${lost ? "Turned off lost stickers" : "Took back stickers"} ${showRange(range)} (${n}): ${b.name}`);
  return c.redirect(`/admin/batches/${b.id}?done=${lost ? "lost" : "back"}&n=${n}&of=${range.last - range.first + 1}`);
});

// ---------------------------------------------------------------- partners

const KINDS = ["shop", "salesperson", "other"];
const readPartner = async (c: Ctx, f: BatchForm, id?: string) => {
  const errors: string[] = [];
  const name = cleanText(f.name, 80);
  const phone = cleanPhone(f.phone);
  const email = cleanEmail(f.email).toLowerCase();
  if (name.length < 2) errors.push("Enter their name.");
  if (!KINDS.includes(f.kind)) errors.push("Choose shop, salesperson or other.");
  if ((f.phone ?? "").trim() && !phone) errors.push("Their phone number doesn't look right.");
  if ((f.email ?? "").trim() && !email) errors.push("Their email doesn't look right.");
  const same = email ? await adb(c).partnerByEmail(email) : null;
  if (same && same.id !== id) errors.push(`${same.name} already uses that email.`);
  return { errors, input: { name, kind: f.kind as Partner["kind"], phone, email, note: cleanText(f.note, 300) } };
};
admin.use("/partners/*", need("create"));
admin.get("/partners", async (c) => {
  const [partners, batches, ready, numbers, loose, paid] = await Promise.all([adb(c).listPartners(), adb(c).listBatches(), adb(c).readyNumbers(), adb(c).partnerNumbers(), adb(c).activatedStock(), adb(c).allPaid()]);
  return c.html(partnersPage(view(c), partners, batches, ready, numbers, loose, paid));
});
admin.get("/partners/new", (c) => c.html(newPartnerPage(view(c))));
admin.post("/partners", async (c) => {
  const f = await formOf(c);
  const { errors, input } = await readPartner(c, f);
  if (errors.length) return c.html(newPartnerPage(view(c, errors.join(" ")), f), 400);
  const id = await adb(c).addPartner(input, c.get("user").email);
  await log(c, `Added partner: ${input.name}`);
  return c.redirect(`/admin/partners/${id}?done=partner`);
});

/** A partner's share in paise, typed as rupees or as a percentage of the price. A percentage is saved as whole rupees, so later sums are easy to check. */
const share = (value: string | undefined, unit: string | undefined, price: number) => {
  if (unit !== "percent") return paise(value, 100_000);
  const hundredths = paise(value, 100); // 17.5% → 1750
  return hundredths === null ? null : Math.round((price * hundredths) / 1_000_000) * 100;
};
const TOO_SMALL = "That percentage comes to less than ₹1. Type an amount in ₹ instead.";
const needMoney = need("money");
const renderGive = async (c: Ctx, f: BatchForm, err?: string) => {
  const [partners, ready] = await Promise.all([adb(c).listPartners(), adb(c).readyNumbers()]);
  return c.html(givePage(view(c, err), partners.filter((p) => p.active), ready, f), err ? 400 : 200);
};
admin.get("/partners/give", needMoney, (c) => renderGive(c, { partner: c.req.query("to") ?? "" }));

/** Says exactly which numbers can't be given and why, or null if all can. */
const whyNot = async (c: Ctx, first: number, last: number, deal: Deal) => {
  const found = new Map((await adb(c).rangeTags(first, last)).map((t) => [t.serial, t]));
  const reasons = new Map<string, number[]>();
  for (let n = first; n <= last; n++) {
    const t = found.get(n);
    const why = !t ? "not made yet, or deleted" : t.partner ? `already with ${t.partner}` : t.channel !== "stock" ? `in "${t.batch}", which isn't stock` : t.blocked ? "turned off" : deal === "free" && t.activated ? "already activated, so the free period can't apply" : "";
    if (why) reasons.set(why, [...(reasons.get(why) ?? []), n]);
  }
  return reasons.size ? `Nothing was given. ${[...reasons].map(([why, list]) => `${joinRanges(list).slice(0, 5).map(showRange).join(", ")}: ${why}.`).join(" ")}` : null;
};
admin.post("/partners/give", needMoney, async (c) => {
  const f = await formOf(c);
  const partner = await adb(c).getPartner(f.partner ?? "");
  const range = readRange(f);
  const errors: string[] = [];
  if (!partner?.active) errors.push("Choose who is taking them.");
  if (!range) errors.push(RANGE_HELP);
  if (!Object.hasOwn(DEALS, f.deal ?? "")) errors.push("Choose the deal.");
  const deal = f.deal as Deal;
  const price = paise(f.customer_price, 100_000);
  const keeps = share(f.keeps, f.keeps_unit, price ?? 0);
  let commission: number | null = 0;
  let free: { free_months: number; free_days: number | null; keep_price: number; keep_currency: string } = { free_months: 0, free_days: null, keep_price: 0, keep_currency: "INR" };
  if (deal === "free") {
    const read = readBatch({ ...f, name: "free" }, true, "free");
    errors.push(...read.errors);
    free = { free_months: read.input.free_months, free_days: read.input.free_days, keep_price: read.input.keep_price, keep_currency: read.input.keep_currency };
    const ends = !!periodOf(free);
    commission = share(f.commission, f.commission_unit, free.keep_price);
    const percent = f.commission_unit === "percent" && Number(f.commission) > 0;
    if (percent && ends && free.keep_currency !== "INR") errors.push("A percentage works only when the customer pays in ₹. Type the commission in ₹ instead.");
    else if (percent && ends && commission === 0) errors.push(TOO_SMALL);
    if (commission === null) errors.push("The commission must be an amount such as 40, or a percentage up to 100. Leave it empty for none.");
    if (percent && !ends) commission = 1; // caught by the next check
    if (commission && !ends) errors.push("Commission is earned when a customer pays to keep the sticker, so choose a free period that ends.");
    if (commission && ends && free.keep_currency === "INR" && commission > free.keep_price) errors.push("The commission can't be more than the customer pays.");
  } else if (!price || keeps === null) errors.push("Enter what the customer pays and what the partner keeps, such as 299 and 50, or 299 and 20%.");
  else if (f.keeps_unit === "percent" && Number(f.keeps) > 0 && !keeps) errors.push(TOO_SMALL);
  else if (keeps >= price) errors.push("The partner can't keep the whole price. Choose Free for customers if you want nothing.");
  if (!errors.length && range) {
    const problem = await whyNot(c, range.first, range.last, deal);
    if (problem) errors.push(problem);
  }
  if (errors.length || !partner || !range) return renderGive(c, f, errors.join(" "));
  const sale = deal !== "free";
  const id = await adb(c).giveStickers({
    partner, ...range, deal, ...free, customer_price: sale ? price! : 0, my_price: sale ? price! - keeps! : 0, commission: sale ? 0 : commission ?? 0,
    name: `${partner.name}, ${new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}`, note: cleanText(f.note, 300), by: c.get("user").email,
  });
  if (!id) return renderGive(c, f, "Nothing was given, because one of those stickers changed a moment ago. Please try again.");
  await log(c, `Gave ${showRange(range)} to ${partner.name} (${sale ? `${deal === "now" ? "paid now" : "pay later"}, you get ${rupees(price! - keeps!)}` : `free, commission ${rupees(commission ?? 0)}`})`);
  return c.redirect(`/admin/partners/${partner.id}?done=given`);
});

const renderPartner = async (c: Ctx, err?: string) => {
  const partner = await adb(c).getPartner(c.req.param("id") ?? "");
  if (!partner) return c.html(message(c, "Partner not found", "It may have been typed wrong.", "/admin/partners", "All partners"), 404);
  const [batches, numbers, payments] = await Promise.all([adb(c).partnerBatches(partner.id), adb(c).partnerNumbers(partner.id), adb(c).partnerPayments(partner.id)]);
  return c.html(partnerPage(view(c, err), partner, batches, numbers, payments, partnerAccount(batches, adb(c).paidOf(payments)), `${c.env.ACCOUNT_ORIGIN}/partner`), err ? 400 : 200);
};
admin.get("/partners/:id", (c) => renderPartner(c));
admin.post("/partners/:id", async (c) => {
  const id = c.req.param("id") ?? "";
  const { errors, input } = await readPartner(c, await formOf(c), id);
  if (errors.length || !(await adb(c).getPartner(id))) return renderPartner(c, errors.join(" "));
  await adb(c).updatePartner(id, input);
  await log(c, `Edited partner: ${input.name}`);
  return c.redirect(`/admin/partners/${id}?done=saved`);
});
// Their page, as they see it.
admin.get("/partners/:id/page", needMoney, async (c) => {
  const x = await adb(c).getPartner(c.req.param("id") ?? "");
  if (!x) return renderPartner(c);
  const [batches, numbers, payments, activity] = await Promise.all([adb(c).partnerBatches(x.id), adb(c).partnerNumbers(x.id), adb(c).partnerPayments(x.id), adb(c).partnerActivity(x.id, monthStart())]);
  return c.html(partnerHomePage(c.get("user"), c.env.SITE_ORIGIN, x, partnerAccount(batches, adb(c).paidOf(payments)), batches, numbers, payments, activity, `/admin/partners/${x.id}`));
});
admin.post("/partners/:id/payments", needMoney, async (c) => {
  const x = await adb(c).getPartner(c.req.param("id") ?? "");
  if (!x) return renderPartner(c);
  const f = await formOf(c);
  const amount = paise(f.amount, 1_000_000);
  if (f.direction !== "in" && f.direction !== "out") return renderPartner(c, "Choose who paid.");
  if (!amount) return renderPartner(c, "Enter the amount, such as 1500.");
  await adb(c).addPartnerPayment(x.id, f.direction, amount, cleanText(f.note, 120), c.get("user").email);
  await log(c, f.direction === "in" ? `${x.name} paid ${rupees(amount)}` : `Paid ${rupees(amount)} to ${x.name}`);
  return c.redirect(`/admin/partners/${x.id}?done=paid`);
});
admin.post("/partners/:id/payments/:key{[pb][0-9]+}/cancel", needMoney, async (c) => {
  const x = await adb(c).getPartner(c.req.param("id") ?? "");
  if (!x) return renderPartner(c);
  if (await adb(c).cancelPartnerPayment(x.id, c.req.param("key") ?? "")) await log(c, `Cancelled a payment: ${x.name}`);
  return c.redirect(`/admin/partners/${x.id}?done=cancelled`);
});
admin.post("/partners/:id/active", async (c) => {
  const partner = await adb(c).getPartner(c.req.param("id") ?? "");
  if (!partner) return renderPartner(c);
  const on = (await formOf(c)).active === "1";
  await adb(c).setPartnerActive(partner.id, on);
  await log(c, `${on ? "Started" : "Stopped"} giving stickers to ${partner.name}`);
  return c.redirect(`/admin/partners/${partner.id}?done=${on ? "saved" : "stopped"}`);
});

// ---------------------------------------------------------------- countries (owner and admins only)

const markets = (c: Ctx) => createDb(c.env.DB).listMarkets();
const renderCountries = async (c: Ctx, err?: string, open?: string) => {
  const [list, sales, usage] = await Promise.all([markets(c), adb(c).salesByCountry(), createAlertsDb(c.env.DB).usage(Date.now() - 30 * 86_400_000)]);
  return c.html(countriesPage(view(c, err), list, sales, open, usage), err ? 400 : 200);
};
admin.get("/countries", need("team"), (c) => renderCountries(c, undefined, c.req.query("open")));

admin.post("/countries", need("team"), async (c) => {
  const f = await formOf(c);
  const country = f.country === ELSEWHERE ? ELSEWHERE : (f.country ?? "").toUpperCase();
  if (country !== ELSEWHERE && !isCountry(country)) return renderCountries(c, "Choose a country.");
  const list = await markets(c);
  const old = list.find((m) => m.country === country);
  if (f.add === "1") {
    if (old) return renderCountries(c, `${countryName(country)} is already in the list.`, country);
    // Starts with everything off, so nothing is sold until prices are filled in.
    const off = Object.fromEntries(PRODUCT_IDS.map((id) => [id, { on: false, price: 0 }])) as Market["products"];
    await adb(c).saveMarket({ country, currency: "INR", products: off });
    await log(c, `Added country: ${countryName(country)} (nothing on sale yet)`);
    return c.redirect(`/admin/countries?open=${country}#c-${country}`);
  }
  if (!old) return renderCountries(c, "Add the country first.");
  if (!(CURRENCIES as readonly string[]).includes(f.currency)) return renderCountries(c, "Choose a currency.", country);
  const products = {} as Market["products"];
  for (const id of PRODUCT_IDS) {
    const allowed = canSell(id, country);
    const price = paise(f[`price_${id}`], 100_000);
    const on = allowed && f[`on_${id}`] === "1";
    if (price === null || (on && (price ?? 0) < 100)) return renderCountries(c, `${countryName(country)}: enter a price of at least 1 for ${PRODUCTS[id].label.toLowerCase()}, or turn it off.`, country);
    products[id] = { on, price: allowed ? price : 0 };
  }
  const year = paise(f.whatsapp_year || "0", 100_000);
  if (year === null || (year > 0 && year < 100)) return renderCountries(c, `${countryName(country)}: enter a WhatsApp renewal price of at least 1, or 0 for none.`, country);
  await adb(c).saveMarket({ country, currency: f.currency, products });
  if (old.alerts !== undefined && f.alerts_shown === "1") {
    const [alerts, whatsapp] = [f.alerts === "1", f.whatsapp_alerts === "1"];
    await adb(c).saveMarketAlerts(country, alerts, whatsapp, year!);
    if (alerts !== old.alerts || whatsapp !== old.whatsapp_alerts || year !== old.whatsapp_year)
      await log(c, `Alerts in ${countryName(country)}: ${alerts ? "on" : "off"}, WhatsApp ${whatsapp ? `on, ${year ? `${showMoney(year, f.currency)} a year` : "no renewals"}` : "off"}`);
  }
  await log(c, `Country ${countryName(country)}: ${PRODUCT_IDS.filter((id) => canSell(id, country)).map((id) => `${PRODUCTS[id].label.toLowerCase()} ${products[id].on ? showMoney(products[id].price, f.currency) : "off"}`).join(", ")}`);
  return c.redirect(`/admin/countries?done=country&open=${country === ELSEWHERE ? "*" : country}`);
});
admin.post("/countries/remove", need("team"), async (c) => {
  const country = (await formOf(c)).country ?? "";
  if (DEFAULT_MARKETS.some((m) => m.country === country)) return renderCountries(c, "India and Everywhere else can be turned off, but not removed.");
  if (!isCountry(country)) return renderCountries(c, "Choose a country.");
  await adb(c).removeMarket(country);
  await log(c, `Removed country: ${countryName(country)}`);
  return c.redirect("/admin/countries?done=uncountry");
});

// ---------------------------------------------------------------- customers (owner and admins only: full contact details)

admin.get("/customers", need("team"), async (c) => {
  const q = cleanText(c.req.query("q"), 80);
  const show = c.req.query("show") ?? "";
  const filter: CustomerFilter = Object.hasOwn(CUSTOMER_FILTERS, show) ? (show as CustomerFilter) : "all";
  const pageNo = whole(c.req.query("page"), 1, 9999) ?? 1;
  const country = isCountry(c.req.query("country") ?? "") ? c.req.query("country")! : "";
  const [rows, counts, countries] = await Promise.all([
    adb(c).listCustomers(q, filter, country, 31, (pageNo - 1) * 30),
    adb(c).customerCounts(monthStart()),
    adb(c).customerCountries(),
  ]);
  return c.html(customersPage(view(c), rows.slice(0, 30), counts, { q, filter, country, countries, pageNo, more: rows.length > 30 }));
});
/** Everyone who said yes, for an email tool. Each row has that person's own unsubscribe link. */
admin.get("/customers/offers.csv", need("team"), async (c) => {
  const channel = c.req.query("channel") === "whatsapp" ? "whatsapp" : "email";
  const people = await adb(c).listOfferYes(channel);
  // Quoted, and a leading = + - @ is defused so a spreadsheet can't run a name as a formula.
  const cell = (v: string) => `"${(/^[=+\-@\t]/.test(v) && !/^\+\d+$/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const rows = await Promise.all(
    people.map(async (p) =>
      [p.address, p.name, p.country, new Date(p.created_at).toISOString(), `${c.env.ACCOUNT_ORIGIN}/unsubscribe?u=${p.user_id}&t=${await unsubscribeToken(c.env.TAG_LINK_SECRET, p.user_id)}`].map(cell).join(",")
    )
  );
  await log(c, `Downloaded the ${channel === "email" ? "email" : "WhatsApp"} offers list (${people.length} people)`);
  return c.body([`${channel},name,country,agreed_on,unsubscribe_link`, ...rows].join("\n") + "\n", 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="offers-${channel}.csv"`,
  });
});
admin.get("/customers/:key", need("team"), async (c) => {
  const customer = await adb(c).getCustomer(c.req.param("key") ?? "");
  if (!customer) return c.html(message(c, "Customer not found", "They may have signed in since, which moves them to their own account. Search again.", "/admin/customers", "All customers"), 404);
  const { tags, orders, consents } = await adb(c).customerDetails(customer);
  return c.html(customerPage(view(c), customer, tags, orders, consents));
});

// ---------------------------------------------------------------- orders and stickers

admin.get("/orders", need("money"), async (c) => {
  const pageNo = whole(c.req.query("page"), 1, 9999) ?? 1;
  const [rows, refunds] = await Promise.all([adb(c).listOrders(31, (pageNo - 1) * 30), adb(c).listRefunds()]);
  return c.html(ordersPage(view(c), rows.slice(0, 30), refunds, pageNo, rows.length > 30));
});
/** Runs the hourly check now. */
admin.post("/refunds/check", need("money"), async (c) => {
  try {
    const { found, paused } = await checkRefunds(c.env);
    if (found) await log(c, `Found ${found} refund${found === 1 ? "" : "s"} in Razorpay, paused ${paused} sticker${paused === 1 ? "" : "s"}`);
    return c.redirect(`/admin/orders?done=${found ? "refunds" : "norefunds"}`);
  } catch (error) {
    if (/no such (table|column)/i.test(String(error))) throw error;
    console.error("Refund check failed", error);
    return c.html(message(c, "Couldn't check Razorpay", "Please try again in a moment. It's also checked every hour.", "/admin/orders", "Website orders"), 502);
  }
});
admin.get("/stickers", async (c) => {
  // A pasted link works too: only the last part is the ID.
  const q = cleanText(c.req.query("q"), 80).replace(/^https?:\/\/[^/]+\//i, "").replace(/[/?#].*$/, "");
  return c.html(stickersPage(view(c), q, q ? await adb(c).findStickers(q) : [], c.env.TAG_ORIGIN));
});
admin.post(`/stickers/:id{${TAG_ID_PATTERN}}/block`, need("stickers"), async (c) => {
  const id = c.req.param("id") ?? "";
  const block = (await formOf(c)).block === "1";
  await adb(c).setBlocked(id, block);
  await log(c, `Turned sticker ${id} ${block ? "off" : "back on"}`);
  return c.redirect(`/admin/stickers?q=${id}&done=${block ? "off" : "on"}`);
});

// ---------------------------------------------------------------- team

const renderTeam = async (c: Ctx, err?: string) => {
  const [staff, recent] = await Promise.all([adb(c).listStaff(), adb(c).recentLog()]);
  return c.html(teamPage(view(c, err), staff, ownerEmails(c.env), recent), err ? 400 : 200);
};
admin.get("/team", need("team"), (c) => renderTeam(c));

/** Admins manage managers. Only the owner manages admins. */
const mayManage = (c: Ctx, role: string) => c.get("access").role === "owner" || role === "manager";

admin.post("/team", need("team"), async (c) => {
  const f = await formOf(c);
  const email = cleanEmail(f.email).toLowerCase();
  const role = f.role === "admin" ? "admin" : "manager";
  if (!email) return renderTeam(c, "Enter their Google account email.");
  if (ownerEmails(c.env).includes(email)) return renderTeam(c, "That's the owner, who already has full access.");
  const existing = await adb(c).getStaff(email);
  if (!mayManage(c, role) || (existing && !mayManage(c, existing.role))) return renderTeam(c, "Only the owner can add or change admins.");
  if (existing && f.update !== "1") return renderTeam(c, `${email} is already on the team. Change or remove them in the list.`);
  const on = (k: string) => (role === "admin" || f[k] === "1" ? 1 : 0);
  await adb(c).saveStaff({ email, role, can_create: on("can_create"), can_money: on("can_money"), can_stickers: on("can_stickers"), added_by: c.get("user").email });
  await log(c, `${existing ? "Changed access for" : "Added"} ${email} (${role})`);
  return c.redirect("/admin/team?done=added");
});
admin.post("/team/remove", need("team"), async (c) => {
  const email = ((await formOf(c)).email ?? "").toLowerCase();
  const existing = await adb(c).getStaff(email);
  if (!existing) return renderTeam(c, "That person isn't on the team.");
  if (!mayManage(c, existing.role)) return renderTeam(c, "Only the owner can remove admins.");
  await adb(c).removeStaff(email);
  await log(c, `Removed ${email}`);
  return c.redirect("/admin/team?done=removed");
});

export default admin;
