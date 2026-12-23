import { FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Sparkles } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Brand, Field } from '../components/ui';
import { api } from '../lib/api';

type AuthMode = 'login' | 'register';

export default function Auth() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const mode: AuthMode = params.get('mode') === 'register' ? 'register' : 'login';
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ user: unknown }>('/api/me')
      .then(r => r.user && navigate('/app', { replace: true }))
      .catch(() => {});
  }, [navigate]);

  function switchMode(next: AuthMode) {
    if (next === mode) return;
    setError('');
    setShow(false);
    if (next === 'register') setParams({ mode: 'register' }, { replace: true });
    else setParams({}, { replace: true });
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    try {
      await api(mode === 'login' ? '/api/auth/login' : '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: fd.get('email'),
          password: fd.get('password'),
          displayName: fd.get('displayName'),
        }),
      });
      navigate('/app', { replace: true });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <Link to="/" className="auth-back"><ArrowLeft size={18}/> На главную</Link>
      <section className="auth-panel auth-panel--story">
        <Brand />
        <div className="auth-story">
          <span className="eyebrow eyebrow--light"><Sparkles size={15}/> Личное пространство</span>
          <h1>Самое приятное<br/>начинается с <i>«хочу».</i></h1>
          <p>Собери всё, чему действительно обрадуешься. Остальное VelvetWish организует тихо.</p>
          <div className="auth-benefits"><span>✦ без регистрации для гостей</span><span>✦ один подарок — одна бронь</span><span>✦ сюрприз остаётся сюрпризом</span></div>
        </div>
        <div className="auth-quote">“Никаких трёх одинаковых свечей. Хотя свечи мы тоже любим.”</div>
      </section>
      <section className="auth-panel auth-panel--form">
        <div className="auth-form-wrap">
          <div className="auth-form-card">
            <div className="auth-form-badge">Для хозяйки wishlist</div>
            <div className="auth-tabs" role="tablist" aria-label="Авторизация">
              <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => switchMode('login')}>Войти</button>
              <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => switchMode('register')}>Создать аккаунт</button>
            </div>
            <div className="auth-title">
              <h2>{mode === 'login' ? 'С возвращением' : 'Создадим твой wishlist'}</h2>
              <p>{mode === 'login' ? 'Твои желания уже ждут. Зайди в кабинет и продолжай собирать список.' : 'Пара деталей — и можно наполнять список.'}</p>
            </div>
            <form key={mode} onSubmit={submit} className="form-stack">
              {mode === 'register' && <Field label="Как тебя зовут"><input name="displayName" required minLength={2} maxLength={60} placeholder="Лиза" autoComplete="name" /></Field>}
              <Field label="Email"><input name="email" type="email" required placeholder="you@example.com" autoComplete="email" /></Field>
              <Field label="Пароль" hint={mode === 'register' ? 'Минимум 8 символов' : undefined}>
                <div className="input-with-action">
                  <input name="password" type={show ? 'text' : 'password'} required minLength={8} placeholder="••••••••" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
                  <button type="button" onClick={() => setShow(v => !v)} aria-label={show ? 'Скрыть пароль' : 'Показать пароль'}>{show ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
                </div>
              </Field>
              {error && <div className="form-error" role="alert">{error}</div>}
              <button className="btn btn--accent btn--full btn--lg" disabled={busy}>{busy ? 'Секунду…' : mode === 'login' ? <>Войти <ArrowRight size={18}/></> : <>Начать <ArrowRight size={18}/></>}</button>
            </form>
          </div>
          <div className="auth-footnote">by <a href="https://t.me/endorphinchik18" target="_blank" rel="noreferrer">Elisabeth Stepura</a></div>
        </div>
      </section>
    </main>
  );
}
