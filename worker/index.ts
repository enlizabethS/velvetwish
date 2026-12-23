/// <reference types="@cloudflare/workers-types" />

type Theme = 'velvet' | 'champagne' | 'midnight' | 'sage';
type Priority = 'dream' | 'love' | 'nice';
type Visibility = 'marked' | 'hidden';

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  APP_URL: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
}

interface UserRow {
  id: number;
  email: string;
  display_name: string;
  password_hash: string;
  password_salt: string;
}

interface WishlistRow {
  id: number;
  owner_id: number;
  slug: string;
  celebrant_name: string;
  title: string;
  intro: string;
  event_date: string | null;
  theme: Theme;
  reservation_visibility: Visibility;
  surprise_mode: number;
  published: number;
  created_at: string;
  updated_at: string;
}

const SESSION_COOKIE = 'vw_session';
const SESSION_DAYS = 30;
// Cloudflare Workers production runtime rejects PBKDF2 iteration counts above 100,000.
// Keep this explicit so local Wrangler and production use the same supported work factor.
const PASSWORD_ITERATIONS = 100_000;
const TELEGRAM_CONFIRM_MINUTES = 20;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
        return await handleApi(request, env, url);
      } catch (error) {
        console.error(error);
        return apiErrorResponse(error);
      }
    }

    // Route authentication is checked before the React app is served.
    // This prevents the visible /app loader -> /auth jump for signed-out users,
    // and the inverse /auth -> /app flash for users who already have a session.
    if (request.method === 'GET' || request.method === 'HEAD') {
      const isProtectedAppRoute = url.pathname === '/app' || url.pathname.startsWith('/app/');
      const isAuthRoute = url.pathname === '/auth';

      if (isProtectedAppRoute || isAuthRoute) {
        try {
          const user = await requireUser(request, env);
          if (isProtectedAppRoute && !user) return redirectTo(url, '/auth');
          if (isAuthRoute && user) return redirectTo(url, '/app');
        } catch (error) {
          console.error('Page auth check failed', error);
          if (isProtectedAppRoute) return redirectTo(url, '/auth');
        }
      }
    }

    return env.ASSETS.fetch(request);
  },
};

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;

  if (path === '/api/health' && request.method === 'GET') {
    await env.DB.prepare('SELECT 1 AS ok').first();
    const tg = telegramConfigured(env) ? await telegramStatus(env, request) : null;
    return json({
      ok: true,
      service: 'VelvetWish',
      database: true,
      telegramConfigured: telegramConfigured(env),
      telegramReady: Boolean(tg?.ready),
      telegramError: tg?.error || '',
    });
  }

  if (path === '/api/auth/register' && request.method === 'POST') {
    const body = await readJson<{ email?: string; password?: string; displayName?: string }>(request);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const displayName = String(body.displayName || '').trim();

    if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Введите корректный email.' }, 400);
    if (password.length < 8) return json({ error: 'Пароль должен быть не короче 8 символов.' }, 400);
    if (displayName.length < 2 || displayName.length > 60) return json({ error: 'Укажите имя.' }, 400);

    const exists = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (exists) return json({ error: 'Аккаунт с таким email уже существует.' }, 409);

    const salt = randomToken(16);
    const passwordHash = await hashPassword(password, salt);
    const result = await env.DB.prepare(
      'INSERT INTO users (email, display_name, password_hash, password_salt) VALUES (?, ?, ?, ?)'
    ).bind(email, displayName, passwordHash, salt).run();

    const userId = Number(result.meta.last_row_id);
    const session = await createSession(env, userId);
    return withSession(json({ user: { id: userId, email, displayName } }, 201), session, request);
  }

  if (path === '/api/auth/login' && request.method === 'POST') {
    const body = await readJson<{ email?: string; password?: string }>(request);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = await env.DB.prepare(
      'SELECT id, email, display_name, password_hash, password_salt FROM users WHERE email = ?'
    ).bind(email).first<UserRow>();

    if (!user || !(await verifyPassword(password, user.password_salt, user.password_hash))) {
      return json({ error: 'Неверный email или пароль.' }, 401);
    }

    const session = await createSession(env, user.id);
    return withSession(json({ user: publicUser(user) }), session, request);
  }

  if (path === '/api/auth/logout' && request.method === 'POST') {
    const token = cookieValue(request, SESSION_COOKIE);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    const response = json({ ok: true });
    response.headers.append('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; ${cookieSecurity(request)}SameSite=Lax; Path=/; Max-Age=0`);
    return response;
  }

  if (path === '/api/me' && request.method === 'GET') {
    const user = await requireUser(request, env);
    if (!user) return json({ user: null });
    return json({ user: publicUser(user) });
  }

  if (path === '/api/wishlists' && request.method === 'GET') {
    const user = await requireUser(request, env);
    if (!user) return json({ error: 'Нужен вход в аккаунт.' }, 401);
    await cleanupExpiredReservations(env);

    const result = await env.DB.prepare(`
      SELECT w.*,
        (SELECT COUNT(*) FROM gifts g WHERE g.wishlist_id = w.id AND g.archived = 0) AS gifts_count,
        (SELECT COUNT(*) FROM reservations r JOIN gifts g2 ON g2.id = r.gift_id WHERE g2.wishlist_id = w.id AND g2.archived = 0) AS reserved_count
      FROM wishlists w
      WHERE w.owner_id = ?
      ORDER BY w.created_at DESC
    `).bind(user.id).all();

    return json({ wishlists: result.results.map(normalizeWishlistSummary) });
  }

  if (path === '/api/wishlists' && request.method === 'POST') {
    const user = await requireUser(request, env);
    if (!user) return json({ error: 'Нужен вход в аккаунт.' }, 401);
    const body = await readJson<{
      celebrantName?: string;
      title?: string;
      intro?: string;
      eventDate?: string;
      theme?: Theme;
    }>(request);

    const celebrantName = cleanText(body.celebrantName, 60);
    if (celebrantName.length < 2) return json({ error: 'Укажите имя именинника.' }, 400);
    const title = cleanText(body.title, 100) || `Wishlist ${celebrantName}`;
    const intro = cleanText(body.intro, 400);
    const theme = validTheme(body.theme) ? body.theme : 'velvet';
    const eventDate = validDate(body.eventDate) ? body.eventDate! : null;
    const slug = await uniqueSlug(env, celebrantName);

    const result = await env.DB.prepare(`
      INSERT INTO wishlists (owner_id, slug, celebrant_name, title, intro, event_date, theme)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(user.id, slug, celebrantName, title, intro, eventDate, theme).run();

    return json({ id: Number(result.meta.last_row_id), slug }, 201);
  }

  const wishlistMatch = path.match(/^\/api\/wishlists\/(\d+)$/);
  if (wishlistMatch) {
    const user = await requireUser(request, env);
    if (!user) return json({ error: 'Нужен вход в аккаунт.' }, 401);
    const wishlistId = Number(wishlistMatch[1]);
    const wishlist = await getOwnedWishlist(env, wishlistId, user.id);
    if (!wishlist) return json({ error: 'Вишлист не найден.' }, 404);

    if (request.method === 'GET') {
      return json(await wishlistDetail(env, wishlist));
    }

    if (request.method === 'PATCH') {
      const body = await readJson<{
        celebrantName?: string;
        title?: string;
        intro?: string;
        eventDate?: string | null;
        theme?: Theme;
        reservationVisibility?: Visibility;
        surpriseMode?: boolean;
        published?: boolean;
      }>(request);

      const next = {
        celebrantName: body.celebrantName !== undefined ? cleanText(body.celebrantName, 60) : wishlist.celebrant_name,
        title: body.title !== undefined ? cleanText(body.title, 100) : wishlist.title,
        intro: body.intro !== undefined ? cleanText(body.intro, 400) : wishlist.intro,
        eventDate: body.eventDate === null ? null : body.eventDate !== undefined && validDate(body.eventDate) ? body.eventDate : wishlist.event_date,
        theme: validTheme(body.theme) ? body.theme : wishlist.theme,
        visibility: body.reservationVisibility === 'hidden' || body.reservationVisibility === 'marked' ? body.reservationVisibility : wishlist.reservation_visibility,
        surpriseMode: body.surpriseMode === undefined ? wishlist.surprise_mode : body.surpriseMode ? 1 : 0,
        published: body.published === undefined ? wishlist.published : body.published ? 1 : 0,
      };

      if (next.celebrantName.length < 2 || next.title.length < 2) return json({ error: 'Имя и название не могут быть пустыми.' }, 400);

      await env.DB.prepare(`
        UPDATE wishlists
        SET celebrant_name=?, title=?, intro=?, event_date=?, theme=?, reservation_visibility=?, surprise_mode=?, published=?, updated_at=datetime('now')
        WHERE id=? AND owner_id=?
      `).bind(next.celebrantName, next.title, next.intro, next.eventDate, next.theme, next.visibility, next.surpriseMode, next.published, wishlistId, user.id).run();

      const updated = await getOwnedWishlist(env, wishlistId, user.id);
      return json(await wishlistDetail(env, updated!));
    }

    if (request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM wishlists WHERE id = ? AND owner_id = ?').bind(wishlistId, user.id).run();
      return json({ ok: true });
    }
  }

  const addGiftMatch = path.match(/^\/api\/wishlists\/(\d+)\/gifts$/);
  if (addGiftMatch && request.method === 'POST') {
    const user = await requireUser(request, env);
    if (!user) return json({ error: 'Нужен вход в аккаунт.' }, 401);
    const wishlistId = Number(addGiftMatch[1]);
    if (!(await getOwnedWishlist(env, wishlistId, user.id))) return json({ error: 'Вишлист не найден.' }, 404);
    const body = await readJson<GiftInput>(request);
    const gift = normalizeGiftInput(body);
    if (gift.title.length < 2) return json({ error: 'Укажите название подарка.' }, 400);

    const max = await env.DB.prepare('SELECT COALESCE(MAX(position), -1) AS p FROM gifts WHERE wishlist_id = ?').bind(wishlistId).first<{ p: number }>();
    const result = await env.DB.prepare(`
      INSERT INTO gifts (wishlist_id, title, description, image_url, shop_url, price_text, priority, position)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(wishlistId, gift.title, gift.description, gift.imageUrl, gift.shopUrl, gift.priceText, gift.priority, Number(max?.p ?? -1) + 1).run();
    return json({ id: Number(result.meta.last_row_id) }, 201);
  }

  const giftMatch = path.match(/^\/api\/gifts\/(\d+)$/);
  if (giftMatch) {
    const user = await requireUser(request, env);
    if (!user) return json({ error: 'Нужен вход в аккаунт.' }, 401);
    const giftId = Number(giftMatch[1]);
    const giftOwner = await env.DB.prepare(`
      SELECT g.id, g.wishlist_id, w.surprise_mode FROM gifts g JOIN wishlists w ON w.id = g.wishlist_id
      WHERE g.id = ? AND w.owner_id = ?
    `).bind(giftId, user.id).first<{ id: number; wishlist_id: number; surprise_mode: number }>();
    if (!giftOwner) return json({ error: 'Подарок не найден.' }, 404);

    if (request.method === 'PATCH') {
      const body = await readJson<GiftInput>(request);
      const current = await env.DB.prepare('SELECT * FROM gifts WHERE id = ?').bind(giftId).first<Record<string, unknown>>();
      if (!current) return json({ error: 'Подарок не найден.' }, 404);
      const gift = normalizeGiftInput({
        title: body.title ?? String(current.title),
        description: body.description ?? String(current.description),
        imageUrl: body.imageUrl ?? String(current.image_url),
        shopUrl: body.shopUrl ?? String(current.shop_url),
        priceText: body.priceText ?? String(current.price_text),
        priority: body.priority ?? (String(current.priority) as Priority),
      });
      if (gift.title.length < 2) return json({ error: 'Название не может быть пустым.' }, 400);
      await env.DB.prepare(`
        UPDATE gifts SET title=?, description=?, image_url=?, shop_url=?, price_text=?, priority=?, updated_at=datetime('now') WHERE id=?
      `).bind(gift.title, gift.description, gift.imageUrl, gift.shopUrl, gift.priceText, gift.priority, giftId).run();
      return json({ ok: true });
    }

    if (request.method === 'DELETE') {
      if (giftOwner.surprise_mode) {
        const anyReservation = await env.DB.prepare(`
          SELECT r.id FROM reservations r JOIN gifts g ON g.id = r.gift_id
          WHERE g.wishlist_id = ? AND g.archived = 0 LIMIT 1
        `).bind(giftOwner.wishlist_id).first();
        if (anyReservation) return json({ error: 'После начала бронирований удаление подарков в сюрприз-режиме отключено — так сайт не выдаст, что именно уже выбрали.' }, 409);
      } else {
        const reservation = await env.DB.prepare('SELECT id FROM reservations WHERE gift_id = ?').bind(giftId).first();
        if (reservation) return json({ error: 'Этот подарок уже выбрал гость. Сначала бронь должна быть отменена.' }, 409);
      }
      await env.DB.prepare('UPDATE gifts SET archived=1, updated_at=datetime(\'now\') WHERE id=?').bind(giftId).run();
      return json({ ok: true });
    }
  }

  const publicMatch = path.match(/^\/api\/public\/([^/]+)$/);
  if (publicMatch && request.method === 'GET') {
    await cleanupExpiredReservations(env);
    const slug = decodeURIComponent(publicMatch[1]);
    const wishlist = await env.DB.prepare('SELECT * FROM wishlists WHERE slug = ? AND published = 1').bind(slug).first<WishlistRow>();
    if (!wishlist) return json({ error: 'Этот вишлист пока недоступен.' }, 404);

    const gifts = await env.DB.prepare(`
      SELECT g.*,
        CASE WHEN r.id IS NULL THEN 0 ELSE 1 END AS reserved
      FROM gifts g
      LEFT JOIN reservations r ON r.gift_id = g.id
      WHERE g.wishlist_id = ? AND g.archived = 0
        AND (? = 'marked' OR r.id IS NULL)
      ORDER BY CASE g.priority WHEN 'dream' THEN 0 WHEN 'love' THEN 1 ELSE 2 END, g.position, g.id
    `).bind(wishlist.id, wishlist.reservation_visibility).all();

    return json({
      wishlist: { ...publicWishlist(wishlist), telegramEnabled: telegramConfigured(env) },
      gifts: gifts.results.map(normalizeGiftPublic),
    });
  }

  const reserveMatch = path.match(/^\/api\/public\/([^/]+)\/gifts\/(\d+)\/reserve$/);
  if (reserveMatch && request.method === 'POST') {
    if (!telegramConfigured(env)) {
      return json({ error: 'Telegram-бот VelvetWish пока не настроен. Попросите владельца wishlist подключить бота.' }, 503);
    }

    try {
      const status = await ensureTelegramWebhook(env, request);
      if (!status.ready) {
        return json({ error: status.error || 'Telegram-бот пока не готов принимать подтверждения. Попробуйте ещё раз через минуту.' }, 503);
      }
    } catch (error) {
      console.error('Telegram readiness check failed', error);
      return json({ error: telegramErrorMessage(error) }, 503);
    }

    await cleanupExpiredReservations(env);
    const slug = decodeURIComponent(reserveMatch[1]);
    const giftId = Number(reserveMatch[2]);
    const wishlist = await env.DB.prepare('SELECT * FROM wishlists WHERE slug = ? AND published = 1').bind(slug).first<WishlistRow>();
    if (!wishlist) return json({ error: 'Вишлист не найден.' }, 404);

    const body = await readJson<{ guestName?: string; guestEmail?: string; guestTelegram?: string }>(request);
    const guestName = cleanText(body.guestName, 80);
    const guestEmail = String(body.guestEmail || '').trim().toLowerCase().slice(0, 180);
    const guestTelegram = normalizeTelegramUsername(body.guestTelegram);
    if (guestName.length < 2) return json({ error: 'Напишите, как вас зовут.' }, 400);
    if (!guestTelegram) return json({ error: 'Укажите Telegram username в формате @username. Он нужен для подтверждения брони через бота VelvetWish.' }, 400);
    if (guestEmail && !/^\S+@\S+\.\S+$/.test(guestEmail)) return json({ error: 'Проверьте email.' }, 400);

    const token = randomToken(24);
    const inserted = await env.DB.prepare(`
      INSERT OR IGNORE INTO reservations (
        gift_id, guest_name, guest_email, token, guest_telegram_username, expires_at
      )
      SELECT g.id, ?, ?, ?, ?, datetime('now', '+' || ? || ' minutes')
      FROM gifts g
      WHERE g.id = ? AND g.wishlist_id = ? AND g.archived = 0
    `).bind(guestName, guestEmail, token, guestTelegram, TELEGRAM_CONFIRM_MINUTES, giftId, wishlist.id).run();

    if (!inserted.meta.changes) return json({ error: 'Этот подарок только что выбрал кто-то другой.' }, 409);

    const gift = await env.DB.prepare(
      'SELECT title, description, shop_url, price_text FROM gifts WHERE id = ?'
    ).bind(giftId).first<{ title: string; description: string; shop_url: string; price_text: string }>();
    const cancelUrl = `${baseUrl(env, request)}/r/${token}`;
    const telegramDeepLink = `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=reserve_${token}`;

    return json({
      ok: true,
      pendingTelegram: true,
      expiresInMinutes: TELEGRAM_CONFIRM_MINUTES,
      token,
      cancelUrl,
      telegramDeepLink,
      telegramUsername: `@${guestTelegram}`,
      gift: gift ? {
        title: gift.title,
        description: gift.description,
        shopUrl: gift.shop_url,
        priceText: gift.price_text,
      } : null,
    }, 201);
  }

  const reservationMatch = path.match(/^\/api\/reservations\/([A-Za-z0-9_-]+)$/);
  if (reservationMatch) {
    const token = reservationMatch[1];
    if (request.method === 'GET') {
      const row = await reservationDetail(env, token, true);
      if (!row) return json({ error: 'Бронь не найдена, отменена или время подтверждения истекло.' }, 404);
      return json({ reservation: row });
    }
    if (request.method === 'DELETE') {
      const row = await reservationDetail(env, token, true);
      if (!row) return json({ error: 'Бронь уже отменена или истекла.' }, 404);
      await env.DB.prepare('DELETE FROM reservations WHERE token = ?').bind(token).run();
      return json({ ok: true, wishlistSlug: row.wishlistSlug });
    }
  }

  if (path === '/api/telegram/status' && request.method === 'GET') {
    const user = await requireUser(request, env);
    if (!user) return json({ error: 'Нужен вход в аккаунт.' }, 401);
    return json(await telegramStatus(env, request));
  }

  if (path === '/api/telegram/setup' && request.method === 'POST') {
    const user = await requireUser(request, env);
    if (!user) return json({ error: 'Нужен вход в аккаунт.' }, 401);
    if (!telegramConfigured(env)) {
      return json({ error: 'Не заданы TELEGRAM_BOT_TOKEN или TELEGRAM_BOT_USERNAME.' }, 503);
    }
    try {
      return json(await ensureTelegramWebhook(env, request, true));
    } catch (error) {
      console.error('Telegram setup failed', error);
      return json({ error: telegramErrorMessage(error) }, 502);
    }
  }

  if (path === '/api/telegram/webhook' && request.method === 'POST') {
    if (!env.TELEGRAM_BOT_TOKEN) return json({ ok: true });
    if (env.TELEGRAM_WEBHOOK_SECRET) {
      const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
      if (secret !== env.TELEGRAM_WEBHOOK_SECRET) return json({ error: 'Unauthorized' }, 401);
    }

    const update = await readJson<any>(request);
    const callback = update?.callback_query;
    if (callback?.id && callback?.message?.chat?.id) {
      const callbackData = String(callback.data || '');
      const callbackMatch = callbackData.match(/^confirm_([A-Za-z0-9_-]+)$/);
      const chatId = callback.message.chat.id;
      const actualUsername = normalizeTelegramUsername(callback.from?.username);
      if (callbackMatch) {
        const confirmed = await confirmReservationInTelegram(env, request, callbackMatch[1], chatId, actualUsername);
        await telegramApi(env, 'answerCallbackQuery', {
          callback_query_id: callback.id,
          text: confirmed ? 'Бронь подтверждена ✨' : 'Не получилось подтвердить бронь',
          show_alert: false,
        }).catch((error) => console.error('answerCallbackQuery failed', error));
      }
      return json({ ok: true });
    }

    const message = update?.message;
    const chatId = message?.chat?.id;
    if (!chatId) return json({ ok: true });

    const text = String(message?.text || '').trim();
    const actualUsername = normalizeTelegramUsername(message?.from?.username);
    const deepLinkMatch = text.match(/^\/start(?:@\w+)?\s+reserve_([A-Za-z0-9_-]+)$/);

    if (deepLinkMatch) {
      await confirmReservationInTelegram(env, request, deepLinkMatch[1], chatId, actualUsername);
      return json({ ok: true });
    }

    if (/^\/start(?:@\w+)?\s*$/.test(text)) {
      await handlePlainTelegramStart(env, request, chatId, actualUsername);
      return json({ ok: true });
    }

    if (/^\/help(?:@\w+)?\s*$/.test(text)) {
      await telegramSend(env, chatId,
        '✨ <b>VelvetWish</b>\n\nЧтобы подтвердить подарок, сначала выбери его на сайте VelvetWish и укажи свой Telegram username. Затем открой бота кнопкой с сайта или отправь /start — бот найдёт твою ожидающую бронь.'
      );
      return json({ ok: true });
    }

    return json({ ok: true });
  }

  return json({ error: 'Маршрут не найден.' }, 404);
}

interface GiftInput {
  title?: string;
  description?: string;
  imageUrl?: string;
  shopUrl?: string;
  priceText?: string;
  priority?: Priority;
}

function normalizeGiftInput(body: GiftInput) {
  const priority: Priority = body.priority === 'dream' || body.priority === 'nice' ? body.priority : 'love';
  const shopUrl = safeUrl(body.shopUrl);
  const imageUrl = safeImageSource(body.imageUrl);
  return {
    title: cleanText(body.title, 120),
    description: cleanText(body.description, 600),
    imageUrl,
    shopUrl,
    priceText: cleanText(body.priceText, 60),
    priority,
  };
}

async function wishlistDetail(env: Env, wishlist: WishlistRow) {
  await cleanupExpiredReservations(env);
  const gifts = await env.DB.prepare(`
    SELECT g.*,
      CASE WHEN r.id IS NULL THEN 0 ELSE 1 END AS reserved,
      CASE WHEN r.id IS NULL THEN NULL ELSE r.guest_name END AS guest_name,
      CASE WHEN r.id IS NULL THEN NULL ELSE r.guest_email END AS guest_email,
      CASE WHEN r.id IS NULL THEN NULL ELSE r.guest_telegram_username END AS guest_telegram_username,
      CASE WHEN r.telegram_confirmed_at IS NULL THEN 0 ELSE 1 END AS telegram_confirmed,
      CASE WHEN r.telegram_message_sent_at IS NULL THEN 0 ELSE 1 END AS telegram_message_sent
    FROM gifts g
    LEFT JOIN reservations r ON r.gift_id = g.id
    WHERE g.wishlist_id = ? AND g.archived = 0
    ORDER BY g.position, g.id
  `).bind(wishlist.id).all();

  const reservedCount = gifts.results.reduce((count: number, row: any) => count + (Number(row.reserved) ? 1 : 0), 0);
  const telegramConfirmedCount = gifts.results.reduce((count: number, row: any) => count + (Number(row.telegram_confirmed) ? 1 : 0), 0);
  const telegramSentCount = gifts.results.reduce((count: number, row: any) => count + (Number(row.telegram_message_sent) ? 1 : 0), 0);
  const pendingTelegramCount = gifts.results.reduce((count: number, row: any) => count + (Number(row.reserved) && row.guest_telegram_username && !Number(row.telegram_confirmed) ? 1 : 0), 0);

  return {
    wishlist: {
      id: wishlist.id,
      slug: wishlist.slug,
      celebrantName: wishlist.celebrant_name,
      title: wishlist.title,
      intro: wishlist.intro,
      eventDate: wishlist.event_date,
      theme: wishlist.theme,
      reservationVisibility: wishlist.reservation_visibility,
      surpriseMode: Boolean(wishlist.surprise_mode),
      published: Boolean(wishlist.published),
      createdAt: wishlist.created_at,
      updatedAt: wishlist.updated_at,
    },
    reservedCount,
    telegram: {
      enabled: telegramConfigured(env),
      confirmedCount: telegramConfirmedCount,
      messageSentCount: telegramSentCount,
      pendingCount: pendingTelegramCount,
    },
    gifts: gifts.results.map((row: any) => ({
      id: Number(row.id),
      title: String(row.title),
      description: String(row.description || ''),
      imageUrl: String(row.image_url || ''),
      shopUrl: String(row.shop_url || ''),
      priceText: String(row.price_text || ''),
      priority: row.priority as Priority,
      reserved: wishlist.surprise_mode ? null : Boolean(row.reserved),
      guestName: wishlist.surprise_mode ? null : row.guest_name,
      guestEmail: wishlist.surprise_mode ? null : row.guest_email,
      guestTelegramUsername: wishlist.surprise_mode ? null : (row.guest_telegram_username ? `@${row.guest_telegram_username}` : null),
      telegramConfirmed: wishlist.surprise_mode ? null : Boolean(row.telegram_confirmed),
      telegramMessageSent: wishlist.surprise_mode ? null : Boolean(row.telegram_message_sent),
    })),
  };
}

function normalizeWishlistSummary(row: any) {
  return {
    id: Number(row.id),
    slug: String(row.slug),
    celebrantName: String(row.celebrant_name),
    title: String(row.title),
    eventDate: row.event_date,
    theme: row.theme,
    published: Boolean(row.published),
    surpriseMode: Boolean(row.surprise_mode),
    giftsCount: Number(row.gifts_count || 0),
    reservedCount: Number(row.reserved_count || 0),
  };
}

function normalizeGiftPublic(row: any) {
  return {
    id: Number(row.id),
    title: String(row.title),
    description: String(row.description || ''),
    imageUrl: String(row.image_url || ''),
    shopUrl: String(row.shop_url || ''),
    priceText: String(row.price_text || ''),
    priority: row.priority as Priority,
    reserved: Boolean(row.reserved),
  };
}

function publicWishlist(w: WishlistRow) {
  return {
    slug: w.slug,
    celebrantName: w.celebrant_name,
    title: w.title,
    intro: w.intro,
    eventDate: w.event_date,
    theme: w.theme,
    reservationVisibility: w.reservation_visibility,
  };
}

async function reservationDetail(env: Env, token: string, cleanupExpired = false) {
  if (cleanupExpired) await cleanupExpiredReservations(env);
  const row = await env.DB.prepare(`
    SELECT r.guest_name, r.guest_email, r.guest_telegram_username, r.created_at,
      r.telegram_confirmed_at, r.telegram_message_sent_at, r.telegram_delivery_error, r.expires_at,
      g.title AS gift_title, g.description AS gift_description, g.shop_url, g.price_text,
      w.celebrant_name, w.slug AS wishlist_slug
    FROM reservations r
    JOIN gifts g ON g.id = r.gift_id
    JOIN wishlists w ON w.id = g.wishlist_id
    WHERE r.token = ?
  `).bind(token).first<any>();
  if (!row) return null;
  return {
    guestName: String(row.guest_name),
    guestEmail: String(row.guest_email || ''),
    telegramUsername: String(row.guest_telegram_username || ''),
    telegramConfirmed: Boolean(row.telegram_confirmed_at),
    telegramMessageSent: Boolean(row.telegram_message_sent_at),
    telegramDeliveryError: String(row.telegram_delivery_error || ''),
    telegramDeepLink: env.TELEGRAM_BOT_USERNAME ? `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=reserve_${token}` : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    giftTitle: String(row.gift_title),
    giftDescription: String(row.gift_description || ''),
    shopUrl: String(row.shop_url || ''),
    priceText: String(row.price_text || ''),
    celebrantName: String(row.celebrant_name),
    wishlistSlug: String(row.wishlist_slug),
    createdAt: String(row.created_at),
  };
}

async function cleanupExpiredReservations(env: Env) {
  await env.DB.prepare(`
    DELETE FROM reservations
    WHERE telegram_confirmed_at IS NULL
      AND expires_at IS NOT NULL
      AND expires_at <= datetime('now')
  `).run();
}

function telegramConfigured(env: Env) {
  return Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_USERNAME);
}

