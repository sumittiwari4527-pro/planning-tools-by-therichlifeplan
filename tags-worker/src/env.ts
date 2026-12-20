export type Bindings = {
  DB: D1Database;
  /** Main website, e.g. https://www.richlifetools.com (allowed to call the order API). */
  SITE_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  /** Long random secret used to sign "activate this sticker" share links. */
  TAG_LINK_SECRET: string;
  /** "true" only in .dev.vars. Ignored unless the request is to localhost. */
  ALLOW_DEV_LOGIN?: string;
  /** Local testing only (with ALLOW_DEV_LOGIN on localhost): base URL of a fake Razorpay API. */
  RAZORPAY_API_BASE?: string;
};

export type Env = { Bindings: Bindings };
