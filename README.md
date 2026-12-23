# VelvetWish ✦

Atmospheric wishlist service for birthdays and other occasions. The celebrant creates a list, publishes one link, and guests reserve gifts without creating accounts. A gift can be reserved only once at database level.

## Stack

- React + TypeScript + Vite
- Cloudflare Worker + Static Assets
- Cloudflare D1 (SQLite) for app data and small compressed gift images (free-mode, no R2 required)
- Optional Resend email confirmations
- Optional Telegram bot deep-link confirmations

> **Free Cloudflare mode:** this build intentionally does not require an R2 subscription. Uploaded photos are resized/compressed in the browser and stored with the gift record in D1. This is ideal for a portfolio/pet-project and small personal wishlists; if the service grows, move image blobs to R2 or another object store.

## Product flow

### Creator
1. Register / sign in.
2. Create a wishlist for an event.
3. Add gifts with title, description, uploaded image, store URL, price and priority. Images are compressed in the browser.
4. Choose visual theme and reservation behavior.
5. Enable **surprise mode** to hide which exact gifts were reserved.
6. Publish and share `/w/:slug`.

### Guest
1. Opens the public link — no account required.
2. Chooses an available gift.
3. Enters a name, optionally an email.
4. Confirms reservation.
5. Gets a secret management link; optional email and Telegram confirmation.
6. Can later cancel, returning the gift to the public wishlist.

## Why double booking cannot happen

`reservations.gift_id` has a `UNIQUE` constraint. Reservation uses `INSERT OR IGNORE ... SELECT ...`, so even two near-simultaneous requests cannot create two active reservations for the same gift. The database is the source of truth, not the UI button.

## Local setup

```bash
npm install
cp .dev.vars.example .dev.vars
```

Create the D1 database (R2 is not required):

```bash
npx wrangler d1 create velvetwish-db
```

Copy the returned `database_id` into `wrangler.jsonc`.

Apply migrations locally:

```bash
npm run db:migrate:local
```

Run frontend-only Vite UI:

```bash
npm run dev
```

For the complete Worker + D1 application, Cloudflare's local Worker runtime is preferred after configuration:

```bash
npm run build
npx wrangler dev
```

## Deploy to Cloudflare

1. Create the D1 database if you have not already:

```bash
npx wrangler d1 create velvetwish-db
```

2. Put its `database_id` into `wrangler.jsonc`.
3. Set production `APP_URL` in `wrangler.jsonc`, for example `https://velvetwish.your-domain.com`.
4. Apply the remote migration:

```bash
npm run db:migrate:remote
```

5. Deploy:

```bash
npm run deploy
```

## Optional: Resend email confirmations

Add Cloudflare secrets:

```bash
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put RESEND_FROM
```

`RESEND_FROM` example:

```text
VelvetWish <wish@your-domain.com>
```

The sender domain must be verified in Resend for production delivery.

## Optional: Telegram confirmation bot

Create a bot in BotFather, then configure:

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

Set the public bot username in `wrangler.jsonc`:

```jsonc
"TELEGRAM_BOT_USERNAME": "your_velvetwish_bot"
```

After deployment, point Telegram webhook to:

```text
https://YOUR_DOMAIN/api/telegram/webhook
```

Recommended Bot API call parameters:

```text
url=https://YOUR_DOMAIN/api/telegram/webhook
secret_token=THE_SAME_TELEGRAM_WEBHOOK_SECRET
```

When a guest reserves a gift, the success screen gets a Telegram button containing a unique deep link. After `/start`, the bot sends the selected gift, store link and reservation-management link.

## Routes

- `/` — landing page
- `/auth` — account registration/login
- `/app` — creator dashboard
- `/app/w/:id` — wishlist editor
- `/w/:slug` — public guest wishlist
- `/r/:token` — reservation management

## Security notes

- Passwords are PBKDF2-SHA256 hashed with unique salts and 210k iterations.
- Sessions use random tokens; only token hashes are stored in D1.
- Session cookie is `HttpOnly`, `Secure`, `SameSite=Lax`.
- Public gifts never expose reserver identity.
- Store URLs are accepted only for `http`/`https` schemes. Gift images accept safe raster data URLs (JPEG/PNG/WEBP) produced by the client-side compressor or normal `http`/`https` URLs.
- Telegram webhook supports Telegram's secret-token header.

## Good next upgrades

- Drag-and-drop gift ordering.
- Invite-only / PIN-protected wishlists.
- Separate organizer role that can see reservations while the celebrant stays in surprise mode.
- Multiple languages (RU / DE / EN).
- PWA and “Add to Home Screen”.
- Custom domains / branded event pages.
- Shared gifts where several guests chip in.
- Price-change checks and store availability.

---

Built as a portfolio-ready pet project: product logic, transactional reservation constraints, serverless backend, auth, responsive UI and optional notification integrations are all included.
