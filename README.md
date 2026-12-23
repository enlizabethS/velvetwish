# VelvetWish ✦

> **A serverless wishlist platform where every gift can be reserved only once — while the surprise stays a surprise.**

**VelvetWish** is a full-stack wishlist service for birthdays and other special occasions.

A creator builds a beautiful wishlist, publishes one link and sends it to friends. Guests do not need accounts: they choose a gift, reserve it and confirm the reservation through Telegram. Once confirmed, the gift becomes unavailable to everyone else.

🌐 **Live:** `https://velvetwish.lizastepura43.workers.dev`

---

## ✨ Product overview

VelvetWish solves a very simple problem:

> *How do you tell friends what you actually want without receiving three identical gifts?*

The platform separates the experience into two flows.

### 🎀 Wishlist creator

The creator can:

- register and sign in;
- create multiple wishlists for different occasions;
- add, edit and delete gifts;
- upload gift images;
- add descriptions, prices and store links;
- assign gift priorities;
- choose a visual theme;
- publish or unpublish a wishlist;
- share a public link with guests;
- enable **surprise mode**;
- see reservation and Telegram-delivery statistics;
- delete an entire wishlist together with its gifts and reservations.

### 🎁 Guest

Guests can:

- open a wishlist without registration;
- browse available gifts;
- select one gift;
- provide their name and Telegram username;
- confirm the reservation through the VelvetWish Telegram bot;
- receive gift details directly in Telegram;
- open the store link;
- manage or cancel their reservation later.

---

## 🖥 UI

VelvetWish includes several separate interfaces:

- product landing page;
- registration and login;
- creator dashboard;
- wishlist editor;
- public guest wishlist;
- reservation management;
- responsive mobile layouts.

The visual direction is intentionally closer to an editorial / lifestyle product than a traditional CRUD dashboard.

---

## 🔄 Reservation flow

```text
Creator creates wishlist
        ↓
Adds gifts
        ↓
Publishes one public link
        ↓
Guest chooses a gift
        ↓
Pending reservation is created
        ↓
Guest opens VelvetWish Telegram bot
        ↓
Telegram identity is verified
        ↓
Reservation is confirmed
        ↓
Gift becomes unavailable to everyone else
```

If confirmation is not completed, the pending reservation can be released instead of blocking the gift forever.

---

## 🔒 Double-booking protection

Gift availability is **not controlled only by React state**.

The database is the source of truth.

The `reservations` table has a unique constraint:

```sql
UNIQUE(gift_id)
```

Reservation creation is performed atomically.

That means even if two guests click **“I’ll gift this”** almost simultaneously, D1 can accept only one active reservation for that gift.

```text
Guest A ─┐
         ├──► D1 ───► one reservation ✅
Guest B ─┘             second reservation rejected
```

This protects the application from race conditions that a disabled frontend button alone could not prevent.

---

## 🤖 Telegram integration

Telegram is part of the reservation confirmation flow.

The guest provides a Telegram username on the website and continues through a unique bot deep link.

The backend verifies the Telegram account that actually opened the bot before confirming the reservation.

The bot can send:

- celebrant name;
- selected gift;
- gift description;
- approximate price;
- store link;
- reservation-management link;
- link back to the wishlist.

Example:

```text
✨ VelvetWish

Reservation confirmed

Hi, Liza!
You reserved a gift for Ksenia:

🎁 Dreame Robot Vacuum
💬 The gift description
💰 Approx. 40,000 ₽

Other guests can no longer reserve this gift.
```

Telegram messages use inline actions for store and reservation links instead of exposing long raw URLs.

The backend also includes webhook diagnostics so the application can detect whether the Telegram integration is actually ready.

---

## 🧱 Tech stack

### Frontend

- **React**
- **TypeScript**
- **Vite**
- **React Router**
- **Lucide React**
- custom responsive CSS

### Backend

- **Cloudflare Workers**
- REST API
- Cloudflare Static Assets

### Database

- **Cloudflare D1**
- SQLite
- versioned SQL migrations

### Integrations

- **Telegram Bot API**
- **Resend** for optional email notifications

### Tooling

- Wrangler
- TypeScript
- Git / GitHub

---

## 🏗 Architecture

```text
┌────────────────────────────┐
│        React + Vite        │
│       TypeScript SPA       │
└─────────────┬──────────────┘
              │
              │ /api/*
              ▼
┌────────────────────────────┐
│     Cloudflare Worker      │
│                            │
│  auth                      │
│  wishlists                 │
│  gifts                     │
│  reservations              │
│  Telegram webhook          │
│  health diagnostics        │
└─────────┬───────────┬──────┘
          │           │
          ▼           ▼
┌──────────────┐   ┌─────────────────┐
│ Cloudflare D1│   │ Telegram Bot API│
│    SQLite    │   └─────────────────┘
└──────────────┘
```

---

## 🗃 Data model

Main relationships:

```text
users
 ├── sessions
 └── wishlists
      └── gifts
           └── reservations
```

Important database rules include:

- unique user email;
- unique public wishlist slug;
- one active reservation per gift;
- cascading deletion of wishlist data;
- secret reservation-management tokens.

Deleting a wishlist also removes its associated gifts and reservations.

---

## 🖼 Image storage

The current portfolio build intentionally does **not require Cloudflare R2**.

Uploaded images are:

1. selected in the browser;
2. resized client-side;
3. compressed;
4. converted to a safe raster representation;
5. stored with the gift record.

