# Smart Parking tags (tag.richlifetools.com)

ID-based QR stickers with a Google sign-in dashboard. Runs on Cloudflare Workers + D1.

- **QR content:** `https://tag.richlifetools.com/k7x9m2qa` (8-character random ID, no personal data in the QR)
- **Scan page:** vehicle number, owner name, and the buttons the owner has switched on: Call, WhatsApp (pre-filled message), Email, Emergency contact
- **Dashboard:** `/dashboard` (Google sign-in). Owners can edit details, switch WhatsApp and the emergency contact on or off, see scans, download the sticker, or turn the sticker off
- **Old stickers** (`richlifetools.com/parking?data=…`) keep working on the main site. Nothing changes for them.

## How a purchase flows

1. Customer pays on richlifetools.com (Razorpay, unchanged).
2. The order success page sends the Razorpay proof to `POST /api/orders/register`.
3. The worker re-verifies the payment with Razorpay, creates the tag from the order details, and returns the short link plus a one-time **claim link**.
4. The sticker is built with the short link. Customers check out as guests; no sign-in is needed to buy.
5. The sticker reaches the buyer's account in any of three ways:
   - **Automatically:** they sign in with Google using any email from the order (email on sticker, shipping email, or the email typed at Razorpay checkout).
   - **Order email:** a "Manage your sticker" link is emailed once per order. It works even if their Google account uses a different email.
   - **Order page:** the same button on the success page.

If `VITE_TAGS_BASE_URL` isn't set on Vercel, or the worker can't be reached, the site falls back to the old encrypted sticker, so a paying customer always gets a working sticker.

## Code layout

| File | What it does |
| --- | --- |
| `src/index.ts` | Routes (Hono): scan page, order API, sign-in, dashboard |
| `src/db.ts` | **The only file that talks to D1.** To move databases later, rewrite only this file. |
| `src/auth.ts` | Google sign-in (Arctic library) and sessions in D1 |
| `src/razorpay.ts` | Payment verification |
| `src/views.ts` | HTML pages |
| `migrations/` | Database tables (plain SQLite SQL) |

## One-time setup

### 1. Install and log in
```bash
cd tags-worker
npm install
npx wrangler login
```

### 2. Create the database
```bash
npx wrangler d1 create richlifetools-tags
```
Copy the `database_id` it prints into `wrangler.jsonc`, then:
```bash
npm run db:migrate:remote
```

### 3. Google sign-in
In [Google Cloud Console](https://console.cloud.google.com/apis/credentials):
1. **OAuth consent screen:** External, app name "RichLifeTools", your support email. Scopes: `openid`, `email`, `profile`. Publish the app; these basic scopes don't need Google review.
2. **Credentials → Create credentials → OAuth client ID → Web application**
3. Authorized redirect URIs:
   - `https://tag.richlifetools.com/auth/google/callback`
   - `http://localhost:8787/auth/google/callback` (for local testing)

### 4. Order emails (Resend, free plan)
1. Sign up at [resend.com](https://resend.com) and add the domain `richlifetools.com`. Add the DNS records it shows (in Cloudflare after step 6).
2. Create an API key. You'll save it as `RESEND_API_KEY` in the next step.
3. The sender and reply-to addresses are set in `wrangler.jsonc` (`EMAIL_FROM`, `EMAIL_REPLY_TO`).

Without `RESEND_API_KEY`, everything still works; the emails are just skipped and logged.

### 5. Secrets
Use the same Razorpay keys as on Vercel.
```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put RAZORPAY_KEY_ID
npx wrangler secret put RAZORPAY_KEY_SECRET
npx wrangler secret put RESEND_API_KEY
```

### 6. Domain
A Worker can use `tag.richlifetools.com` only if **richlifetools.com's DNS is on Cloudflare** (the free plan is fine).
If your DNS is currently at Vercel or your registrar:
1. Add the site in the Cloudflare dashboard. It copies your existing DNS records.
2. Set the records that point to Vercel to **DNS only** (grey cloud) so Vercel keeps serving the main site.
3. Change the nameservers at your registrar to the two Cloudflare gives you.

Then uncomment the `routes` line in `wrangler.jsonc`.

> Don't sell stickers with a `*.workers.dev` link. Printed QRs must use your own domain so you can move hosts later.

### 7. Deploy
```bash
npm run deploy
```

### 8. Switch the website over
In Vercel → Project → Settings → Environment Variables, add:
```
VITE_TAGS_BASE_URL=https://tag.richlifetools.com
```
Redeploy. New orders now get ID stickers.

## Local testing
```bash
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev                      # http://localhost:8787
```
`ALLOW_DEV_LOGIN=true` in `.dev.vars` adds a "Local test sign-in" button. It only works on localhost and is ignored in production.

## Everyday admin

**Printed (physical) orders.** Find the sticker IDs to print:
```bash
npx wrangler d1 execute richlifetools-tags --remote --command \
  "SELECT id, vehicle_no, display_name, order_id, datetime(created_at/1000,'unixepoch') AS ordered FROM tags WHERE delivery='physical' ORDER BY created_at DESC LIMIT 20"
```
Get the print file at `https://www.richlifetools.com/parking/sticker?tag=<id>&theme=physical`.

**Customer can't find their sticker in the dashboard.** Ask them to sign in with the email they used at checkout. If they want a different Google account, look up the order and resend the email link, or add their email:
```bash
npx wrangler d1 execute richlifetools-tags --remote --command \
  "INSERT INTO tag_emails (tag_id, email) SELECT id, 'their@gmail.com' FROM tags WHERE order_id = 'order_XXXX'"
```
They then sign in with that Google account and the sticker appears.

## Not in Phase 1 (planned next)
- Quick one-tap messages and owner alerts (Telegram or email) with live "coming in 5 min" replies
- Pre-printed "activate on scan" batches for marketplaces and housing societies
- Rate limiting on the events endpoint
- Admin page (use the D1 console for now)