async function telegramStatus(env: Env, request: Request) {
  const expectedUrl = `${baseUrl(env, request)}/api/telegram/webhook`;
  const expectedUsername = normalizeTelegramUsername(env.TELEGRAM_BOT_USERNAME);
  if (!telegramConfigured(env)) {
    return {
      configured: false,
      ready: false,
      expectedUrl,
      expectedUsername: expectedUsername ? `@${expectedUsername}` : '',
      error: 'Не заданы TELEGRAM_BOT_TOKEN или TELEGRAM_BOT_USERNAME.',
    };
  }

  try {
    const me = await telegramApi<any>(env, 'getMe');
    const webhook = await telegramApi<any>(env, 'getWebhookInfo');
    const actualUsername = normalizeTelegramUsername(me?.username);
    const webhookUrl = String(webhook?.url || '');
    const botMatches = Boolean(actualUsername && actualUsername === expectedUsername);
    const webhookMatches = webhookUrl === expectedUrl;
    return {
      configured: true,
      ready: botMatches && webhookMatches,
      expectedUrl,
      expectedUsername: expectedUsername ? `@${expectedUsername}` : '',
      bot: {
        ok: botMatches,
        id: me?.id ? String(me.id) : '',
        username: actualUsername ? `@${actualUsername}` : '',
        name: String(me?.first_name || ''),
      },
      webhook: {
        ok: webhookMatches,
        url: webhookUrl,
        pendingUpdateCount: Number(webhook?.pending_update_count || 0),
        lastErrorDate: webhook?.last_error_date ? Number(webhook.last_error_date) : null,
        lastErrorMessage: String(webhook?.last_error_message || ''),
      },
      error: !botMatches
        ? `TELEGRAM_BOT_USERNAME не совпадает с реальным username бота (${actualUsername ? `@${actualUsername}` : 'не определён'}).`
        : !webhookMatches
          ? 'Webhook Telegram не установлен на текущий адрес VelvetWish.'
          : '',
    };
  } catch (error) {
    return {
      configured: true,
      ready: false,
      expectedUrl,
      expectedUsername: expectedUsername ? `@${expectedUsername}` : '',
      error: telegramErrorMessage(error),
    };
  }
}

