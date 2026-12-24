import type { Context } from "hono";
import { devLoginAllowed } from "./auth";
import type { Env } from "./env";

/**
 * Where the visitor is, worked out by Cloudflare from their connection. Country and time zone only.
 * Either can be "" (VPN, Tor, unknown), so nothing may depend on it.
 */
export const geo = (c: Context<any>): { country: string; timeZone: string } => {
  // Local testing: x-test-geo: US|America/New_York
  const test = devLoginAllowed(c as Context<Env>) ? c.req.header("x-test-geo") : undefined;
  if (test !== undefined) return { country: test.split("|")[0] ?? "", timeZone: test.split("|")[1] ?? "" };
  const cf = (c.req.raw as Request & { cf?: { country?: string; timezone?: string } }).cf;
  const country = cf?.country ?? "";
  return { country: /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : "", timeZone: cf?.timezone ?? "" };
};
