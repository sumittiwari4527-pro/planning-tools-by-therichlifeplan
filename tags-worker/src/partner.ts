import { Hono } from "hono";
import { accountMessagePage } from "./account-views";
import { createAdminDb } from "./admin-db";
import { monthStart } from "./admin";
import { currentUser } from "./auth";
import { createDb } from "./db";
import type { Bindings, Env } from "./env";
import { partnerAccount } from "./partner-account";
import { partnerHomePage } from "./partner-views";

/** The active partner who uses this Google account, or null. */
export const activePartner = async (env: Bindings, email: string) => {
  const partner = await createAdminDb(env.DB).partnerByEmail(email.toLowerCase());
  return partner?.active ? partner : null;
};

/** Read only. The partner comes from who is signed in, never from the address, so nobody can ask for someone else's page. */
const partner = new Hono<Env>();
partner.get("/", async (c) => {
  c.header("Cache-Control", "no-store");
  const siteOrigin = c.env.SITE_ORIGIN;
  const user = await currentUser(c, createDb(c.env.DB));
  if (!user) return c.redirect("/login?next=/partner");
  const x = await activePartner(c.env, user.email);
  if (!x) return c.html(accountMessagePage("No partner page for this account", `You're signed in as ${user.email}. If you sell our stickers, sign out and use the Gmail you gave us, or ask us to check it.`, { siteOrigin, cta: { href: "/dashboard", label: "My account" } }), 404);
  const a = createAdminDb(c.env.DB);
  const [batches, numbers, payments, activity] = await Promise.all([a.partnerBatches(x.id), a.partnerNumbers(x.id), a.partnerPayments(x.id), a.partnerActivity(x.id, monthStart())]);
  return c.html(partnerHomePage(user, siteOrigin, x, partnerAccount(batches, a.paidOf(payments)), batches, numbers, payments, activity));
});
partner.onError((err, c) => {
  console.error(err);
  return c.html(accountMessagePage("Please try again in a few minutes", "We couldn't open your partner page just now.", { siteOrigin: c.env.SITE_ORIGIN, cta: { href: "/partner", label: "Try again" } }), 503);
});
export default partner;
