# Smart Parking tags and customer accounts

One Cloudflare Worker and one database, on two addresses:

| Address | Used for |
| --- | --- |
| `tag.richlifetools.com` | The link inside every QR code and the page people see after scanning. **Never change it once stickers are out.** |
| `account.richlifetools.com` | Google sign-in, activation, and one dashboard for all products (stickers today) |

A page opened on the wrong address is redirected to the right one.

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
| `src/alerts.ts` | "Move your car" alerts: scan page API, owner's reply, settings, WhatsApp webhook |
| `src/renewal.ts` | Paid yearly renewal of WhatsApp alerts, and its emails |
| `src/alert-rules.ts` | Alert wording and limits (waiting time, monthly cap, tests a day) |
| `migrations/` | Database tables (plain SQLite SQL) |
| `scripts/create-batch.mjs` | Creates printed stock and its print files |

## One-time setup

`richlifetools.com` DNS is already on Cloudflare. Run the commands from the `tags-worker` folder.

### 1. Install and log in
```bash
npm install
npx wrangler login
```

### 2. Create the database
```bash
npx wrangler d1 create richlifetools-tags --env=""
```
In `wrangler.jsonc`, replace `00000000-0000-0000-0000-000000000000` with the `database_id` it prints. If it offers to edit the file for you, answer no. Then:
```bash
npm run db:migrate:remote
```

