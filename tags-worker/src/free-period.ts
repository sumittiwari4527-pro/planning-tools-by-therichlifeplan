// Rules for free stickers that need one payment after a while. No database or page code here.
import type { Tag } from "./db";

const DAY = 86_400_000;
const IST = 19_800_000; // UTC+5:30
/** After the free period, everything keeps working this many extra days. */
export const EXTRA_DAYS = 7;

export type Terms = { months: number; price: number };

/** The free period ends at midnight (India) after the same date N months later. 31 Jan + 1 month = 28 Feb. */
export const freeUntil = (from: number, months: number) => {
  const d = new Date(from + IST);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0)).getUTCDate();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, Math.min(d.getUTCDate(), lastDay) + 1) - IST;
};

export type FreeState = "none" | "paid" | "free" | "extra" | "ended";
export const freeState = (t: Pick<Tag, "free_until" | "paid_at">, at = Date.now()): FreeState => {
  if (t.paid_at) return "paid";
  if (!t.free_until) return "none";
  return at < t.free_until ? "free" : at < t.free_until + EXTRA_DAYS * DAY ? "extra" : "ended";
};
export const canPay = (t: Pick<Tag, "free_until" | "paid_at">) => ["free", "extra", "ended"].includes(freeState(t));

const showDate = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });
/** Last day of the free period, and last day before contact buttons pause. */
export const lastFreeDay = (until: number) => showDate(until - 1);
export const lastExtraDay = (until: number) => showDate(until + EXTRA_DAYS * DAY - 1);

export const rupees = (paise: number) => `${paise < 0 ? "-" : ""}₹${(Math.abs(paise) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const monthsText = (n: number) => `${n} month${n === 1 ? "" : "s"}`;
