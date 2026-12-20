export type Bindings = {
  DB: D1Database;
  /** Main website, e.g. https://www.richlifetools.com (allowed to call the order API). */
  SITE_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  /** Resend API key for order emails. Optional: without it, emails are skipped (logged). */
  RESEND_API_KEY?: string;
  /** e.g. "RichLifeTools <stickers@richlifetools.com>" (domain must be verified in Resend). */
  EMAIL_FROM?: string;
  /** Where customer replies go, e.g. your support inbox. */
  EMAIL_REPLY_TO?: string;
  /** Local testing only (with ALLOW_DEV_LOGIN on localhost): base URL of a fake Razorpay API. */
  RAZORPAY_API_BASE?: string;
  /** "true" only in .dev.vars. Ignored unless the request is to localhost. */
  ALLOW_DEV_LOGIN?: string;
};

export type Env = { Bindings: Bindings };
