import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Clock3, ExternalLink, Gift, Send, Trash2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Brand, Loader, PageMessage } from '../components/ui';
import { api } from '../lib/api';

interface Reservation {
  guestName:string;
  giftTitle:string;
  giftDescription:string;
  shopUrl:string;
  priceText:string;
  celebrantName:string;
  wishlistSlug:string;
  createdAt:string;
  telegramUsername:string;
  telegramConfirmed:boolean;
  telegramMessageSent:boolean;
  telegramDeliveryError:string;
  telegramDeepLink:string | null;
  expiresAt:string | null;
}

export default function ReservationPage() {
  const { token } = useParams();
  const [item,setItem]=useState<Reservation|null>(null);
  const [loading,setLoading]=useState(true);
  const [gone,setGone]=useState(false);
  const [error,setError]=useState('');

  async function load() {
    try {
      const result = await api<{reservation:Reservation}>(`/api/reservations/${token}`);
      setItem(result.reservation);
      setError('');
    } catch(e:any) {
      setItem(null);
      setError(e.message);
    } finally { setLoading(false); }
  }

  useEffect(()=>{ load(); },[token]);
  useEffect(() => {
    if (!item || (item.telegramConfirmed && item.telegramMessageSent)) return;
    const timer = window.setInterval(load, 2200);
    return () => window.clearInterval(timer);
  }, [item?.telegramConfirmed, token]);

  async function cancel(){
    if(!confirm('Отменить бронь? Подарок снова станет доступен всем гостям.')) return;
    await api(`/api/reservations/${token}`,{method:'DELETE'});
    setGone(true);
  }

  if(loading)return <div className="app-loading"><Loader/></div>;
  if(gone)return <main className="reservation-page"><Brand/><PageMessage title="Бронь отменена" text="Подарок снова появился в общем wishlist." action={item && <Link className="btn btn--accent" to={`/w/${item.wishlistSlug}`}><ArrowLeft size={16}/> Вернуться к списку</Link>}/></main>;
  if(!item)return <main className="reservation-page"><Brand/><PageMessage title="Бронь не найдена" text={error || 'Возможно, она уже была отменена или время подтверждения истекло.'}/></main>;

  if (!item.telegramConfirmed) {
    return <main className="reservation-page"><Brand/><section className="reservation-card reservation-card--pending">
      <div className="success-seal success-seal--telegram"><Clock3 size={27}/></div>
      <span className="modal-kicker">Нужно подтверждение</span>
      <h1>{item.giftTitle}</h1>
      <p>Подарок временно закреплён за <b>@{item.telegramUsername}</b>. Открой бота VelvetWish и нажми Start, чтобы завершить бронь.</p>
      {item.telegramDeepLink && <a className="btn btn--telegram btn--full btn--lg" href={item.telegramDeepLink} target="_blank" rel="noreferrer"><Send size={18}/> Подтвердить в Telegram</a>}
      <div className="telegram-wait"><Clock3 size={15}/><span>Страница автоматически проверяет подтверждение. Если кнопки Start в Telegram нет — отправь боту /start вручную.</span></div>
      <button className="danger-link" onClick={cancel}><Trash2 size={15}/> Отменить бронь</button>
      <Link className="manage-link" to={`/w/${item.wishlistSlug}`}>← Вернуться к wishlist</Link>
    </section></main>;
  }

  return <main className="reservation-page"><Brand/><section className="reservation-card">
    <div className="success-seal"><Check size={28}/></div><span className="modal-kicker">Бронь подтверждена</span><h1>{item.giftTitle}</h1>
    <p>Подарок для <b>{item.celebrantName}</b> закреплён за тобой. {item.telegramMessageSent ? 'VelvetWish отправил детали в Telegram.' : 'Бронь подтверждена, но сообщение ещё ждёт доставки.'}</p>
    {!item.telegramMessageSent && <div className="telegram-delivery-note"><Clock3 size={15}/><span>{item.telegramDeliveryError ? 'Первая отправка в Telegram не удалась. Открой бота и отправь /start — VelvetWish повторит доставку.' : 'Проверяем доставку сообщения…'}</span></div>}
    {!item.telegramMessageSent && item.telegramDeepLink && <a className="btn btn--telegram btn--full" href={item.telegramDeepLink} target="_blank" rel="noreferrer"><Send size={17}/> Открыть VelvetWish в Telegram</a>}
    <div className="reservation-card__gift"><Gift/><div><small>Подарок</small><b>{item.giftTitle}</b>{item.priceText&&<span>{item.priceText}</span>}</div></div>
    {item.shopUrl&&<a className="btn btn--soft btn--full" href={item.shopUrl} target="_blank" rel="noreferrer">Посмотреть, где купить <ExternalLink size={16}/></a>}
    <button className="danger-link" onClick={cancel}><Trash2 size={15}/> Я передумала — освободить подарок</button>
    <Link className="manage-link" to={`/w/${item.wishlistSlug}`}>← Вернуться к wishlist</Link>
  </section></main>;
}