// Push notifications from the website (Web Push), using only what's built into Workers.
// Encryption: RFC 8291. Proof that it's us: RFC 8292 (VAPID).
import type { Bindings } from "./env";

const utf8 = (s: string) => new TextEncoder().encode(s);
export const fromBase64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const toBase64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
};

export type Device = { id: string; endpoint: string; p256dh: string; auth: string };
export const pushReady = (env: Bindings) => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

/** Only the browsers' own push services. Anything else could make us call an address of someone's choosing. */
const SERVICES = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
export const isPushEndpoint = (value: string, testOrigin?: string) => {
  try {
    const url = new URL(value);
    if (testOrigin && url.origin === testOrigin) return true;
    return url.protocol === "https:" && !url.port && value.length < 1000 && SERVICES.some((s) => s.test(url.hostname));
  } catch {
    return false;
  }
};
export const areKeys = (p256dh: string, auth: string) => {
  try {
    const key = fromBase64url(p256dh);
    return key.length === 65 && key[0] === 4 && fromBase64url(auth).length === 16;
  } catch {
    return false;
  }
};

const hkdf = async (salt: Uint8Array, secret: Uint8Array, info: Uint8Array, length: number) => {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
};

const encrypt = async (text: string, device: Device) => {
  const theirs = fromBase64url(device.p256dh);
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const ours = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  // Cloudflare's types call this "$public", but the standard name is the one that works.
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey } as never, pair.privateKey, 256));
  const secret = await hkdf(fromBase64url(device.auth), shared, join(utf8("WebPush: info\0"), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await hkdf(salt, secret, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, secret, utf8("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, join(utf8(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
};

const authorization = async (env: Bindings, endpoint: string) => {
  const pub = fromBase64url(env.VAPID_PUBLIC_KEY!);
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x: toBase64url(pub.slice(1, 33)), y: toBase64url(pub.slice(33, 65)), d: env.VAPID_PRIVATE_KEY! },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const part = (v: unknown) => toBase64url(utf8(JSON.stringify(v)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.REMINDER_REPLY_TO ? `mailto:${env.REMINDER_REPLY_TO}` : env.SITE_ORIGIN };
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
  return `vapid t=${unsigned}.${toBase64url(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(unsigned)))}, k=${env.VAPID_PUBLIC_KEY}`;
};

/** "gone" = that phone turned notifications off or cleared its browser, so it should be forgotten. */
export const sendPush = async (env: Bindings, device: Device, message: unknown, topic: string): Promise<"sent" | "gone" | "failed"> => {
  try {
    const res = await fetch(device.endpoint, {
      method: "POST",
      headers: {
        Authorization: await authorization(env, device.endpoint),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "1800", // No use telling someone to move their car hours later.
        Urgency: "high",
        Topic: topic, // A reminder replaces the first alert if the phone was offline.
      },
      body: await encrypt(JSON.stringify(message), device),
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) return "sent";
    if (res.status === 404 || res.status === 410) return "gone";
    console.error("Push not accepted", new URL(device.endpoint).hostname, res.status, (await res.text()).slice(0, 200));
  } catch (error) {
    console.error("Push failed", error);
  }
  return "failed";
};
