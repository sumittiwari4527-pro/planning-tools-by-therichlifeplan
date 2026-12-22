import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { Google, decodeIdToken, generateCodeVerifier, generateState } from "arctic";
import type { Db, User } from "./db";
import type { Env } from "./env";
import { randomToken, sha256Hex } from "./util";

const SESSION_COOKIE = "rlt_session";
const OAUTH_COOKIE = "rlt_oauth";
/** Readable by the main website, only so its header can say "My account" instead of "Sign in". Proves nothing. */
const HINT_COOKIE = "rlt_signed_in";
const SESSION_DAYS = 60;

const isLocal = (c: Context<Env>) => {
  const { hostname } = new URL(c.req.url);
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost");
};

const cookieOpts = (c: Context<Env>, maxAge: number) => ({
  path: "/",
  httpOnly: true,
  secure: !isLocal(c),
  sameSite: "Lax" as const,
  maxAge,
});

/** Shared by the website and its subdomains, e.g. richlifetools.com. Not set on localhost. */
const hintDomain = (c: Context<Env>) => {
  const host = new URL(c.env.SITE_ORIGIN).hostname.replace(/^www\./, "");
  return isLocal(c) || !new URL(c.env.ACCOUNT_ORIGIN).hostname.endsWith(`.${host}`) ? undefined : host;
};

export const rememberSignedIn = (c: Context<Env>) =>
  setCookie(c, HINT_COOKIE, "1", { ...cookieOpts(c, SESSION_DAYS * 86_400), httpOnly: false, domain: hintDomain(c) });

/** Only allow redirects to paths on this site, never to another domain. */
export const safeNext = (value: string | undefined | null) =>
  value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : "/dashboard";

const google = (c: Context<Env>) =>
  new Google(c.env.GOOGLE_CLIENT_ID, c.env.GOOGLE_CLIENT_SECRET, `${c.env.ACCOUNT_ORIGIN}/auth/google/callback`);

export const startGoogleLogin = (c: Context<Env>) => {
  const state = generateState();
  const codeVerifier = generateCodeVerifier();
  const url = google(c).createAuthorizationURL(state, codeVerifier, ["openid", "email", "profile"]);
  url.searchParams.set("prompt", "select_account");
  const next = safeNext(c.req.query("next"));
  setCookie(c, OAUTH_COOKIE, JSON.stringify({ state, codeVerifier, next }), cookieOpts(c, 600));
  return c.redirect(url.toString());
};

export const finishGoogleLogin = async (c: Context<Env>, db: Db) => {
  const raw = getCookie(c, OAUTH_COOKIE);
  deleteCookie(c, OAUTH_COOKIE, { path: "/" });
  const saved = raw ? (JSON.parse(raw) as { state: string; codeVerifier: string; next: string }) : null;
  const code = c.req.query("code");
  if (!saved || !code || c.req.query("state") !== saved.state) {
    throw new Error("Sign-in expired. Please try again.");
  }

  const tokens = await google(c).validateAuthorizationCode(code, saved.codeVerifier);
  const claims = decodeIdToken(tokens.idToken()) as {
    sub: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  if (!claims.sub || !claims.email || claims.email_verified !== true) {
    throw new Error("Your Google account needs a verified email address.");
  }

  const user = await db.upsertGoogleUser(claims.sub, claims.email.toLowerCase(), claims.name ?? null);
  await startSession(c, db, user);
  return safeNext(saved.next);
};

export const startSession = async (c: Context<Env>, db: Db, user: User) => {
  const token = randomToken();
  await db.createSession(await sha256Hex(token), user.id, Date.now() + SESSION_DAYS * 86_400_000);
  setCookie(c, SESSION_COOKIE, token, cookieOpts(c, SESSION_DAYS * 86_400));
  rememberSignedIn(c);
};

export const currentUser = async (c: Context<Env>, db: Db) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  return db.getSessionUser(await sha256Hex(token));
};

export const endSession = async (c: Context<Env>, db: Db) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await db.deleteSession(await sha256Hex(token));
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  deleteCookie(c, HINT_COOKIE, { path: "/", domain: hintDomain(c), secure: !isLocal(c) });
};

/** Local-only shortcut for testing without Google credentials. Refuses to run anywhere but localhost. */
export const devLoginAllowed = (c: Context<Env>) => c.env.ALLOW_DEV_LOGIN === "true" && isLocal(c);
