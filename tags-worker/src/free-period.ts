// Rules for free stickers that need one payment after a while. No database or page code here.
import type { Tag } from "./db";

const DAY = 86_400_000;
const INDIA = "Asia/Kolkata";
/** After a free period in months, everything keeps working this many extra days. A trial in days stops when it ends. */
export const EXTRA_DAYS = 7;

/** Months, or days when days isn't null. Zero days means the customer pays before using it. */
export type Period = { months: number; days: number | null };
export type Terms = Period & { price: number; currency: string };
/** Stored in free_until when there was no free time at all: always in the past, and never shown as a date. */
export const NO_FREE_TIME = 1;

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

/** The free period ends at the customer's midnight after the same date N months later. 31 Jan + 1 month = 28 Feb. Days work the same way. */
export const freeUntil = (from: number, { months, days }: Period, timeZone?: string | null) => {
  if (days === 0) return NO_FREE_TIME;
  const tz = zone(timeZone);
  const d = localParts(from, tz);
  if (days !== null) return midnight(d.year, d.month, d.day + days + 1, tz);
  const lastDay = new Date(Date.UTC(d.year, d.month + months + 1, 0)).getUTCDate();
  return midnight(d.year, d.month + months, Math.min(d.day, lastDay) + 1, tz);
};

/** "due" = no free time, waiting for the first payment. */
export type FreeState = "none" | "paid" | "due" | "free" | "extra" | "ended" | "refunded";
type FreeTag = Pick<Tag, "free_until" | "paid_at" | "refunded_at" | "extra_days">;
export const freeState = (t: FreeTag, at = Date.now()): FreeState => {
  if (t.refunded_at) return "refunded";
  if (t.paid_at) return "paid";
  if (!t.free_until) return "none";
  if (t.free_until === NO_FREE_TIME) return "due";
  return at < t.free_until ? "free" : at < t.free_until + (t.extra_days ?? EXTRA_DAYS) * DAY ? "extra" : "ended";
};
/** Only the emergency contact stays on the scan page. */
export const isPaused = (t: FreeTag) => ["due", "ended", "refunded"].includes(freeState(t));
export const canPay = (t: FreeTag) => ["due", "free", "extra", "ended", "refunded"].includes(freeState(t));

const showDate = (ms: number, tz?: string | null) => new Date(ms).toLocaleDateString("en-IN", { timeZone: zone(tz), day: "numeric", month: "long", year: "numeric" });
/** Last day of the free period, and last day before contact buttons pause. */
export const lastFreeDay = (until: number, tz?: string | null) => showDate(until - 1, tz);
// Midday of the last day, so a clock change in between can't show the wrong date.
export const lastExtraDay = (until: number, tz?: string | null, extra = EXTRA_DAYS) => showDate(until + extra * DAY - DAY / 2, tz);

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
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const periodText = (p: Period) => (p.days === null ? count(p.months, "month") : count(p.days, "day"));
/** A batch's free period, or null if its stickers are free with no end date. */
export const periodOf = (b: { free_months?: number; free_days?: number | null }): Period | null => {
  const days = b.free_days ?? null;
  return days !== null || b.free_months ? { months: b.free_months ?? 0, days } : null;
};
/** "Free for 3 days", "Pay before using it" or "Always free". */
export const periodLabel = (b: { free_months?: number; free_days?: number | null }) => {
  const p = periodOf(b);
  return !p ? "Always free" : p.days === 0 ? "Pay before using it" : `Free for ${periodText(p)}`;
};
