import { FormEvent, useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, Gift, LogOut, Plus, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Brand, Field, Loader, Modal, PageMessage } from '../components/ui';
import { api, prettyDate } from '../lib/api';
import type { Theme, User, WishlistSummary } from '../types';

export default function Dashboard() {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [lists, setLists] = useState<WishlistSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState('');
  const [createError, setCreateError] = useState('');

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    setPageError('');
    try {
      const me = await api<{ user: User | null }>('/api/me');
      if (!me.user) {
        navigate('/auth', { replace: true });
        return;
      }
      setUser(me.user);
    } catch (e: any) {
      if (e?.status === 401) {
        navigate('/auth', { replace: true });
        return;
      }
      setPageError(e?.message || 'Не получилось проверить сессию. Попробуй ещё раз.');
      setLoading(false);
      return;
    }

    try {
      const data = await api<{ wishlists: WishlistSummary[] }>('/api/wishlists');
      setLists(data.wishlists);
    } catch (e: any) {
      setPageError(e?.message || 'Не получилось загрузить wishlist.');
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    try {
      await api('/api/auth/logout', { method: 'POST' });
      navigate('/', { replace: true });
    } catch (e: any) {
      setPageError(e?.message || 'Не получилось выйти из аккаунта.');
    }
  }

  function openCreate() {
    setCreateError('');
    setCreateOpen(true);
  }

  async function createList(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setCreateError('');
    const fd = new FormData(e.currentTarget);
    try {
      const data = await api<{ id: number }>('/api/wishlists', {
        method:'POST',
        body: JSON.stringify({
          celebrantName:fd.get('celebrantName'),
          title:fd.get('title'),
          intro:fd.get('intro'),
          eventDate:fd.get('eventDate') || undefined,
          theme:fd.get('theme') as Theme,
        }),
      });
      navigate(`/app/w/${data.id}`);
    } catch(e:any) {
      setCreateError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="app-loading"><Loader /></div>;

  return (
    <main className="dashboard-page">
      <header className="app-header shell-wide"><Brand/><div className="app-header__right"><span className="hello">Привет, {user?.displayName}</span><button className="icon-btn" onClick={logout} title="Выйти" aria-label="Выйти"><LogOut size={18}/></button></div></header>
      <section className="dash-hero shell-wide"><div><span className="eyebrow"><Sparkles size={15}/> Твоя коллекция желаний</span><h1>Поводы для <em>радости.</em></h1><p>Создавай отдельный список для каждого праздника — день рождения, Новый год, новоселье или просто так.</p></div><button className="btn btn--accent btn--lg" onClick={openCreate}><Plus size={18}/> Новый wishlist</button></section>

      <section className="shell-wide list-section">
        {pageError ? <PageMessage title="Не получилось загрузить кабинет" text={pageError} action={<button className="btn btn--accent" onClick={load}>Попробовать ещё раз</button>} /> : lists.length === 0 ? <PageMessage title="Здесь пока очень просторно" text="Создай первый wishlist — добавь желания, опубликуй и отправь ссылку друзьям." action={<button className="btn btn--accent" onClick={openCreate}><Plus size={17}/> Создать</button>} /> :
          <div className="wishlist-grid">{lists.map((item, index) => {
            const pct = item.giftsCount ? Math.round(item.reservedCount / item.giftsCount * 100) : 0;
            return <button key={item.id} className={`wishlist-tile theme-${item.theme}`} onClick={() => navigate(`/app/w/${item.id}`)}>
              <div className="wishlist-tile__num">{String(index + 1).padStart(2, '0')}</div><div className="wishlist-tile__status">{item.published ? '● опубликован' : 'черновик'}</div>
              <div className="wishlist-tile__body"><small>{item.eventDate ? prettyDate(item.eventDate) : 'без даты'}</small><h2>{item.title}</h2><p>для {item.celebrantName}</p></div>
              <div className="wishlist-tile__progress"><div><span><Gift size={15}/> {item.giftsCount} желаний</span><span>{item.surpriseMode ? `${item.reservedCount} выбрано` : `${pct}% разобрано`}</span></div><div className="progress"><i style={{width:`${pct}%`}}/></div></div>
              <span className="wishlist-tile__arrow"><ArrowRight size={19}/></span>
            </button>;
          })}</div>}
      </section>

      <Modal open={createOpen} onClose={() => !busy && setCreateOpen(false)}>
        <div className="modal-head"><span className="modal-kicker">Новый повод</span><h2>Создать wishlist</h2><p>Оформление можно поменять в любой момент.</p></div>
        <form className="form-stack" onSubmit={createList}>
          <Field label="Для кого"><input name="celebrantName" required minLength={2} maxLength={60} placeholder="Ксения" /></Field>
          <Field label="Название"><input name="title" required minLength={2} maxLength={100} placeholder="Мой день рождения ✦" /></Field>
          <Field label="Короткое послание"><textarea name="intro" rows={3} maxLength={400} placeholder="Здесь всё, чему я буду очень рада…" /></Field>
          <div className="form-row"><Field label="Дата"><div className="input-icon"><CalendarDays size={17}/><input name="eventDate" type="date" /></div></Field><Field label="Настроение"><select name="theme" defaultValue="velvet"><option value="velvet">Velvet berry</option><option value="champagne">Champagne</option><option value="midnight">Midnight</option><option value="sage">Soft sage</option></select></Field></div>
          {createError && <div className="form-error" role="alert">{createError}</div>}
          <button disabled={busy} className="btn btn--accent btn--full btn--lg">{busy ? 'Создаём…' : <>Создать wishlist <ArrowRight size={17}/></>}</button>
        </form>
      </Modal>
    </main>
  );
}
