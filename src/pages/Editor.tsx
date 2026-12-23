import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, CheckCircle2, Clock3, Copy, ExternalLink, Gift as GiftIcon, Link2, MoreHorizontal, Pencil, Plus, RefreshCw, Send, Share2, Sparkles, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Brand, Field, Loader, Modal, PageMessage } from '../components/ui';
import { api, publicUrl } from '../lib/api';
import type { Gift, Priority, Theme, Visibility, WishlistDetail } from '../types';

const priorityLabel: Record<Priority, string> = { dream: 'Мечта', love: 'Очень хочу', nice: 'Буду рада' };

type TelegramStatus = {
  configured: boolean;
  ready: boolean;
  expectedUrl?: string;
  expectedUsername?: string;
  error?: string;
  bot?: { ok: boolean; username: string; name: string };
  webhook?: { ok: boolean; url: string; pendingUpdateCount: number; lastErrorMessage: string };
};


const MAX_SOURCE_IMAGE_BYTES = 10 * 1024 * 1024;
const TARGET_IMAGE_BYTES = 240 * 1024;

async function compressGiftImage(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
    throw new Error('Поддерживаются JPG, PNG, WEBP и AVIF.');
  }
  if (file.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error('Исходное фото должно быть меньше 10 МБ.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Не получилось прочитать изображение.'));
      img.src = objectUrl;
    });

    let scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
    let quality = 0.82;
    let lastBlob: Blob | null = null;

    for (let attempt = 0; attempt < 8; attempt++) {
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Браузер не смог подготовить фото.');
      ctx.drawImage(image, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
      if (!blob) throw new Error('Не получилось сжать изображение.');
      lastBlob = blob;
      if (blob.size <= TARGET_IMAGE_BYTES) break;

      if (quality > 0.58) quality -= 0.08;
      else scale *= 0.82;
    }

    if (!lastBlob) throw new Error('Не получилось обработать изображение.');
    if (lastBlob.size > 330 * 1024) throw new Error('Фото слишком сложное для бесплатного режима. Попробуй другое изображение или уменьши его размер.');

    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Не получилось подготовить изображение.'));
      reader.readAsDataURL(lastBlob!);
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function Editor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<WishlistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [giftModal, setGiftModal] = useState<Gift | 'new' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [telegramStatus, setTelegramStatus] = useState<TelegramStatus | null>(null);
  const [telegramBusy, setTelegramBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteError, setDeleteError] = useState('');

  const load = useCallback(async () => {
    try { setData(await api<WishlistDetail>(`/api/wishlists/${id}`)); }
    catch (e: any) { if (e.status === 401) navigate('/auth'); else setError(e.message); }
    finally { setLoading(false); }
  }, [id, navigate]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!settingsOpen) return;
    let cancelled = false;
    setTelegramBusy(true);
    api<TelegramStatus>('/api/telegram/status')
      .then(status => { if (!cancelled) setTelegramStatus(status); })
      .catch((e:any) => { if (!cancelled) setTelegramStatus({ configured:false, ready:false, error:e.message }); })
      .finally(() => { if (!cancelled) setTelegramBusy(false); });
    return () => { cancelled = true; };
  }, [settingsOpen]);

  async function saveGift(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError(''); const fd = new FormData(e.currentTarget);
    let imageUrl = String(fd.get('existingImageUrl') || '');
    const imageFile = fd.get('imageFile');
    try {
      if (imageFile instanceof File && imageFile.size > 0) {
        imageUrl = await compressGiftImage(imageFile);
      }
      const body = { title:fd.get('title'), description:fd.get('description'), imageUrl, shopUrl:fd.get('shopUrl'), priceText:fd.get('priceText'), priority:fd.get('priority') };
      if (giftModal === 'new') await api(`/api/wishlists/${id}/gifts`, { method:'POST', body:JSON.stringify(body) });
      else if (giftModal) await api(`/api/gifts/${giftModal.id}`, { method:'PATCH', body:JSON.stringify(body) });
      setGiftModal(null); await load(); toast(giftModal === 'new' ? 'Желание добавлено ✦' : 'Изменения сохранены');
    } catch(e:any) { setError(e.message); } finally { setBusy(false); }
  }
  async function deleteGift(gift: Gift) {
    if (!confirm(`Удалить «${gift.title}» из списка?`)) return;
    try { await api(`/api/gifts/${gift.id}`, { method:'DELETE' }); await load(); toast('Подарок убран из списка'); }
    catch (e: any) { toast(e.message || 'Не получилось удалить подарок'); }
  }
  async function saveSettings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); const fd = new FormData(e.currentTarget);
    try {
      await api(`/api/wishlists/${id}`, { method:'PATCH', body:JSON.stringify({ celebrantName:fd.get('celebrantName'), title:fd.get('title'), intro:fd.get('intro'), eventDate:fd.get('eventDate') || null, theme:fd.get('theme') as Theme, reservationVisibility:fd.get('reservationVisibility') as Visibility, surpriseMode:fd.get('surpriseMode') === 'on' }) });
      setSettingsOpen(false); await load(); toast('Настройки сохранены');
    } catch(e:any) { setError(e.message); } finally { setBusy(false); }
  }
  async function togglePublish() {
    if (!data) return; setBusy(true);
    try { await api(`/api/wishlists/${id}`, { method:'PATCH', body:JSON.stringify({ published: !data.wishlist.published }) }); await load(); toast(data.wishlist.published ? 'Вишлист снят с публикации' : 'Вишлист опубликован ✦'); }
    finally { setBusy(false); }
  }
  async function share() {
    if (!data) return; const url = publicUrl(data.wishlist.slug);
    if (navigator.share) { try { await navigator.share({ title:data.wishlist.title, text:'Мой wishlist ✨', url }); return; } catch {} }
    await navigator.clipboard.writeText(url); toast('Ссылка скопирована');
  }
  async function deleteWishlist() {
    if (!data || deleteConfirm.trim().toLowerCase() !== 'удалить') return;
    setBusy(true);
    setDeleteError('');
    try {
      await api(`/api/wishlists/${id}`, { method:'DELETE' });
      navigate('/app', { replace:true });
    } catch (e:any) {
      setDeleteError(e.message || 'Не получилось удалить wishlist.');
    } finally {
      setBusy(false);
    }
  }

  async function setupTelegram() {
    setTelegramBusy(true);
    try {
      const status = await api<TelegramStatus>('/api/telegram/setup', { method:'POST' });
      setTelegramStatus(status);
      toast(status.ready ? 'Telegram webhook подключён ✦' : (status.error || 'Telegram пока не готов'));
    } catch (e:any) {
      setTelegramStatus(current => ({ ...(current || { configured:false, ready:false }), ready:false, error:e.message }));
      toast(e.message || 'Не получилось настроить Telegram');
    } finally { setTelegramBusy(false); }
  }
  function toast(text: string) { setMessage(text); setTimeout(() => setMessage(''), 2600); }

  if (loading) return <div className="app-loading"><Loader /></div>;
  if (!data) return <PageMessage title="Не получилось открыть wishlist" text={error || 'Попробуй вернуться в кабинет.'} action={<Link className="btn btn--accent" to="/app">В кабинет</Link>} />;
  const { wishlist, gifts, reservedCount } = data;
  const telegram = data.telegram ?? { enabled:false, confirmedCount:0, messageSentCount:0, pendingCount:0 };
  const selectedGift = giftModal !== 'new' ? giftModal : null;

  return (
    <main className="editor-page">
      {message && <div className="toast"><Check size={17}/>{message}</div>}
      <header className="app-header shell-wide"><div className="app-header__left"><Link className="icon-btn" to="/app"><ArrowLeft size={19}/></Link><Brand compact/></div><div className="app-header__right"><button className="btn btn--ghost" onClick={() => { setError(''); setSettingsOpen(true); }}><MoreHorizontal size={18}/> Настройки</button>{wishlist.published && <button className="btn btn--ghost" onClick={share}><Share2 size={17}/> Поделиться</button>}<button className={`btn ${wishlist.published ? 'btn--soft' : 'btn--accent'}`} disabled={busy} onClick={togglePublish}>{wishlist.published ? 'Снять с публикации' : 'Опубликовать'}</button></div></header>

      <section className={`editor-hero theme-${wishlist.theme}`}>
        <div className="shell-wide editor-hero__inner"><div><span className="eyebrow">Редактор wishlist</span><h1>{wishlist.title}</h1><p>{wishlist.intro || `Wishlist для ${wishlist.celebrantName}`}</p><div className="editor-meta"><span>{gifts.length} желаний</span><i/> <span>{reservedCount} забронировано</span><i/><span>{telegram.messageSentCount} сообщений Telegram</span>{wishlist.surpriseMode && <><i/><span>сюрприз-режим ✦</span></>}</div></div><div className="editor-preview-link">{wishlist.published ? <><span>Публичная ссылка</span><button onClick={share}>{window.location.host}/w/{wishlist.slug}<Copy size={15}/></button><a href={`/w/${wishlist.slug}`} target="_blank" rel="noreferrer">Открыть страницу <ExternalLink size={14}/></a></> : <><span>Пока видишь только ты</span><p>Добавь подарки и опубликуй список, когда будешь готова.</p></>}</div></div>
      </section>

      <section className="shell-wide editor-content">
        <div className="editor-content__head"><div><span className="eyebrow"><Sparkles size={14}/> Желания</span><h2>Что хочется получить?</h2></div><button className="btn btn--accent" onClick={() => {setError('');setGiftModal('new')}}><Plus size={18}/> Добавить подарок</button></div>
        {gifts.length === 0 ? <PageMessage title="Пока ни одного желания" text="Начни с того самого подарка, который давно лежит в сохранённых." action={<button className="btn btn--accent" onClick={() => setGiftModal('new')}><Plus size={17}/> Добавить первое</button>} /> :
          <div className="editor-gifts">{gifts.map((gift, index) => <article key={gift.id} className="edit-gift-card">
            <div className="edit-gift-card__number">{String(index+1).padStart(2,'0')}</div>
            <div className="edit-gift-card__image">{gift.imageUrl ? <img src={gift.imageUrl} alt="" /> : <GiftIcon strokeWidth={1.3}/>}</div>
            <div className="edit-gift-card__copy"><div className="gift-priority">{priorityLabel[gift.priority]}</div><h3>{gift.title}</h3><p>{gift.description || 'Без комментария'}</p><div className="gift-meta">{gift.priceText && <span>{gift.priceText}</span>}{gift.shopUrl && <a href={gift.shopUrl} target="_blank" rel="noreferrer"><Link2 size={13}/> ссылка на магазин</a>}</div></div>
            <div className="edit-gift-card__state">
              <div className="gift-status-stack">
                {gift.reserved === true ? <span className="status status--reserved">Выбрано</span> : gift.reserved === null && wishlist.surpriseMode && reservedCount > 0 ? <span className="status status--mystery">Сюрприз</span> : <span className="status status--free">Доступно</span>}
                {gift.reserved === true && gift.telegramMessageSent && <span className="telegram-mini telegram-mini--ok"><Send size={11}/> сообщение отправлено</span>}
                {gift.reserved === true && gift.telegramConfirmed && !gift.telegramMessageSent && <span className="telegram-mini"><CheckCircle2 size={11}/> Telegram подтверждён</span>}
                {gift.reserved === true && gift.guestTelegramUsername && gift.telegramConfirmed === false && <span className="telegram-mini telegram-mini--pending"><Clock3 size={11}/> ждём Telegram</span>}
                {gift.reserved === true && gift.guestTelegramUsername && <span className="telegram-guest">{gift.guestTelegramUsername}</span>}
              </div>
              <div className="card-actions"><button className="icon-btn" onClick={() => {setError('');setGiftModal(gift)}}><Pencil size={16}/></button><button className="icon-btn icon-btn--danger" onClick={() => deleteGift(gift)}><Trash2 size={16}/></button></div>
            </div>
          </article>)}</div>}
      </section>

      <Modal open={giftModal !== null} onClose={() => setGiftModal(null)}>
        <div className="modal-head"><span className="modal-kicker">{giftModal === 'new' ? 'Новое желание' : 'Редактирование'}</span><h2>{giftModal === 'new' ? 'Добавить подарок' : selectedGift?.title}</h2><p>Ссылку и цену можно не заполнять.</p></div>
        <form className="form-stack" onSubmit={saveGift}>
          <Field label="Название"><input name="title" required defaultValue={selectedGift?.title || ''} placeholder="Marshall Major V" /></Field>
          <Field label="Почему именно это"><textarea name="description" rows={3} defaultValue={selectedGift?.description || ''} placeholder="Очень хочу для прогулок и поездок…" /></Field>
          <div className="form-row"><Field label="Цена / ориентир"><input name="priceText" defaultValue={selectedGift?.priceText || ''} placeholder="~ 149 €" /></Field><Field label="Приоритет"><select name="priority" defaultValue={selectedGift?.priority || 'love'}><option value="dream">Мечта</option><option value="love">Очень хочу</option><option value="nice">Буду рада</option></select></Field></div>
          <Field label="Ссылка, где купить"><input name="shopUrl" type="url" defaultValue={selectedGift?.shopUrl || ''} placeholder="https://…" /></Field>
          <Field label="Фото подарка" hint="JPG, PNG, WEBP или AVIF до 10 МБ. Фото автоматически сжимается — отдельное платное хранилище не нужно."><input name="imageFile" type="file" accept="image/jpeg,image/png,image/webp,image/avif" />{selectedGift?.imageUrl && <div className="current-image"><img src={selectedGift.imageUrl} alt="Текущее фото"/><span>Сейчас используется это фото</span></div>}<input type="hidden" name="existingImageUrl" value={selectedGift?.imageUrl || ''}/></Field>
          {error && <div className="form-error">{error}</div>}
          <button disabled={busy} className="btn btn--accent btn--full btn--lg">{busy ? 'Сохраняем…' : giftModal === 'new' ? 'Добавить в wishlist' : 'Сохранить'}</button>
        </form>
      </Modal>

      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)}>
        <div className="modal-head"><span className="modal-kicker">Оформление и правила</span><h2>Настройки wishlist</h2></div>
        <div className={`telegram-admin-card ${telegramStatus?.ready ? 'is-enabled' : telegram.enabled ? 'is-pending' : 'is-disabled'}`}>
          <div className="telegram-admin-card__head"><div><Send size={17}/><b>Telegram VelvetWish</b></div><span>{telegramStatus?.ready ? 'webhook online' : telegramBusy ? 'проверяем…' : telegram.enabled ? 'нужна проверка' : 'не настроен'}</span></div>
          <p>{telegramStatus?.ready ? `Бот ${telegramStatus.bot?.username || ''} принимает подтверждения. Webhook установлен правильно.` : telegramStatus?.error || (telegram.enabled ? 'Токен и username заданы, но нужно проверить webhook Telegram.' : 'Пока бот не подключён, гости не смогут бронировать подарки.')}</p>
          <div className="telegram-admin-stats">
            <div><b>{reservedCount}</b><span>забронировано</span></div>
            <div><b>{telegram.confirmedCount}</b><span>подтверждено</span></div>
            <div><b>{telegram.messageSentCount}</b><span>сообщений отправлено</span></div>
            <div><b>{telegram.pendingCount}</b><span>ждут Telegram</span></div>
          </div>
          <div className="telegram-diagnostics">
            {telegramStatus?.webhook?.lastErrorMessage && <span className="telegram-diagnostics__error">Последняя ошибка Telegram: {telegramStatus.webhook.lastErrorMessage}</span>}
            {telegramStatus?.webhook?.pendingUpdateCount ? <span>В очереди Telegram: {telegramStatus.webhook.pendingUpdateCount}</span> : null}
            <button type="button" className="btn btn--ghost" onClick={setupTelegram} disabled={telegramBusy}><RefreshCw size={14}/>{telegramStatus?.ready ? 'Переустановить webhook' : 'Подключить / починить webhook'}</button>
          </div>
        </div>
        <form className="form-stack" onSubmit={saveSettings}>
          <div className="form-row"><Field label="Для кого"><input name="celebrantName" required defaultValue={wishlist.celebrantName}/></Field><Field label="Дата"><input name="eventDate" type="date" defaultValue={wishlist.eventDate || ''}/></Field></div>
          <Field label="Название"><input name="title" required defaultValue={wishlist.title}/></Field>
          <Field label="Приветствие"><textarea name="intro" rows={3} defaultValue={wishlist.intro}/></Field>
          <div className="form-row"><Field label="Тема"><select name="theme" defaultValue={wishlist.theme}><option value="velvet">Velvet berry</option><option value="champagne">Champagne</option><option value="midnight">Midnight</option><option value="sage">Soft sage</option></select></Field><Field label="Что делать с выбранным"><select name="reservationVisibility" defaultValue={wishlist.reservationVisibility}><option value="marked">Показывать «Уже выбрано»</option><option value="hidden">Скрывать карточку</option></select></Field></div>
          <label className="switch-row"><div><b>Сюрприз-режим</b><span>Не показывать тебе, какие именно подарки забронировали и кто это сделал.</span></div><input type="checkbox" name="surpriseMode" defaultChecked={wishlist.surpriseMode}/></label>
          {error && <div className="form-error">{error}</div>}
          <button disabled={busy} className="btn btn--accent btn--full">Сохранить настройки</button>
        </form>
        <div className="danger-zone">
          <div><b>Удалить wishlist</b><span>Список, подарки и все брони будут удалены навсегда. Эту операцию нельзя отменить.</span></div>
          <button type="button" className="btn btn--danger-outline" onClick={() => { setSettingsOpen(false); setDeleteConfirm(''); setDeleteError(''); setDeleteOpen(true); }}><Trash2 size={15}/> Удалить</button>
        </div>
      </Modal>

      <Modal open={deleteOpen} onClose={() => !busy && setDeleteOpen(false)} className="delete-wishlist-modal">
        <div className="modal-head"><span className="modal-kicker">Необратимое действие</span><h2>Удалить «{wishlist.title}»?</h2><p>Исчезнет публичная ссылка, все подарки и брони гостей. Восстановить список после удаления нельзя.</p></div>
        <div className="delete-warning"><Trash2 size={19}/><span>Будет удалено: {gifts.length} подарков и {reservedCount} активных броней.</span></div>
        <Field label="Для подтверждения напиши «УДАЛИТЬ»"><input value={deleteConfirm} onChange={e => setDeleteConfirm(e.target.value)} autoFocus autoComplete="off" placeholder="УДАЛИТЬ" /></Field>
        {deleteError && <div className="form-error">{deleteError}</div>}
        <div className="delete-actions"><button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setDeleteOpen(false)}>Отмена</button><button type="button" className="btn btn--danger" disabled={busy || deleteConfirm.trim().toLowerCase() !== 'удалить'} onClick={deleteWishlist}>{busy ? 'Удаляем…' : <><Trash2 size={16}/> Удалить навсегда</>}</button></div>
      </Modal>
    </main>
  );
}