This keeps the project deployable on the free Cloudflare setup without requiring an R2 subscription.

For a larger production deployment, image storage should be moved to an object-storage service such as Cloudflare R2 or S3.

---

## 🛣 Routes

| Route | Description |
|---|---|
| `/` | Product landing |
| `/auth` | Login |
| `/auth?mode=register` | Registration |
| `/app` | Creator dashboard |
| `/app/w/:id` | Wishlist editor |
| `/w/:slug` | Public wishlist |
| `/r/:token` | Reservation management |
| `/api/health` | Backend / database / Telegram diagnostics |

Authentication routes are synchronized with the URL, so login and registration remain directly linkable.

---

## 🔐 Authentication & security

VelvetWish includes its own session-based authentication.

### Passwords

Passwords are hashed using:

```text
PBKDF2
SHA-256
unique random salt
100,000 iterations
```

### Sessions

- cryptographically random session tokens;
- only token hashes are persisted in D1;
- `HttpOnly` cookies;
- `Secure` cookies in production;
- `SameSite=Lax`.

### API protection

- creator endpoints require an authenticated session;
- wishlist ownership is verified server-side;
- public APIs do not expose guest identity;
- reservation tokens are random and private;
- store links accept only `http` and `https`;
- gift uploads accept safe raster image formats;
- Telegram secrets are stored using Cloudflare Secrets;
- Telegram webhook secret validation is supported.

---

## 🚀 Local development

### Install dependencies

```bash
npm install
```

### Create environment file

Windows PowerShell:

```powershell
Copy-Item .dev.vars.example .dev.vars
```

macOS / Linux:

```bash
cp .dev.vars.example .dev.vars
```

### Create D1 database

```bash
npx wrangler d1 create velvetwish-db
```

Copy the returned `database_id` to `wrangler.jsonc`.

### Apply migrations locally

```bash
npm run db:migrate:local
```

### Run frontend

```bash
npm run dev
```

For the complete Worker + D1 environment:

```bash
npm run build
npx wrangler dev
```

---

## ☁️ Cloudflare deployment

### Login

```bash
npx wrangler login
```

If normal OAuth browser login is unavailable:

```bash
npx wrangler login --device --browser=false
```

### Create database

```bash
npx wrangler d1 create velvetwish-db
```

Configure the returned ID:

```jsonc
{
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "velvetwish-db",
      "database_id": "YOUR_DATABASE_ID",
      "migrations_dir": "migrations"
    }
  ]
}
```

Set production variables:

```jsonc
{
  "vars": {
    "APP_URL": "https://your-domain.example",
    "TELEGRAM_BOT_USERNAME": "YourVelvetWishBot"
  }
}
```

Apply production migrations:

```bash
npm run db:migrate:remote
```

Build:

```bash
npm run build
```

Deploy:

```bash
npx wrangler deploy
```

---

## 🤖 Telegram bot setup

Create a bot using **@BotFather**.

Store its token securely:

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
```

Optional webhook protection:

```bash
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

Set the public bot username in `wrangler.jsonc`:

```json
"TELEGRAM_BOT_USERNAME": "VelvetWishAPP_Bot"
```

Webhook endpoint:

```text
https://YOUR_DOMAIN/api/telegram/webhook
```

The application exposes integration diagnostics through:

```text
https://YOUR_DOMAIN/api/health
```

A healthy configuration reports:

```json
{
  "telegramConfigured": true,
  "telegramReady": true
}
```

---

## ✉️ Optional email notifications

VelvetWish can additionally use Resend.

Configure secrets:

```bash
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put RESEND_FROM
```

Example sender:

```text
VelvetWish <wish@your-domain.com>
```

The sender domain must be verified in Resend before production delivery.

---

## 🧪 Useful commands

```bash
npm run dev
npm run build
npm run typecheck

npm run db:migrate:local
npm run db:migrate:remote

npx wrangler dev
npx wrangler deploy
```

---

## 💡 Product decisions

### Guests do not need accounts

Opening a birthday wishlist should not require registration.

The guest flow deliberately keeps friction low.

### Surprise mode protects the experience

The creator may know that reservations exist without knowing exactly which gifts have already been selected.

### Telegram verifies the guest

Entering someone else's `@username` on the website is not sufficient.

The reservation is confirmed only after the actual Telegram account interacts with the bot.

### The database protects gift availability

Frontend state is never trusted as the only protection against duplicate reservations.

### Reservations are reversible

A guest can later release a gift, making it available to others again.

---

## 🔭 Roadmap

Possible future improvements:

- drag-and-drop gift ordering;
- custom wishlist covers;
- wishlist access by PIN;
- separate organizer role;
- collaborative / group gifts;
- RU / EN / DE localization;
- PWA support;
- custom creator domains;
- Cloudflare R2 image storage;
- price-change monitoring;
- store availability checks;
- creator analytics;
- automated API tests;
- GitHub Actions CI/CD.

---

## 👩‍💻 Author

**Elisabeth Stepura**

Telegram: [@endorphinchik18](https://t.me/endorphinchik18)

---

### About the project

VelvetWish was built as a portfolio-oriented full-stack project with emphasis on:

- product-oriented UX;
- responsive frontend development;
- serverless architecture;
- authentication;
- relational data modelling;
- race-condition-safe reservations;
- database migrations;
- external API integrations;
- production deployment on Cloudflare.
