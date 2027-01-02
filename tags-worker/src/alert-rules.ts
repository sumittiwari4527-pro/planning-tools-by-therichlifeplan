// Words, limits and decisions for alerts. No database, network or page code here.
import type { Tag } from "./db";

const MINUTE = 60_000;
const DAY = 86_400_000;

/** What someone can tell the owner. Fixed choices, so nobody can send abuse. */
export const REASONS = {
  move: { button: "Ask owner to move car", title: "Please move your car", text: "Someone at your car needs you to move it." },
  lights: { button: "Lights are on or window is open", title: "Your lights are on or a window is open", text: "Someone at your car noticed this and wanted to tell you." },
  danger: { button: "Car is being towed or is damaged", title: "Your car is being towed or is damaged", text: "Someone at your car reported this. Please check on it now." },
} as const;
export type Reason = keyof typeof REASONS;
export const isReason = (v: unknown): v is Reason => typeof v === "string" && Object.hasOwn(REASONS, v);
export const TEST = { title: "Your test alert is here", text: "Tap to confirm that alerts reach you." };
export const reasonLabel = (r: string) => (isReason(r) ? { move: "Move car", lights: "Lights or window", danger: "Towed or damaged" }[r] : "Test alert");

/** again: minutes after which the person waiting may send a reminder. */
export const REPLIES = {
  coming5: { text: "Coming in 5 minutes", again: 5 },
  coming15: { text: "Coming in 15 minutes", again: 15 },
  cant: { text: "Can't come right now", again: 0 },
  notthere: { text: "My car isn't there", again: 0 },
} as const;
export type Reply = keyof typeof REPLIES;
export const isReply = (v: unknown): v is Reply => typeof v === "string" && Object.hasOwn(REPLIES, v);

export const WAIT = 3 * MINUTE;
export const COOLDOWN = 5 * MINUTE;
/** After this the links stop working and the alert can't be answered. */
export const LINK_LIFE = 6 * 60 * MINUTE;
export const MUTE = 60 * MINUTE;
export const KEEP = 90 * DAY;
export const PER_DAY = 20;
export const TESTS_PER_DAY = 8;
export const WRONG_TRIES = 10;
export const WRONG_WINDOW = 15 * MINUTE;
export const MAX_DEVICES = 5;
export const WHATSAPP_PER_MONTH = 10;
export const MONTH = 30 * DAY;
export const INCLUDED_YEAR = 365 * DAY;

export type Privacy = "everyone" | "no_reply" | "nobody";
export const PRIVACY: Privacy[] = ["everyone", "no_reply", "nobody"];
export type AlertSettings = {
  tag_id: string;
  user_id: string;
  push: number;
  email: number;
  whatsapp: number;
  whatsapp_verified: string;
  whatsapp_until: number | null;
  privacy: Privacy;
  tested_at: number | null;
  muted_until: number | null;
  wrong_tries: number;
  wrong_since: number;
};
export type Alert = {
  id: string;
  reply_key: string;
  tag_id: string;
  user_id: string;
  reason: string;
  created_at: number;
  reply: string | null;
  replied_at: number | null;
  reminded_at: number | null;
  thanked_at: number | null;
  reported_at: number | null;
  failed: number;
  push_sent: number;
  emails_sent: number;
  wa_sent: number;
  wa_id: string | null;
};

export const anyOn = (s: Pick<AlertSettings, "push" | "email" | "whatsapp"> | null | undefined) => !!s && !!(s.push || s.email || s.whatsapp);
export const isMuted = (s: AlertSettings, at = Date.now()) => !!s.muted_until && s.muted_until > at;
/** The choice only counts once a test alert has reached the owner. Until then they could become unreachable. */
export const privacyNow = (s: AlertSettings | null | undefined): Privacy => (s && anyOn(s) && s.tested_at ? s.privacy : "everyone");

const plain = (v: string) => v.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
/** The part of the number plate the person scanning must type: its last 4 characters. */
export const plateTail = (vehicleNo: string) => plain(vehicleNo).slice(-4);
export const plateMatches = (vehicleNo: string, typed: unknown) => {
  const tail = plateTail(vehicleNo);
  const given = plain(String(typed ?? "").slice(0, 40));
  // Someone who types the whole number plate is right too.
  return tail.length > 0 && given.length >= tail.length && plain(vehicleNo).endsWith(given);
};
/** The number plate with the answer hidden. */
export const maskPlate = (vehicleNo: string) => {
  let hide = plateTail(vehicleNo).length;
  return [...vehicleNo].reverse().map((ch) => (hide > 0 && plain(ch) ? (hide--, "•") : ch)).reverse().join("");
};

/** When the person waiting may send their one reminder, or null. */
export const remindAt = (a: Alert) => {
  if (a.reminded_at || a.reported_at || a.thanked_at || a.failed) return null;
  if (!a.reply) return a.created_at + WAIT;
  const again = isReply(a.reply) ? REPLIES[a.reply].again : 0;
  return again ? (a.replied_at ?? a.created_at) + again * MINUTE : null;
};
export const isOver = (a: Alert, at = Date.now()) => at - a.created_at > LINK_LIFE;

/** Where WhatsApp alerts for a sticker go. Needs the country code. */
export const whatsappNumber = (t: Pick<Tag, "whatsapp_phone" | "phone">) => [t.whatsapp_phone, t.phone].find((n) => n.startsWith("+")) ?? "";
export const whatsappWording = (phone: string, yearly?: string) =>
  `Send alerts about my car to me on WhatsApp at ${phone}, from RichLifeTools. The first year is included, up to ${WHATSAPP_PER_MONTH} alerts a month.${yearly ? ` After that it's ${yearly} a year, only if I choose to renew.` : ""} I can turn this off here or reply STOP.`;