async function ensureTelegramWebhook(env: Env, request: Request, force = false) {
  let status = await telegramStatus(env, request);
  if (!telegramConfigured(env)) return status;
  if (status.ready && !force) return status;

  const expectedUrl = `${baseUrl(env, request)}/api/telegram/webhook`;
  const payload: Record<string, unknown> = {
    url: expectedUrl,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false,
  };
  if (env.TELEGRAM_WEBHOOK_SECRET) payload.secret_token = env.TELEGRAM_WEBHOOK_SECRET;

  await telegramApi(env, 'setWebhook', payload);
  status = await telegramStatus(env, request);
  return status;
}

async function handlePlainTelegramStart(env: Env, request: Request, chatId: string | number, actualUsername: string) {
  await cleanupExpiredReservations(env);
  if (!actualUsername) {
    await telegramSend(
      env,
      chatId,
      '✨ <b>VelvetWish</b>\n\nЧтобы подтвердить бронь, сначала создай username в настройках Telegram. Затем вернись на сайт и укажи этот же @username при выборе подарка.'
    );
    return;
  }

  // Include both fresh pending confirmations and confirmed reservations whose
  // Telegram message failed earlier, so a plain /start can also retry delivery.
  const pending = await env.DB.prepare(`
    SELECT r.token, r.telegram_confirmed_at, r.telegram_message_sent_at,
      g.title AS gift_title, w.celebrant_name
    FROM reservations r
    JOIN gifts g ON g.id = r.gift_id
    JOIN wishlists w ON w.id = g.wishlist_id
    WHERE lower(r.guest_telegram_username) = ?
      AND (
        (r.telegram_confirmed_at IS NULL AND r.expires_at IS NOT NULL AND r.expires_at > datetime('now'))
        OR
        (r.telegram_confirmed_at IS NOT NULL AND r.telegram_message_sent_at IS NULL)
      )
    ORDER BY r.created_at DESC
    LIMIT 8
  `).bind(actualUsername).all<any>();

  if (pending.results.length === 0) {
    await telegramSend(
      env,
      chatId,
      `✨ <b>VelvetWish</b>\n\nПривет, @${escapeHtml(actualUsername)}! Сейчас нет броней, которые ждут подтверждения или повторной отправки. Сначала выбери подарок на сайте VelvetWish.`
    );
    return;
  }

  if (pending.results.length === 1) {
    await confirmReservationInTelegram(env, request, String(pending.results[0].token), chatId, actualUsername);
    return;
  }

  const keyboard = pending.results.map((row: any) => [{
    text: `${row.telegram_confirmed_at ? '↻' : '🎁'} ${String(row.gift_title).slice(0, 30)} · ${String(row.celebrant_name).slice(0, 22)}`,
    callback_data: `confirm_${row.token}`,
  }]);
  await telegramSend(
    env,
    chatId,
    `✨ <b>VelvetWish</b>\n\nУ тебя несколько броней. Выбери нужную:`,
    { inline_keyboard: keyboard }
  );
}

