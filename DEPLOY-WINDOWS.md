# VelvetWish — деплой в Cloudflare с Windows / PowerShell

Ниже — последовательность без лишних шагов.

## 1. Установить зависимости

Открой PowerShell в папке проекта:

```powershell
npm.cmd install
```

Проверь Wrangler:

```powershell
npx.cmd wrangler --version
```

## 2. Войти в Cloudflare

```powershell
npx.cmd wrangler login
```

## 3. R2 не нужен

В бесплатной версии VelvetWish фотографии подарков автоматически уменьшаются и сжимаются в браузере, а затем сохраняются вместе с записью подарка в D1. Поэтому **R2 subscription подключать не нужно и банковскую карту для R2 добавлять не надо**.

## 4. Создать D1

```powershell
npx.cmd wrangler d1 create velvetwish-db
```

Cloudflare выведет `database_id`. Скопируй его в `wrangler.jsonc` вместо:

```text
REPLACE_WITH_D1_DATABASE_ID
```

## 5. Применить базу

```powershell
npm.cmd run db:migrate:remote
```

Wrangler покажет миграцию `0001_initial.sql`. Подтверди выполнение.

## 6. Проверить сборку

```powershell
npm.cmd run typecheck
npm.cmd run build
```

## 7. Первый деплой

```powershell
npx.cmd wrangler deploy
```

После этого Wrangler даст адрес вида:

```text
https://velvetwish.<твой-subdomain>.workers.dev
```

Сайт уже должен работать целиком: регистрация → кабинет → список → публичная ссылка → бронь.

## 8. Email через Resend — необязательно

Если нужны письма гостям:

```powershell
npx.cmd wrangler secret put RESEND_API_KEY
npx.cmd wrangler secret put RESEND_FROM
```

Для `RESEND_FROM` можно указать, например:

```text
VelvetWish <wish@your-domain.com>
```

Для реальной отправки домен отправителя должен быть подтверждён в Resend.

## 9. Telegram-бот — необязательно

Создай бота через BotFather и сохрани токен:

```powershell
npx.cmd wrangler secret put TELEGRAM_BOT_TOKEN
npx.cmd wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

В `wrangler.jsonc` заполни:

```jsonc
"TELEGRAM_BOT_USERNAME": "username_бота_без_собаки"
```

Снова задеплой:

```powershell
npx.cmd wrangler deploy
```

Webhook у бота должен вести на:

```text
https://ТВОЙ-ДОМЕН/api/telegram/webhook
```

С `secret_token`, совпадающим с `TELEGRAM_WEBHOOK_SECRET`.

## 10. Залить на GitHub

```powershell
git init
git add .
git commit -m "Initial VelvetWish release"
git branch -M main
git remote add origin https://github.com/USERNAME/velvetwish.git
git push -u origin main
```

`.dev.vars` и `node_modules` уже исключены через `.gitignore`, поэтому секреты в GitHub не попадут.
