// Small, dependency-free helpers shared across the worker.

// No 0/o/1/l/i so IDs are easy to read aloud and type.
const ID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

export const TAG_ID_PATTERN = "[2-9a-hjkmnp-z]{8}";
export const TAG_ID_REGEX = new RegExp(`^${TAG_ID_PATTERN}$`);

export const randomId = (length = 8) => {
  // Rejection sampling keeps the distribution uniform.
  const out: string[] = [];
  const limit = 256 - (256 % ID_ALPHABET.length);
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < limit) out.push(ID_ALPHABET[byte % ID_ALPHABET.length]);
      if (out.length === length) break;
    }
  }
  return out.join("");
};

export const randomToken = (bytes = 32) =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

export const sha256Hex = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

export const hmacSha256Hex = async (secret: string, message: string) => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

export const timingSafeEqualStr = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

/** Keeps a leading + and digits only. Returns "" when it isn't a plausible phone number. */
export const cleanPhone = (value: unknown) => {
  const raw = String(value ?? "").trim();
  const cleaned = (raw.startsWith("+") ? "+" : "") + raw.replace(/\D/g, "");
  return /^\+?[0-9]{7,15}$/.test(cleaned) ? cleaned : "";
};

export const cleanEmail = (value: unknown) => {
  const email = String(value ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 120 ? email : "";
};

export const cleanText = (value: unknown, max: number) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);

/** wa.me needs the full international number as digits only. */
export const whatsappDigits = (phone: string) => phone.replace(/\D/g, "");

export const now = () => Date.now();

const base64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

/**
 * Secret part of an "activate this sticker" link. Derived from the sticker ID, so it never
 * needs storing; bumping token_version invalidates links already shared.
 */
const signedToken = async (secret: string, purpose: string, tagId: string, tokenVersion: number) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${purpose}:${tagId}:${tokenVersion}`));
  return base64url(sig).slice(0, 22);
};

export const activationToken = (secret: string, tagId: string, tokenVersion: number) =>
  signedToken(secret, "activate", tagId, tokenVersion);

/** One-time "take over this sticker" link created by its owner. */
export const transferToken = (secret: string, tagId: string, tokenVersion: number) =>
  signedToken(secret, "transfer", tagId, tokenVersion);

/** "Stop offers" link for one person. Never expires. */
export const unsubscribeToken = (secret: string, userId: string) => signedToken(secret, "unsubscribe", userId, 0);
