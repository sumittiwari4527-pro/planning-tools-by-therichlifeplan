# Smart Parking tags (tag.richlifetools.com)

ID-based QR stickers: **buy first, activate later**. Runs on Cloudflare Workers + D1.

- **QR content:** `https://tag.richlifetools.com/k7x9m2qa`, an 8-character random ID. No personal data is in the QR.
- **Every sticker starts "not activated".** Scanning it shows "This sticker isn't set up yet" with an **Activate** button.
- **Activation:** sign in with Google, add the vehicle number and phone, and choose which buttons to show (Call, WhatsApp, Email, Emergency contact).
- **Set up on the order page:** buyers can set up their sticker right after paying, **without signing in** (the payment proves it's theirs). It joins their account the first time they sign in with the order email.
- **Dashboard** (`/dashboard`): edit details, see scans, download the sticker again, turn it off, or **give it to someone else** with a one-time transfer link. Unactivated stickers from small orders appear under **Ready to activate**. Bulk orders show "x of y set up" and a links-only switch.
- **Old stickers** (`richlifetools.com/parking?data=…`) keep working on the main site.

## Who can activate a sticker

| Sticker came from | Who can activate it |
| --- | --- |
| **Website order of 1–5 stickers** | The buyer: on the order page (no sign-in), or signed in with an email from the order. Or **anyone the buyer sends the sticker's share link to**. A stranger who scans it can't. |
| **Website order of 6+ stickers (bulk)** | **Anyone who scans it and signs in**: the buyer hands the stickers out and each person sets up their own. The buyer can switch the order to **links only** in the dashboard. |
| **Sticker handed over with a transfer link** | Only the new owner. The old owner's details are cleared and they lose access. |
| **Printed stock** (posted website orders, Amazon, shops, societies) | **Whoever scans it first and signs in**, the same way Sampark and most pet-tag brands work. Tell buyers to activate before sticking. |

Share and transfer links don't need storing. Each one is signed with `TAG_LINK_SECRET` and the sticker's `token_version`, and stops working once used. Owners can also cancel a link from the dashboard, which bumps the version.

## How an order flows

1. On richlifetools.com the customer picks a design, a quantity (1–50), Download or Printed, and enters email and phone (plus an address for printed). No sticker details.
2. `api/razorpay/tag-create-order.ts` (Vercel) works out the price on the server and creates the Razorpay order.
3. After payment, the order page sends the Razorpay proof to `POST /api/orders/register`. The worker re-checks it with Razorpay and saves the order. For digital orders it also creates one sticker per quantity.
4. The order page adapts to the quantity:
   - **1 sticker:** a short setup form right on the page.
   - **2–5:** one row per sticker with **Set up** and **Share**.
   - **6+ (bulk):** **Print all / Save as PDF** plus "each person scans and sets up their own".
   - **Printed orders:** "on the way".
5. Your support inbox gets the order details through FormSubmit, including the address for printed orders.

## Code layout

| File | What it does |
| --- | --- |
| `src/index.ts` | Routes: scan page, demo page, order API, sign-in, activation, dashboard |
| `src/db.ts` | **The only file that talks to D1.** To move databases later, rewrite only this file. |
| `src/auth.ts` | Google sign-in (Arctic library) and sessions in D1 |
| `src/razorpay.ts` | Payment verification and prices (must match `api/razorpay/tag-create-order.ts`) |
| `src/views.ts` | HTML pages |
| `migrations/` | Database tables (plain SQLite SQL) |
| `scripts/create-batch.mjs` | Creates printed stock and its print files |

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

### 4. Secrets
Use the same Razorpay keys as on Vercel. For `TAG_LINK_SECRET`, paste any long random string (for example from `openssl rand -base64 32`) and keep it safe; changing it breaks share links already sent.
```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put RAZORPAY_KEY_ID
npx wrangler secret put RAZORPAY_KEY_SECRET
npx wrangler secret put TAG_LINK_SECRET
```

### 5. Domain
A Worker can use `tag.richlifetools.com` only if **richlifetools.com's DNS is on Cloudflare** (the free plan is fine).
If your DNS is currently at Vercel or your registrar:
1. Add the site in the Cloudflare dashboard. It copies your existing DNS records.
2. Set the records that point to Vercel to **DNS only** (grey cloud) so Vercel keeps serving the main site.
3. Change the nameservers at your registrar to the two Cloudflare gives you.

Then uncomment the `routes` line in `wrangler.jsonc`.

> Don't sell stickers with a `*.workers.dev` link. Printed QRs must use your own domain so you can move hosts later.

### 6. Deploy
```bash
npm run deploy
```

### 7. Switch the website over
In Vercel → Project → Settings → Environment Variables, add:
```
VITE_TAGS_BASE_URL=https://tag.richlifetools.com
```
Redeploy. The product page, checkout and order page switch to the new flow. Without this variable the site works exactly as before.

## Printed stock (batches)

```bash
npm run batch -- --count 100 --name "Amazon Jan 2027" --channel amazon --theme physical --remote
```
This saves 100 not-activated stickers to the live database and writes, in `batches/<batch-id>/`:
- `stickers.csv`: sticker ID and QR link. Give this to your printer for variable-data QR printing.
- `qr/<id>.svg`: one QR per sticker.
- `print-sheet.html`: an A4 sheet of QRs for a quick test print.

Leave out `--remote` to try it on your local test database first. Ship posted website orders from this stock.

## Everyday admin

**See recent orders:**
```bash
npx wrangler d1 execute richlifetools-tags --remote --command \
  "SELECT id, delivery, quantity, amount/100 AS rupees, datetime(created_at/1000,'unixepoch') AS ordered FROM orders ORDER BY created_at DESC LIMIT 20"
```

**Activation by batch or channel:**
```bash
npx wrangler d1 execute richlifetools-tags --remote --command \
  "SELECT b.name, b.channel, COUNT(t.id) AS stickers, SUM(t.status != 'unactivated') AS activated FROM batches b JOIN tags t ON t.batch_id = b.id GROUP BY b.id"
```

**Reset a sticker** (someone activated a sticker that isn't theirs). Confirm the real owner first, with an order or a photo of the sticker. This clears the details, makes it "not activated" again and cancels old share links:
```bash
npx wrangler d1 execute richlifetools-tags --remote --command \
  "UPDATE tags SET status='unactivated', owner_id=NULL, token_version=token_version+1, display_name='', phone='', email='', vehicle_no='', whatsapp_enabled=0, whatsapp_phone='', emergency_enabled=0, emergency_name='', emergency_phone='', activated_at=NULL WHERE id='STICKER_ID'"
```

**Buyer signed in with a different Google email** and can't see their digital stickers: add that email to the order.
```bash
npx wrangler d1 execute richlifetools-tags --remote --command \
  "INSERT INTO order_emails (order_id, email) VALUES ('order_XXXX', 'their@gmail.com')"
```

## Local testing
```bash
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev                      # http://localhost:8787
```
`ALLOW_DEV_LOGIN=true` adds a "Local test sign-in" box where you can type any email. It only works on localhost and is ignored in production.

## Not built yet
- Email-code sign-in for people without a Google account (planned)
- Order and reminder emails (needs Resend)
- One-tap quick messages and owner alerts (Telegram or email)
- Admin page (use the commands above for now)
- Bulk quote form and GST invoice details for orders above 50