### 3. Google sign-in
In [Google Cloud Console](https://console.cloud.google.com/apis/credentials):
1. **OAuth consent screen:** External, app name "RichLifeTools", your support email. Scopes: `openid`, `email`, `profile`. Publish the app.
2. **Create credentials → OAuth client ID → Web application**
3. Authorized redirect URI: `https://account.richlifetools.com/auth/google/callback`

### 4. Secrets
Each command asks for the value. Use the same Razorpay keys as on Vercel.
```bash
npx wrangler secret put GOOGLE_CLIENT_ID --env=""
npx wrangler secret put GOOGLE_CLIENT_SECRET --env=""
npx wrangler secret put RAZORPAY_KEY_ID --env=""
npx wrangler secret put RAZORPAY_KEY_SECRET --env=""
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET --env=""
npx wrangler secret put TAG_LINK_SECRET --env=""
```
The last two are random text you make up: run `openssl rand -hex 32` once for each. Keep them in a password manager. Changing `TAG_LINK_SECRET` later breaks share links already sent.

### 5. Deploy
```bash
npm run deploy
```
Cloudflare creates both addresses with HTTPS. Check `https://tag.richlifetools.com/demo` (sample scan page) and `https://account.richlifetools.com` (sign-in).

### 6. Razorpay webhook
This saves paid orders even if the buyer closes the tab.
In the Razorpay Dashboard (Live mode) → **Account & Settings → Webhooks → Add new webhook**:
- URL: `https://account.richlifetools.com/api/razorpay/webhook`
- Secret: the same value as `RAZORPAY_WEBHOOK_SECRET`
- Events: `payment.captured` and `order.paid`

Payments for other products are ignored. Also check that payments are set to be **captured automatically**.

### 7. Switch the website over
In Vercel → Environment Variables (Production), add `VITE_TAGS_BASE_URL` = `https://tag.richlifetools.com`, then redeploy. Without it, the site works exactly as before.

### Testing on a Vercel preview
Add that preview's address to `EXTRA_SITE_ORIGINS` under `vars` in `wrangler.jsonc`, deploy, and set `VITE_TAGS_BASE_URL` for Preview only. Remove it afterwards.

## "Move your car" alerts

Someone scans, picks a reason and types the last 4 characters of the number plate. The owner gets a push notification and taps a reply, which shows on the scan page. Neither sees the other's number.

| Way | Cost | When it's used |
| --- | --- | --- |
| Push | Free | Always, on phones where the owner tapped Allow (up to 5) |
| Email | Free within Resend's plan | When there's no reply 15 seconds after a push (phones don't tell us if it was shown), when push and WhatsApp both failed, and for reminders |
| WhatsApp | Meta charges per message | If the owner turned it on and confirmed the number with a test. Included for 1 year, 10 a month, then an optional yearly renewal |

- **Each owner turns alerts on** in their dashboard. Until they do, their scan page is exactly as before.
- **Their number is hidden only after a test alert has reached them**, so nobody becomes unreachable. They can show it again.
- **Countries:** `/admin/countries` has a switch for alerts and another for WhatsApp. Both start on for India and off elsewhere. The page also shows how many alerts and WhatsApp messages were sent.
- **Limits** (in `src/alert-rules.ts`): one alert per sticker every 5 minutes for the same problem (a different problem, or the same one after someone marked it sorted, goes out straight away), 20 a day, one reminder, 10 wrong plates in 15 minutes, 8 tests a day per owner. Owners can mute for an hour or report misuse.
- **Emails:** alerts and reminders share the daily allowance. Reminders always leave 30 for alerts.
- **If WhatsApp is the only option ticked** and it's used up, ended or down, the alert goes by email, so nobody is unreachable.
- **WhatsApp renewal:** ₹49 a year in India, set per country on `/admin/countries` (0 = not sold). Offered from 30 days before the year ends. Each payment adds one year, paying early loses no days, and nothing is charged automatically. Two emails go out: 14 days before, and when it ends. Refund it in the Razorpay dashboard as usual: a full refund takes back that year and doesn't touch the sticker. Rules are in `src/renewal.ts`.
- Alerts are deleted after 90 days. Nothing about the person who scanned is stored.

### Turn on push and email
```bash
npm run db:migrate:remote   # 0010
npm run push-keys           # makes two keys: save them in a password manager
npx wrangler secret put VAPID_PUBLIC_KEY --env=""
npx wrangler secret put VAPID_PRIVATE_KEY --env=""
npm run deploy
```
Email uses the Resend key you already have. **Keep the push keys.** With new ones, every owner has to turn notifications on again. To switch the whole feature off, turn off alerts for each country; people who already have them keep them.

### Turn on WhatsApp (later)
Nothing about WhatsApp shows until all four secrets are set.
1. In [Meta for Developers](https://developers.facebook.com), create a Business app and add WhatsApp. Add a phone number that isn't active on WhatsApp, and a payment method.
2. In WhatsApp Manager, create a template:
   - Name `vehicle_alert`, category **Utility**, language **English** (`en`)
   - Body: `Hello {{1}}, someone scanned the parking sticker on your vehicle {{2}}. Message: {{3}}. Please tap a reply below. Your number isn't shared when you reply.`
   - Samples: `Rahul`, `DL01AB1234`, `Please move your car`
   - Three **Quick reply** buttons, in this order: `Coming in 5 min`, `Coming in 15 min`, `Can't come now`
3. In Business Settings, create a **system user** with the `whatsapp_business_messaging` and `whatsapp_business_management` permissions, and make a token that doesn't expire. (The token on the API Setup page stops working after a day.)
4. Save the secrets:
```bash
npx wrangler secret put WHATSAPP_TOKEN --env=""         # the system user's token
npx wrangler secret put WHATSAPP_PHONE_ID --env=""      # "Phone number ID", not the phone number
npx wrangler secret put WHATSAPP_APP_SECRET --env=""    # App settings → Basic
npx wrangler secret put WHATSAPP_VERIFY_TOKEN --env=""  # any text you make up
```
5. In the app's WhatsApp → Configuration, set the webhook to `https://account.richlifetools.com/api/whatsapp/webhook` with the same verify token, and subscribe to **messages**.
6. Turn on WhatsApp for your own sticker and send a test.

At most 200 WhatsApp messages go out a day, to stay under Meta's first limit of 250. Set `WHATSAPP_DAILY_LIMIT` to change it. To change the phone number later, add the new one in Meta and replace `WHATSAPP_PHONE_ID`. Owners don't need to do anything.

## If something goes wrong with an order
- **Buyer closed the tab:** the webhook saved the order. They sign in at `account.richlifetools.com` with their order email to download, set up or share their stickers.
- **Tag service down:** checkout stops before payment and asks the buyer to try again.
- **Printed order without a FormSubmit email:** the buyer may have closed the tab. The delivery address is in the order's notes in the Razorpay Dashboard, so check there for paid orders regularly.

## Printed stock (batches)

```bash
npm run batch -- --count 100 --name "Amazon Jan 2027" --channel amazon --theme lime --remote
```
The command line doesn't print numbers, so these can't be given to partners. Use `/admin/batches/new` for that.

This saves 100 not-activated stickers to the live database and writes, in `batches/<batch-id>/`:
- `stickers.csv`: sticker ID and QR link. Give this to your printer for variable-data QR printing.
- `print-shop.pdf`: finished stickers, one per page, each with its own QR. Exact size, 3 mm bleed, CMYK. Send this to the printer.
- `print-A4.pdf`: the same stickers on A4 at actual size, for a test on your own printer.

Leave out `--remote` to try it on your local test database first. Ship posted website orders from this stock.

## Everyday admin

**See recent orders:**
```bash
npx wrangler d1 execute richlifetools-tags --remote --env="" --command \
  "SELECT id, delivery, quantity, amount/100 AS rupees, datetime(created_at/1000,'unixepoch') AS ordered FROM orders ORDER BY created_at DESC LIMIT 20"
```

**Activation by batch or channel:**
```bash
npx wrangler d1 execute richlifetools-tags --remote --env="" --command \
  "SELECT b.name, b.channel, COUNT(t.id) AS stickers, SUM(t.status != 'unactivated') AS activated FROM batches b JOIN tags t ON t.batch_id = b.id GROUP BY b.id"
```

**Reset a sticker** (someone activated a sticker that isn't theirs). Confirm the real owner first, with an order or a photo of the sticker. This clears the details, makes it "not activated" again and cancels old share links:
```bash
npx wrangler d1 execute richlifetools-tags --remote --env="" --command \
  "UPDATE tags SET status='unactivated', owner_id=NULL, token_version=token_version+1, display_name='', phone='', email='', vehicle_no='', whatsapp_enabled=0, whatsapp_phone='', emergency_enabled=0, emergency_name='', emergency_phone='', activated_at=NULL WHERE id='STICKER_ID'"
```

**Buyer signed in with a different Google email** and can't see their digital stickers: add that email to the order.
```bash
npx wrangler d1 execute richlifetools-tags --remote --env="" --command \
  "INSERT INTO order_emails (order_id, email) VALUES ('order_XXXX', 'their@gmail.com')"
```

## Local testing
```bash
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev      # http://tag.localhost:8787 and http://account.localhost:8787 (use Chrome)
```
`ALLOW_DEV_LOGIN=true` adds a "Local test sign-in" box. It only works on localhost and is ignored in production.

## Not built yet
- Email-code sign-in for people without a Google account (planned)
- Order and reminder emails (needs Resend)
- One-tap quick messages and owner alerts (Telegram or email)
- Admin page (use the commands above for now)
- Bulk quote form and GST invoice details for orders above 50

## Admin dashboard

`https://account.richlifetools.com/admin` (code: `src/admin.ts`, `src/admin-db.ts`, `src/admin-views.ts`).

Setup, once:

1. `npx wrangler secret put OWNER_EMAIL --env=""` and enter the Google account that owns the dashboard.
2. `npm run db:migrate:remote` to add the admin tables. Until this runs, only `/admin` is affected: scans, activation and customer accounts keep working.

Who can do what: the **owner** does everything; an **admin** does everything except manage admins; a **manager** sees batches and finds stickers, plus whichever of "create stickers", "see money" and "turn stickers off" are switched on. Only the owner and admins can open Customers, because it shows full contact details. Access is checked in the database on every request.

**Stock and partners.** Bulk stickers get a small printed number (`tags.serial`) from `sticker_counter`, which only goes up, so a number is never reused. Create stickers as "Stock for partners", print them, then give a range to a partner. Giving makes a batch that holds the deal (`batches.partner_id`) and moves the stickers into it by changing `tags.batch_id`; `tags.print_batch` remembers the print run. Customer pages already read their terms from the sticker's batch, so they need no partner code. Rules: only stock can be given, activated stickers never leave the partner who sold them, prices are fixed after the first sale or payment, and stickers activated from stock that nobody recorded still work and are listed on the Partners page. Making and changing deals needs both "create stickers" and "see money".

**Partner accounts.** Each partner has one running account: their share of sales, minus commission, minus what they paid, plus what we paid them (`src/partner-account.ts`, used by both the admin page and the partner's own page so the figures always match). `partner_payments` holds money both ways; `batch_payments` is used only for "Paid now" deals and for batches without a partner. Partners sign in with Google at `/partner`. That page is read only, finds the partner from who is signed in (never from the address), and shows only totals, sticker numbers and dates: no customer details, sticker IDs or internal notes. Payment notes are visible to the partner.

When a sticker counts as sold: website = paid orders; Amazon = sold minus returned, typed in from Amazon's reports; shop = when a customer activates it; society and other = the whole batch at once; free and website stock = never. `my_price` is what we receive per sticker. Amounts are in paise.

### Free stickers with an end date

Free giveaway batches have a free period and a price, both typed in when the batch is created (`batches.free_months`, `batches.keep_price`). Activating a sticker copies them to the sticker (`tags.free_until`, `tags.keep_price`), so editing the batch only affects later activations. The rules are in `src/free-period.ts`: free period, then 7 extra days, then Call, WhatsApp and Email pause and only the emergency contact stays.

The owner pays at `/dashboard/<id>/pay`. Each sticker has one Razorpay order (`tag_payments`), so it can't be paid twice. The payment is recorded when the payment window closes, by the webhook, or on the next tap of Pay, whichever comes first.

Needs `npm run db:migrate:remote` (0003). Until it runs, `/admin` is unavailable and everything else works as before.

## Countries and offers

**Countries** (`/admin/countries`, owner and admins): which products are on sale in each country, the currency and the price. Tables `markets` and `market_products`; `*` covers every country without its own row. `GET /api/store` gives the website the price for the visitor's country, and the website's server reads it again when it creates the Razorpay order. To sell a new product, add it to `PRODUCTS` in `src/markets.ts`.

- `orders.amount` and `tag_payments.amount` are in the customer's currency. `amount_inr` is Razorpay's rupee value; all dashboard totals use it.
- Foreign currencies need International Payments switched on in Razorpay.
- Location comes from Cloudflare (country and time zone only) and is always optional. Free periods end at midnight in the customer's time zone.
- Emergency numbers are in `src/markets.ts`. Add a country only after checking its number; others show "your local emergency number".

**Offers:** customers are asked once, after activating a sticker or in their account. Each answer is a new row in `consents` with the exact wording. The newest row per channel is the current answer. Only send offers to people in Customers → "Said yes to offers", and use each person's own unsubscribe link.

Needs `npm run db:migrate:remote` (0004). Until it runs, `/admin` is unavailable, the website sells at the first prices, and nobody is asked about offers.

## Reminder emails

Sent every hour from `src/reminders.ts` to people whose free period is ending: a week before, on the last day, and the day before the contact buttons pause, from 10 in the morning in their time zone. Nothing is sent after they pay, and nobody gets the same one twice (`reminders` table).

Setup: verify `mail.richlifetools.com` in [Resend](https://resend.com), then `npx wrangler secret put RESEND_API_KEY --env=""`. Needs `npm run db:migrate:remote` (0005). Sends up to 12 emails an hour and 95 a day, to stay inside the free plans; set `REMINDER_DAILY_LIMIT` for a paid Resend plan.

## Refunds

Refund a payment in the Razorpay dashboard. `src/refunds.ts` checks Razorpay every hour (and with **Website orders → Check refunds now**) and applies each processed refund once: sales go down, and after a full refund the stickers pause until someone pays again. The emergency contact stays on, and unused stickers from that order can't be set up. After a part refund, stickers keep working. Only the last 45 days are checked.

For instant updates, also tick `refund.processed` in the Razorpay webhook. Needs `npm run db:migrate:remote` (0006).
