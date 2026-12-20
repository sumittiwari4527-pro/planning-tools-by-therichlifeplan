export type Bindings = {
  DB: D1Database;
  /** Main website, e.g. https://www.richlifetools.com (allowed to call the order API). */
  SITE_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  /** "true" only in .dev.vars. Ignored unless the request is to localhost. */
  ALLOW_DEV_LOGIN?: string;
};

export type Env = { Bindings: Bindings };
