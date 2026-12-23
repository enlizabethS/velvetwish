import { FormEvent, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Clock3, ExternalLink, Gift as GiftIcon, Heart, LockKeyhole, Send, Sparkles } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { Brand, Field, Loader, Modal, PageMessage } from '../components/ui';
import { api, prettyDate } from '../lib/api';
import type { Gift, PublicWishlist } from '../types';

type PublicData = { wishlist: PublicWishlist; gifts: Gift[] };
type ReserveResult = {
  ok: boolean;
  pendingTelegram: boolean;
  expiresInMinutes: number;
  token: string;
  cancelUrl: string;
  telegramDeepLink: string;
  telegramUsername: string;
  telegramConfirmed?: boolean;
  telegramMessageSent?: boolean;
  telegramDeliveryError?: string;
  gift: { title:string; description:string; shopUrl:string; priceText:string } | null;
};
type ReservationStatus = {
  telegramConfirmed: boolean;
  telegramMessageSent: boolean;
  telegramDeliveryError: string;
};

export default function PublicWishlistPage() {
  const { slug } = useParams();
  const [data, setData] = useState<PublicData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Gift | null>(null);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<ReserveResult | null>(null);
  const [filter, setFilter] = useState<'all'|'free'>('all');

  async function load() {
    try { setData(await api<PublicData>(`/api/public/${encodeURIComponent(slug || '')}`)); }
    catch(e:any) { setError(e.message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [slug]);

  useEffect(() => {
    if (!success?.token || (success.telegramConfirmed && success.telegramMessageSent)) return;
    let stopped = false;
    const check = async () => {
      try {
        const result = await api<{reservation: ReservationStatus}>(`/api/reservations/${success.token}`);
        if (stopped) return;
        if (result.reservation.telegramConfirmed) {
          setSuccess(current => current ? {
            ...current,
            telegramConfirmed: true,
            telegramMessageSent: result.reservation.telegramMessageSent,
            telegramDeliveryError: result.reservation.telegramDeliveryError,
          } : current);
          if (result.reservation.telegramMessageSent) await load();
        }
      } catch (e:any) {
        if (!stopped && e.status === 404) {
          setSuccess(null);
          setError('Время подтверждения в Telegram истекло. Выбери подарок ещё раз.');
          await load();
        }
      }
    };
    check();
    const timer = window.setInterval(check, 1800);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [success?.token, success?.telegramConfirmed]);

  const visible = useMemo(() => data?.gifts.filter(g => filter === 'all' || !g.reserved) || [], [data, filter]);

  async function reserve(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true); setError('');
    const fd = new FormData(e.currentTarget);
    try {
      const result = await api<ReserveResult>(`/api/public/${encodeURIComponent(slug || '')}/gifts/${selected.id}/reserve`, {
        method:'POST',
        body:JSON.stringify({
          guestName:fd.get('guestName'),
          guestTelegram:fd.get('guestTelegram'),
          guestEmail:fd.get('guestEmail'),
        })
      });
      setSuccess(result);
      setSelected(null);
      await load();
    } catch(e:any) {
      setError(e.message);
      if (e.status === 409) await load();
    } finally { setBusy(false); }
  }

  if (loading) return <div className="public-loading"><Loader label="Открываем wishlist…"/></div>;
  if (!data) return <main className="public-error"><PageMessage title="Здесь пока тихо" text={error || 'Этот wishlist недоступен.'} /></main>;
  const { wishlist } = data;
  const telegramReady = wishlist.telegramEnabled !== false;

  return (
    <main className={`public-page theme-${wishlist.theme}`}>
      <nav className="public-nav shell"><Brand compact/><span className="public-nav__note"><LockKeyhole size={14}/> Выбор останется между нами</span></nav>
      <header className="public-hero shell">
        <div className="public-hero__ornament">✦</div><span className="public-date">{wishlist.eventDate ? prettyDate(wishlist.eventDate) : 'wishlist'}</span><h1>{wishlist.title}</h1><p className="public-for">для <i>{wishlist.celebrantName}</i></p><p className="public-intro">{wishlist.intro || 'Здесь собрано всё, чему я правда буду рада. Спасибо, что заглянули ♡'}</p>
        <div className="public-how"><span><b>1</b> Выбери подарок</span><i/><span><b>2</b> Подтверди в Telegram</span><i/><span><b>3</b> Получи детали от VelvetWish</span></div>
        {!telegramReady && <div className="telegram-warning">Telegram-бот VelvetWish пока не подключён, поэтому бронирование временно недоступно.</div>}
      </header>

      <section className="public-gifts shell">
        <div className="public-gifts__head"><div><span className="eyebrow"><Sparkles size={14}/> Список желаний</span><h2>Выбирай то, что отзывается.</h2></div><div className="filter-tabs"><button className={filter==='all'?'active':''} onClick={()=>setFilter('all')}>Все</button><button className={filter==='free'?'active':''} onClick={()=>setFilter('free')}>Свободные</button></div></div>
        {visible.length === 0 ? <div className="all-picked"><div>♡</div><h3>Кажется, всё уже разобрали</h3><p>Вот это друзья. Вот это организация.</p></div> :
        <div className="gift-grid">{visible.map((gift, index) => <article key={gift.id} className={`public-gift ${gift.reserved ? 'public-gift--reserved' : ''}`}>
          <div className="public-gift__visual">{gift.imageUrl ? <img src={gift.imageUrl} alt={gift.title} loading="lazy"/> : <div className={`gift-placeholder placeholder-${(index%4)+1}`}><GiftIcon size={42} strokeWidth={1.1}/><span>VELVET WISH</span></div>}<span className="priority-ribbon">{gift.priority === 'dream' ? '✦ мечта' : gift.priority === 'love' ? '♡ очень хочу' : 'буду рада'}</span>{gift.reserved && <div className="reserved-overlay"><Check/><b>Уже выбрано</b><span>Но у {wishlist.celebrantName} есть ещё желания</span></div>}</div>
          <div className="public-gift__body"><div className="public-gift__top"><h3>{gift.title}</h3>{gift.priceText && <span className="gift-price">{gift.priceText}</span>}</div><p>{gift.description || 'То самое желание из списка ♡'}</p>{gift.shopUrl && <a className="shop-link" href={gift.shopUrl} target="_blank" rel="noreferrer">Посмотреть пример <ExternalLink size={13}/></a>}<button className="btn btn--reserve btn--full" disabled={Boolean(gift.reserved) || !telegramReady} onClick={()=>{setError('');setSelected(gift)}}>{gift.reserved ? 'Уже выбрано' : !telegramReady ? 'Бронь временно недоступна' : <>Я подарю это <Heart size={17}/></>}</button></div>
        </article>)}</div>}
      </section>

      <footer className="public-footer shell"><div><span>Сделано с</span> ♡ <span>на VelvetWish</span></div><p>Чтобы хорошие подарки не случались дважды.</p><a className="credit-link" href="https://t.me/endorphinchik18" target="_blank" rel="noreferrer">by Elisabeth Stepura</a></footer>

      <Modal open={Boolean(selected)} onClose={()=>setSelected(null)} className="reserve-modal">
        {selected && <>
          <button className="modal-back-link" onClick={()=>setSelected(null)}><ArrowLeft size={15}/> назад к списку</button>
          <div className="reserve-preview">{selected.imageUrl ? <img src={selected.imageUrl} alt=""/> : <div className="reserve-preview__placeholder"><GiftIcon/></div>}<div><small>Ты выбираешь</small><h2>{selected.title}</h2>{selected.priceText && <span>{selected.priceText}</span>}</div></div>
          <div className="reserve-copy"><h3>Закрепить подарок за тобой?</h3><p>Telegram обязателен: после выбора VelvetWish попросит подтвердить бронь в боте и пришлёт туда всю информацию о подарке.</p></div>
          <form className="form-stack" onSubmit={reserve}>
            <Field label="Как тебя зовут"><input name="guestName" required autoFocus placeholder="Аня" /></Field>
            <Field label="Telegram — обязательно" hint="Укажи свой @username. После выбора открой бота VelvetWish и нажми Start."><input name="guestTelegram" required placeholder="@username" autoCapitalize="none" autoCorrect="off" pattern="@?[A-Za-z][A-Za-z0-9_]{4,31}" title="Telegram username: от 5 до 32 символов, латиница, цифры и _" /></Field>
            <Field label="Email — необязательно"><input name="guestEmail" type="email" placeholder="anya@example.com" /></Field>
            {error && <div className="form-error">{error}</div>}
            <button className="btn btn--accent btn--full btn--lg" disabled={busy}>{busy ? 'Закрепляем…' : <>Продолжить в Telegram <ArrowRight size={17}/></>}</button>
          </form>
        </>}
      </Modal>

      <Modal open={Boolean(success)} onClose={()=>setSuccess(null)} className="success-modal">
        {success && (success.telegramConfirmed ?
          <div className="reservation-success">
            <div className="success-seal"><Check size={28}/></div><span className="modal-kicker">Бронь подтверждена</span><h2>Готово — подарок за тобой.</h2>
            <p>{success.telegramMessageSent ? 'VelvetWish уже отправил детали и ссылки в Telegram.' : 'Бронь уже закреплена. Сообщение в Telegram ещё отправляется.'}</p>
            {!success.telegramMessageSent && <div className="telegram-delivery-note"><Clock3 size={15}/><span>{success.telegramDeliveryError ? 'Telegram не принял сообщение с первой попытки. Открой бота и отправь /start — VelvetWish повторит доставку.' : 'Ждём подтверждение доставки сообщения…'}</span></div>}
            {!success.telegramMessageSent && <a className="btn btn--telegram btn--full" href={success.telegramDeepLink} target="_blank" rel="noreferrer"><Send size={17}/> Открыть бота ещё раз</a>}
            {success.gift?.shopUrl && <a className="btn btn--soft btn--full" href={success.gift.shopUrl} target="_blank" rel="noreferrer">Открыть магазин <ExternalLink size={16}/></a>}
            <a className="manage-link" href={success.cancelUrl}>Сохранить ссылку управления бронью</a><small>По ней можно отменить выбор, если планы поменяются.</small>
          </div>
          :
          <div className="reservation-success telegram-pending">
            <div className="success-seal success-seal--telegram"><Send size={27}/></div><span className="modal-kicker">Последний шаг</span><h2>Подтверди бронь в Telegram.</h2>
            <p><b>{success.gift?.title}</b> временно закреплён за тобой на {success.expiresInMinutes} минут.</p>
            <a className="btn btn--telegram btn--full btn--lg" href={success.telegramDeepLink} target="_blank" rel="noreferrer"><Send size={18}/> Открыть бота VelvetWish</a>
            <div className="telegram-wait"><Clock3 size={15}/><span>Ждём подтверждение от {success.telegramUsername}…</span></div>
            <small>В боте нажми Start. Если Telegram открыл старый диалог без кнопки Start — просто отправь <b>/start</b>. VelvetWish найдёт ожидающую бронь по твоему @username.</small>
          </div>
        )}
      </Modal>
    </main>
  );
}