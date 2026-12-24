// Rules for free stickers that need one payment after a while. No database or page code here.
import type { Tag } from "./db";

const DAY = 86_400_000;
const INDIA = "Asia/Kolkata";
/** After the free period, everything keeps working this many extra days. */
export const EXTRA_DAYS = 7;

export type Terms = { months: number; price: number; currency: string };

/** The customer's time zone if we know it, otherwise India. */
export const zone = (tz?: string | null) => {
  try {
    if (tz) return new Intl.DateTimeFormat("en", { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    // Unknown name: fall through.
  }
  return INDIA;
};
const localParts = (ms: number, tz: string) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(ms)
      .map((x) => [x.type, Number(x.value)])
  );
  return { year: p.year, month: p.month - 1, day: p.day, asUtc: Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) };
};
/** When a date starts in a time zone. Checked twice so clock changes don't shift it. */
const midnight = (year: number, month: number, day: number, tz: string) => {
  const target = Date.UTC(year, month, day);
  let t = target;
  for (let i = 0; i < 2; i++) t = target - (localParts(t, tz).asUtc - t);
  return t;
};

/** The free period ends at the customer's midnight after the same date N months later. 31 Jan + 1 month = 28 Feb. */
export const freeUntil = (from: number, months: number, timeZone?: string | null) => {
  const tz = zone(timeZone);
  const d = localParts(from, tz);
  const lastDay = new Date(Date.UTC(d.year, d.month + months + 1, 0)).getUTCDate();
  return midnight(d.year, d.month + months, Math.min(d.day, lastDay) + 1, tz);
};

export type FreeState = "none" | "paid" | "free" | "extra" | "ended" | "refunded";
export const freeState = (t: Pick<Tag, "free_until" | "paid_at" | "refunded_at">, at = Date.now()): FreeState => {
  if (t.refunded_at) return "refunded";
  if (t.paid_at) return "paid";
  if (!t.free_until) return "none";
  return at < t.free_until ? "free" : at < t.free_until + EXTRA_DAYS * DAY ? "extra" : "ended";
};
/** Only the emergency contact stays on the scan page. */
export const isPaused = (t: Pick<Tag, "free_until" | "paid_at" | "refunded_at">) => ["ended", "refunded"].includes(freeState(t));
export const canPay = (t: Pick<Tag, "free_until" | "paid_at" | "refunded_at">) => ["free", "extra", "ended", "refunded"].includes(freeState(t));

const showDate = (ms: number, tz?: string | null) => new Date(ms).toLocaleDateString("en-IN", { timeZone: zone(tz), day: "numeric", month: "long", year: "numeric" });
/** Last day of the free period, and last day before contact buttons pause. */
export const lastFreeDay = (until: number, tz?: string | null) => showDate(until - 1, tz);
// Midday of the last day, so a clock change in between can't show the wrong date.
export const lastExtraDay = (until: number, tz?: string | null) => showDate(until + EXTRA_DAYS * DAY - DAY / 2, tz);

/** 9900 → ₹99, 499 USD → $4.99. Amounts are in the currency's smallest unit. */
export const money = (amount: number, currency = "INR") => {
  const whole = amount % 100 === 0;
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount / 100);
};
export const rupees = (paise: number) => money(paise);
export const monthsText = (n: number) => `${n} month${n === 1 ? "" : "s"}`;