async function confirmReservationInTelegram(
  env: Env,
  request: Request,
  token: string,
  chatId: string | number,
  actualUsername: string,
) {
  const row = await reservationDetail(env, token, true);
  if (!row) {
    await telegramSend(env, chatId, 'Эта бронь уже не активна или время подтверждения истекло. Вернись в wishlist и выбери подарок снова.');
    return false;
  }

  if (!actualUsername) {
    await telegramSend(env, chatId, 'Чтобы подтвердить бронь, в Telegram должен быть установлен username. Добавь его в настройках Telegram и снова открой VelvetWish.');
    return false;
  }

  if (actualUsername !== row.telegramUsername.toLowerCase()) {
    await telegramSend(env, chatId, `Эта бронь оформлена на @${escapeHtml(row.telegramUsername)}. Открой бота из нужного Telegram-аккаунта или вернись на сайт и укажи правильный username.`);
    return false;
  }

  await env.DB.prepare(`
    UPDATE reservations
    SET telegram_chat_id = ?, telegram_confirmed_at = COALESCE(telegram_confirmed_at, datetime('now')), expires_at = NULL
    WHERE token = ?
  `).bind(String(chatId), token).run();

  const refreshed = await reservationDetail(env, token, false);
  if (!refreshed) return false;

  if (!refreshed.telegramMessageSent) {
    const manageUrl = `${baseUrl(env, request)}/r/${token}`;
    const wishlistUrl = `${baseUrl(env, request)}/w/${encodeURIComponent(refreshed.wishlistSlug)}`;
    const lines = [
      `✨ <b>VelvetWish</b>`,
      ``,
      `<b>Бронь подтверждена</b>`,
      `Привет, ${escapeHtml(refreshed.guestName)}! Для <b>${escapeHtml(refreshed.celebrantName)}</b> за тобой закреплён подарок:`,
      ``,
      `🎁 <b>${escapeHtml(refreshed.giftTitle)}</b>`,
      refreshed.giftDescription ? `💬 <i>${escapeHtml(refreshed.giftDescription)}</i>` : '',
      refreshed.priceText ? `💰 ${escapeHtml(refreshed.priceText)}` : '',
      ``,
      `Другие гости больше не смогут выбрать этот подарок.`,
    ].filter(Boolean);

    const buttons: Array<Array<Record<string, string>>> = [];
    if (refreshed.shopUrl) buttons.push([{ text: '🛍 Открыть магазин', url: refreshed.shopUrl }]);
    buttons.push([
      { text: '⚙️ Управлять бронью', url: manageUrl },
      { text: '🎁 Wishlist', url: wishlistUrl },
    ]);

    try {
      await telegramSend(env, chatId, lines.join('\n'), { inline_keyboard: buttons });
      await env.DB.prepare(`
        UPDATE reservations
        SET telegram_message_sent_at = datetime('now'), telegram_delivery_error = ''
        WHERE token = ?
      `).bind(token).run();

      if (refreshed.guestEmail && env.RESEND_API_KEY) {
        await sendReservationEmail(env, {
          email: refreshed.guestEmail,
          guestName: refreshed.guestName,
          celebrant: refreshed.celebrantName,
          giftTitle: refreshed.giftTitle,
          shopUrl: refreshed.shopUrl,
          priceText: refreshed.priceText,
          cancelUrl: manageUrl,
        }).catch((error) => console.error('Resend error', error));
      }
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error);
      await env.DB.prepare('UPDATE reservations SET telegram_delivery_error = ? WHERE token = ?')
        .bind(messageText.slice(0, 500), token).run();
      throw error;
    }
  } else {
    const manageUrl = `${baseUrl(env, request)}/r/${token}`;
    await telegramSend(
      env,
      chatId,
      `✅ <b>Бронь уже подтверждена</b>\n\n🎁 ${escapeHtml(refreshed.giftTitle)}\nДля: <b>${escapeHtml(refreshed.celebrantName)}</b>`,
      { inline_keyboard: [[{ text: '⚙️ Управлять бронью', url: manageUrl }]] }
    );
  }
  return true;
}

function telegramErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/401/.test(message)) return 'Telegram отклонил токен бота. Проверь TELEGRAM_BOT_TOKEN в Cloudflare secrets.';
  if (/404/.test(message)) return 'Telegram не нашёл бота по текущему токену.';
  return `Telegram API: ${message}`;
}

function normalizeTelegramUsername(value: unknown) {
  const username = String(value ?? '').trim().replace(/^@+/, '').toLowerCase();
  return /^[a-z][a-z0-9_]{4,31}$/.test(username) ? username : '';
}


async function getOwnedWishlist(env: Env, id: number, userId: number) {
  return env.DB.prepare('SELECT * FROM wishlists WHERE id = ? AND owner_id = ?').bind(id, userId).first<WishlistRow>();
}

async function requireUser(request: Request, env: Env): Promise<UserRow | null> {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256(token);
  return env.DB.prepare(`
    SELECT u.id, u.email, u.display_name, u.password_hash, u.password_salt
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > datetime('now')
  `).bind(tokenHash).first<UserRow>();
}

async function createSession(env: Env, userId: number) {
  const token = randomToken(32);
  const tokenHash = await sha256(token);
  // Store the same SQLite-compatible UTC format returned by datetime('now').
  // That makes expiry comparisons deterministic in D1.
  const expires = toSqliteDateTime(new Date(Date.now() + SESSION_DAYS * 86400000));
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
  await env.DB.prepare('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)')
    .bind(userId, tokenHash, expires).run();
  return token;
}

