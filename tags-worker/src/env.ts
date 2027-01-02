export type Bindings = {
  DB: D1Database;
  /** Main website, e.g. https://www.richlifetools.com (allowed to call the order API). */
  SITE_ORIGIN: string;
  /** Public address inside every QR code, e.g. https://tag.richlifetools.com. Never change it once stickers are printed. */
  TAG_ORIGIN: string;
  /** Sign-in and dashboard for all products, e.g. https://account.richlifetools.com. */
  ACCOUNT_ORIGIN: string;
  /** Optional comma-separated extra sites allowed to call the order API (for example one Vercel preview URL). */
  EXTRA_SITE_ORIGINS?: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  /** Secret typed into the Razorpay webhook settings. */
  RAZORPAY_WEBHOOK_SECRET: string;
  /** Long random secret used to sign "activate this sticker" share links. */
  TAG_LINK_SECRET: string;
  /** Google account(s) that own the admin dashboard, comma separated. */
  OWNER_EMAIL?: string;
  /** Sending key from resend.com. Without it no reminders are sent. */
  RESEND_API_KEY?: string;
  /** Sender, on a domain verified in Resend. */
  REMINDER_FROM?: string;
  REMINDER_REPLY_TO?: string;
  /** Emails per day, if not Resend's free plan. */
  REMINDER_DAILY_LIMIT?: string;
  /** Tests only: a pretend Resend. */
  RESEND_API_BASE?: string;
  /** Push notifications. Make both once with `npm run push-keys`. Changing them later turns push off for everyone. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** WhatsApp alerts, all from Meta. Nothing about WhatsApp is shown until all four are set. */
  WHATSAPP_TOKEN?: string;
  WHATSAPP_PHONE_ID?: string;
  WHATSAPP_APP_SECRET?: string;
  /** Any text you make up, typed into Meta's webhook settings too. */
  WHATSAPP_VERIFY_TOKEN?: string;
  /** Most WhatsApp messages in a day across all customers. Protects your money and stays under Meta's first limit of 250. */
  WHATSAPP_DAILY_LIMIT?: string;
  /** Seconds to wait for a reply before also sending an email. 15 if not set. At most 20: Cloudflare stops waiting after 30. */
  ALERT_EMAIL_SECONDS?: string;
  /** Tests only: pretend WhatsApp and push services. */
  WHATSAPP_API_BASE?: string;
  PUSH_TEST_ORIGIN?: string;
  /** "true" only in .dev.vars. Ignored unless the request is to localhost. */
  ALLOW_DEV_LOGIN?: string;
  /** Local testing only (with ALLOW_DEV_LOGIN on localhost): base URL of a fake Razorpay API. */
  RAZORPAY_API_BASE?: string;
};

export type Env = { Bindings: Bindings };
