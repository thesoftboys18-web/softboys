# SOFTBOYS.NG storefront

Express + PostgreSQL + Paystack.

```
public/      the website (index.html, styles.css, script.js, video, images)
db/          schema.js, seed.js (starter catalogue), index.js (connection)
server.js    API + static file server
data/        embedded database files (local dev only, git-ignored)
```

## Run locally

```
npm install
npm start
```

Open http://localhost:3000. Health check: http://localhost:3000/api/health

With no `DATABASE_URL`, the server uses **PGlite**, a real Postgres engine that
runs inside Node and saves to `data/pgdata`. No install needed.

## Use a real PostgreSQL server

Set `DATABASE_URL` in `.env` (Neon, Supabase, Render, Railway, or a local
Postgres install), then restart. Tables are created and the starter products
seeded automatically on first start.

## Database tables

| table | holds |
|---|---|
| `products` | catalogue: name, price (₦), image, sizes, stock, label, `is_active` |
| `orders` | one row per checkout: customer, address, totals, status (`pending` → `paid`) |
| `order_items` | the pieces in each order with size, price and qty at time of purchase |
| `newsletter_subscribers` | email signups |

Editing products: change rows in `products` directly (price, stock, image,
`is_active = false` to hide). The seed only inserts slugs that are new, so it
never overwrites your edits.

## How payment works

1. `POST /api/checkout` prices the bag **from the database** (the browser's
   prices are never trusted), checks stock, saves a `pending` order and opens
   a Paystack transaction with the order reference.
2. Paystack redirects back to `/?reference=…`; the page calls
   `GET /api/paystack/verify/:reference`, which checks the amount and currency
   with Paystack, marks the order `paid` and lowers stock.
3. Optional but recommended: in the Paystack dashboard set the webhook URL to
   `https://YOUR-DOMAIN/api/paystack/webhook`, so orders are confirmed even if
   the customer closes the tab before the redirect.

## Delivery tracking

When a payment is confirmed the order gets a tracking number such as
`SB 8286 5318 61 NG`, an estimated delivery date (2 days in Lagos, 5 elsewhere)
and its first timeline events. Customers see it on the confirmation screen and
can follow it any time from the **Track order** tab on the left edge of the site,
or with a link like `/?track=SB8286531861NG`.

Stages: Order confirmed → Packed & sealed → With our courier → Out for delivery → Delivered.

You move orders along at **/admin.html** (sign in with `ADMIN_TOKEN` from `.env`).
Each click adds a timeline event (with an optional note and location) and every
open tracking panel updates instantly over a live connection, with no refresh.

| endpoint | use |
|---|---|
| `GET /api/track/:trackingNumber` | public tracking view (no email or full address) |
| `GET /api/track/:trackingNumber/stream` | live updates (Server-Sent Events) |
| `POST /api/admin/orders/:reference/advance` | admin: move to next stage, body `{ note?, location?, status? }` |

## Admin

`ADMIN_TOKEN` in `.env` protects `/admin.html` and these endpoints:

```
curl -H "x-admin-token: YOUR_TOKEN" http://localhost:3000/api/admin/orders
```

## Motion

`public/motion.js` handles the intro loader, word-by-word headline reveals,
custom cursor, magnetic buttons, 3D product tilt, parallax, scroll-speed
marquees, the expanding statement image, counters and fly-to-bag. It all turns
off automatically for visitors whose device asks for reduced motion.

## Deploy (Vercel)

Live at **https://softboys-rosy.vercel.app**. Every push to `main` on GitHub
redeploys automatically.

In Vercel → Project → Settings → Environment Variables, set:

| name | value |
|---|---|
| `DATABASE_URL` | a Postgres URL (Vercel → Storage → Neon adds it for you). Without it the site uses a temporary database that loses orders. |
| `PAYSTACK_SECRET_KEY` | your Paystack secret key (checkout is off without it) |
| `ADMIN_TOKEN` | a long random string for `/admin.html` |
| `SITE_URL` | `https://softboys-rosy.vercel.app` (or your own domain) |

After changing variables, redeploy (Deployments → ⋯ → Redeploy).
On Vercel the tracking panel checks for updates every 10 seconds instead of
holding a live connection. Set Paystack's webhook URL to
`https://softboys-rosy.vercel.app/api/paystack/webhook`.