function withSession(response: Response, token: string, request: Request) {
  response.headers.append(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; HttpOnly; ${cookieSecurity(request)}SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`
  );
  return response;
}

function cookieSecurity(request: Request) {
  return new URL(request.url).protocol === 'https:' ? 'Secure; ' : '';
}

function toSqliteDateTime(date: Date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function apiErrorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/Expected JSON/i.test(message)) {
    return json({ error: 'Не получилось обработать запрос. Попробуйте ещё раз.' }, 400);
  }
  if (/PBKDF2|iteration counts above/i.test(message)) {
    return json({ error: 'Ошибка настройки авторизации на сервере.' }, 500);
  }
  if (/no such table/i.test(message)) {
    return json({ error: 'База данных ещё не подготовлена. Примените миграции D1 и повторите попытку.' }, 500);
  }
  if (/UNIQUE constraint failed: users\.email/i.test(message)) {
    return json({ error: 'Аккаунт с таким email уже существует.' }, 409);
  }
  return json({ error: 'Что-то пошло не так на сервере.' }, 500);
}

function cookieValue(request: Request, name: string) {
  const cookie = request.headers.get('Cookie') || '';
  const pairs = cookie.split(';').map((part) => part.trim().split('='));
  const hit = pairs.find(([key]) => key === name);
  return hit ? decodeURIComponent(hit.slice(1).join('=')) : null;
}

async function hashPassword(password: string, salt: string) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: PASSWORD_ITERATIONS },
    material,
    256
  );
  return bytesToBase64Url(new Uint8Array(bits));
}

async function verifyPassword(password: string, salt: string, expected: string) {
  const actual = await hashPassword(password, salt);
  if (actual.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < actual.length; i++) mismatch |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return mismatch === 0;
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken(bytes: number) {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return bytesToBase64Url(buffer);
}

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function uniqueSlug(env: Env, name: string) {
  const base = slugify(name) || 'wishlist';
  for (let i = 0; i < 8; i++) {
    const suffix = randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4) || String(Math.floor(Math.random() * 9999));
    const slug = `${base}-${suffix}`;
    const exists = await env.DB.prepare('SELECT id FROM wishlists WHERE slug = ?').bind(slug).first();
    if (!exists) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

function slugify(value: string) {
  const map: Record<string, string> = {
    а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'
  };
  const translit = value.toLowerCase().split('').map((c) => map[c] ?? c).join('');
  return translit.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 42);
}

function cleanText(value: unknown, max: number) {
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function safeImageSource(value: unknown) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';

  // Free-mode image storage: the browser compresses an uploaded image and sends
  // a raster data URL which is stored in D1. SVG is deliberately not accepted.
  if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw)) {
    return raw.length <= 600_000 ? raw : '';
  }

  return safeUrl(raw);
}

function safeUrl(value: unknown) {
  const raw = String(value ?? '').trim().slice(0, 1200);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function validTheme(value: unknown): value is Theme {
  return value === 'velvet' || value === 'champagne' || value === 'midnight' || value === 'sage';
}

function validDate(value: unknown) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function publicUser(user: UserRow) {
  return { id: user.id, email: user.email, displayName: user.display_name };
}

async function readJson<T>(request: Request): Promise<T> {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new Error('Expected JSON');
  return request.json() as Promise<T>;
}

function redirectTo(currentUrl: URL, pathname: string) {
  const target = new URL(pathname, currentUrl.origin);
  return new Response(null, {
    status: 302,
    headers: {
      'Location': target.toString(),
      'Cache-Control': 'no-store',
    },
  });
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}

function baseUrl(env: Env, request: Request) {
  if (env.APP_URL && !env.APP_URL.includes('localhost')) return env.APP_URL.replace(/\/$/, '');
  return new URL(request.url).origin;
}

async function sendReservationEmail(env: Env, data: {
  email: string;
  guestName: string;
  celebrant: string;
  giftTitle: string;
  shopUrl: string;
  priceText: string;
  cancelUrl: string;
}) {
  if (!env.RESEND_API_KEY) return;
  const from = env.RESEND_FROM || 'VelvetWish <onboarding@resend.dev>';
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:32px;color:#241c21">
      <div style="font-size:13px;letter-spacing:.16em;text-transform:uppercase;color:#8d6a7c">VelvetWish</div>
      <h1 style="font-size:30px;line-height:1.15">Подарок закреплён за вами ✨</h1>
      <p>${escapeHtml(data.guestName)}, вы выбрали подарок для ${escapeHtml(data.celebrant)}:</p>
      <div style="padding:20px;border-radius:18px;background:#f6eff2;margin:20px 0">
        <strong style="font-size:20px">${escapeHtml(data.giftTitle)}</strong>
        ${data.priceText ? `<div style="margin-top:8px;color:#745966">${escapeHtml(data.priceText)}</div>` : ''}
      </div>
      ${data.shopUrl ? `<p><a href="${escapeAttr(data.shopUrl)}">Посмотреть, где купить →</a></p>` : ''}
      <p style="color:#745966">Если планы изменятся, бронь можно снять — подарок снова появится у друзей.</p>
      <p><a href="${escapeAttr(data.cancelUrl)}">Управлять бронью</a></p>
    </div>`;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [data.email], subject: `Ваш подарок для ${data.celebrant}`, html }),
  });
  if (!response.ok) throw new Error(`Resend ${response.status}: ${await response.text()}`);
}

async function telegramApi<T = any>(env: Env, method: string, payload: Record<string, unknown> = {}): Promise<T> {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error('Telegram bot token is missing');
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  let data: any = null;
  try { data = JSON.parse(text); } catch { /* Telegram should return JSON */ }
  if (!response.ok || !data?.ok) {
    const description = data?.description || text || `HTTP ${response.status}`;
    throw new Error(`Telegram ${response.status}: ${description}`);
  }
  return data.result as T;
}

async function telegramSend(env: Env, chatId: string | number, html: string, replyMarkup?: unknown) {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text: html,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  await telegramApi(env, 'sendMessage', payload);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;' }[char] || char));
}

function escapeAttr(value: string) {
  return escapeHtml(value);
}
