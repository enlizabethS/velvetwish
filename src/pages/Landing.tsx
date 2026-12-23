import { ArrowRight, Check, Gift, Heart, LockKeyhole, PartyPopper, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Brand } from '../components/ui';

export default function Landing() {
  return (
    <main className="landing">
      <nav className="landing-nav shell">
        <Brand />
        <div className="landing-nav__actions">
          <Link className="btn btn--ghost" to="/auth">Войти</Link>
          <Link className="btn btn--light" to="/auth?mode=register">Создать wishlist</Link>
        </div>
      </nav>

      <section className="hero shell">
        <div className="hero__copy">
          <div className="eyebrow"><Sparkles size={15}/> Подарки без дублей и неловких вопросов</div>
          <h1>Желания, которые<br/><em>находят своих людей.</em></h1>
          <p className="hero__lead">Создай красивый список желаний, отправь одну ссылку друзьям — а они тихо разберут подарки между собой.</p>
          <div className="hero__actions">
            <Link className="btn btn--accent btn--lg" to="/auth?mode=register">Создать свой список <ArrowRight size={18}/></Link>
            <a className="text-link" href="#how">Как это работает</a>
          </div>
          <div className="hero__trust"><span><Check size={15}/> Без регистрации для гостей</span><span><LockKeyhole size={15}/> Один подарок — одна бронь</span></div>
        </div>

        <div className="hero-art" aria-hidden="true">
          <div className="hero-art__halo" />
          <div className="floating-note note-1">✦ кто-то уже выбрал</div>
          <div className="floating-note note-2">для тебя ♡</div>
          <div className="phone-card">
            <div className="phone-card__top"><span>29 · 11 · 2026</span><span>✦</span></div>
            <div className="phone-card__title">Лизин<br/><i>wishlist</i></div>
            <div className="phone-card__gift phone-card__gift--hero">
              <div className="mock-image mock-image--one"><span>☕</span></div>
              <div><b>Кофемашина</b><small>очень-очень хочу</small></div>
              <span className="mock-pill">мечта</span>
            </div>
            <div className="phone-card__row">
              <div className="phone-card__gift"><div className="mock-image mock-image--two"><span>🎧</span></div><div><b>Наушники</b><small>для музыки</small></div></div>
              <div className="phone-card__gift phone-card__gift--reserved"><div className="mock-image mock-image--three"><span>📚</span></div><div><b>Альбом</b><small>уже выбрано</small></div></div>
            </div>
          </div>
        </div>
      </section>

      <section id="how" className="how shell section">
        <div className="section-heading"><span className="eyebrow">Как это работает</span><h2>Никаких таблиц в чатах.<br/>Три простых шага.</h2></div>
        <div className="steps">
          <article><span className="step-no">01</span><div className="step-icon"><Heart/></div><h3>Собери желания</h3><p>Фото, ссылка на магазин, цена, комментарий и насколько сильно ты этого хочешь.</p></article>
          <article><span className="step-no">02</span><div className="step-icon"><PartyPopper/></div><h3>Отправь одну ссылку</h3><p>Гостям не нужен аккаунт. Они видят красивую страницу и выбирают подарок.</p></article>
          <article><span className="step-no">03</span><div className="step-icon"><Gift/></div><h3>Пусть магия случится</h3><p>Выбранное блокируется для остальных. А сюрприз-режим не расскажет тебе лишнего.</p></article>
        </div>
      </section>

      <section className="feature-band">
        <div className="shell feature-band__inner">
          <div><span className="eyebrow eyebrow--light">Сюрприз остаётся сюрпризом</span><h2>Ты знаешь, что список работает.<br/><em>Но не знаешь — как именно.</em></h2></div>
          <div className="surprise-card"><div className="surprise-card__head"><span>Твой wishlist</span><span className="dot-live">опубликован</span></div><div className="surprise-stat"><b>12</b><span>желаний</span></div><div className="surprise-stat"><b>7</b><span>уже нашли дарителя</span></div><div className="blurred-line"/><div className="blurred-line blurred-line--short"/><p><LockKeyhole size={15}/> Детали скрыты до дня рождения</p></div>
        </div>
      </section>

      <section className="cta shell section">
        <div className="cta__spark">✦</div><p>Твой следующий праздник</p><h2>Пусть подарки будут<br/><em>именно теми.</em></h2><Link className="btn btn--accent btn--lg" to="/auth?mode=register">Создать VelvetWish <ArrowRight size={18}/></Link>
      </section>
      <footer className="footer shell"><Brand compact/><span>Сделано для хороших поводов.</span><span><a className="credit-link" href="https://t.me/endorphinchik18" target="_blank" rel="noreferrer">by Elisabeth Stepura</a></span></footer>
    </main>
  );
}
