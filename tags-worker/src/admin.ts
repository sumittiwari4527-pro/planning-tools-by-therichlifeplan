// Admin dashboard at /admin. Every request checks the signed-in person's access again,
// so removing someone from the team takes effect on their next click.
import { Hono } from "hono";
import type { Context } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { accountMessagePage } from "./account-views";
import { CHANNELS, createAdminDb, CUSTOMER_FILTERS, type CustomerFilter, saleRule, type Channel } from "./admin-db";
import {
  adminHomePage, batchesPage, batchPage, countriesPage, customerPage, customersPage, newBatchPage, ordersPage, stickersPage, teamPage,
  type Access, type BatchForm, type Page,
} from "./admin-views";
import { currentUser } from "./auth";
import { countryName, CURRENCIES, canSell, DEFAULT_MARKETS, ELSEWHERE, isCountry, PRODUCT_IDS, PRODUCTS, type Market } from "./markets";
import { createDb, type User } from "./db";
import type { Bindings, Env } from "./env";
import { money as showMoney, rupees } from "./free-period";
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
  const missing = /no such (table|column)/i.test(String(err));
  return c.html(
    message(c, missing ? "One step left" : "Something went wrong", missing ? "The database update for the admin dashboard hasn't been run yet. Run: npm run db:migrate:remote" : "Please try again in a moment."),
    missing ? 503 : 500
  );
});

const DONE: Record<string, string> = {
  created: "Stickers created. Open Print files to download the PDF.",
  deleted: "Batch deleted.",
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
  const done = DONE[c.req.query("done") ?? ""];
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
const monthStart = () => {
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
const FREE_MONTHS = ["0", "1", "2", "3", "6", "12"];
const readBatch = (f: BatchForm, money: boolean, channel: string) => {
  const errors: string[] = [];
  const customer = money ? paise(f.customer_price, 100_000) : 0;
  const mine = money ? paise(f.my_price, 100_000) : 0;
  if (customer === null || mine === null) errors.push("Prices must be amounts such as 199 or 149.50.");
  let months = 0;
  let keep = 0;
  let currency = "INR";
  if (channel === "free" && money) {
    if (!FREE_MONTHS.includes(f.free_months)) errors.push("Choose how long the stickers are free.");
    months = Number(f.free_months) || 0;
    const price = paise(f.keep_price, 100_000);
    if (months && (!price || price < 100)) errors.push("Enter the price after the free period, at least 1.");
    if (months) currency = (CURRENCIES as readonly string[]).includes(f.keep_currency) ? f.keep_currency : "INR";
    keep = months ? price ?? 0 : 0;
  }
  const name = cleanText(f.name, 80);
  if (name.length < 2) errors.push("Give the batch a name.");
  const phone = cleanPhone(f.contact_phone);
  if ((f.contact_phone ?? "").trim() && !phone) errors.push("Their phone number doesn't look right.");
  return {
    errors,
    input: { name, contact_name: cleanText(f.contact_name, 80), contact_phone: phone, note: cleanText(f.note, 300), customer_price: customer ?? 0, my_price: mine ?? 0, free_months: months, keep_price: keep, keep_currency: currency },
  };
};

// ---------------------------------------------------------------- overview

admin.get("/", async (c) => {
  const [totals, batches, reminders, refunded] = await Promise.all([adb(c).totals(monthStart()), adb(c).listBatches(), adb(c).reminderHealth(), adb(c).refundTotal()]);
  return c.html(adminHomePage(view(c), totals, batches, { ...reminders, ready: remindersReady(c.env) }, refunded));
});

// ---------------------------------------------------------------- batches

admin.get("/batches", async (c) => {
  const channel = c.req.query("channel") ?? "";
  const all = await adb(c).listBatches();
  return c.html(batchesPage(view(c), channel ? all.filter((b) => b.channel === channel) : all, channel));
});
admin.get("/batches/new", need("create"), (c) => c.html(newBatchPage(view(c))));

admin.post("/batches", need("create"), async (c) => {
  const f = await formOf(c);
  const { errors, input } = readBatch(f, c.get("access").money, f.channel);
  if (f.channel === "free" && !c.get("access").money) errors.unshift("Free giveaway stickers need someone with money access, because they set a price.");
  const quantity = whole(f.quantity, 1, 500);
  if (!CHANNELS.includes(f.channel as Channel)) errors.unshift("Choose where the stickers are going.");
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
  const [payments, tags, kept] = await Promise.all([money ? adb(c).listPayments(b.id) : [], adb(c).batchTags(b.id), money && b.kept ? adb(c).listKept(b.id) : []]);
  // After "#", so a long list of sticker IDs never reaches a server log or hits a length limit.
  const printUrl = `${c.env.SITE_ORIGIN}/parking/sticker#batch=1&theme=${b.theme}&tag=${tags.filter((t) => !t.blocked_at).map((t) => t.id).join(",")}`;
  return c.html(batchPage(view(c, err), b, payments, printUrl, kept), err ? 400 : 200);
};
admin.get("/batches/:id", (c) => renderBatch(c));

admin.post("/batches/:id", need("create"), async (c) => {
  const b = await loadBatch(c);
  if (!b) return noBatch(c);
  const money = c.get("access").money && (saleRule(b.channel) !== "none" || b.channel === "free");
  const { errors, input } = readBatch(await formOf(c), money, b.channel);
  if (saleRule(b.channel) === "none") input.customer_price = input.my_price = 0;
  if (errors.length) return renderBatch(c, errors.join(" "));
  await adb(c).updateBatch(b.id, input, money);
  await log(c, `Edited batch: ${input.name}${money && input.my_price !== b.my_price ? ` (you get ${rupees(b.my_price)} → ${rupees(input.my_price)})` : ""}${money && (input.free_months !== b.free_months || input.keep_price !== b.keep_price || input.keep_currency !== b.keep_currency) ? ` (free ${input.free_months || "no end"} months, then ${showMoney(input.keep_price, input.keep_currency)})` : ""}`);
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
  if (!b || saleRule(b.channel) === "none") return noBatch(c);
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
  if (!(await adb(c).deleteBatch(b.id))) return renderBatch(c, "This batch can't be deleted because it has activated stickers, Amazon sales or a payment.");
  await log(c, `Deleted batch: ${b.name} (${b.quantity} stickers)`);
  return c.redirect("/admin/batches?done=deleted");
});
admin.get("/batches/:id/stickers.csv", async (c) => {
  const b = await loadBatch(c);
  if (!b) return noBatch(c);
  const rows = (await adb(c).batchTags(b.id)).map((t) =>
    [t.id, `${c.env.TAG_ORIGIN}/${t.id}`, t.blocked_at ? "turned off" : t.owner_id || t.activated_at ? "activated" : "not activated", t.activated_at ? new Date(t.activated_at).toISOString().slice(0, 10) : ""].join(",")
  );
  return c.body(["sticker_id,link,status,activated_on", ...rows].join("\n") + "\n", 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="stickers-${b.id}.csv"`,
  });
});

// ---------------------------------------------------------------- countries (owner and admins only)

const markets = (c: Ctx) => createDb(c.env.DB).listMarkets();
const renderCountries = async (c: Ctx, err?: string, open?: string) => {
  const [list, sales] = await Promise.all([markets(c), adb(c).salesByCountry()]);
  return c.html(countriesPage(view(c, err), list, sales, open), err ? 400 : 200);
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
  await adb(c).saveMarket({ country, currency: f.currency, products });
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
