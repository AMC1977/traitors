'use client';

import { useState } from 'react';
import s from './landing.module.css';

export function Landing() {
  const [code, setCode] = useState('');
  const clean = code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
  return (
    <main className={s.page}>
      <div className={s.box}>
        <div className={s.kicker}>A party quiz of trust and treachery</div>
        <h1 className={s.title}>The Traitors</h1>
        <p className={s.lede}>Answer together. Trust carefully. Someone already knows the answers.</p>
        <form
          className={s.form}
          onSubmit={(e) => {
            e.preventDefault();
            if (clean.length === 5) window.location.href = `/play?code=${clean}`;
          }}
        >
          <input
            className={s.code}
            value={clean}
            onChange={(e) => setCode(e.target.value)}
            placeholder="CODE"
            aria-label="Join code"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            inputMode="text"
          />
          <button className={s.join} disabled={clean.length !== 5}>
            Join
          </button>
        </form>
        <p className={s.hint}>Got a private link? Just open it. The join code is on the big screen.</p>
        <div className={s.links}>
          <a className={s.link} href="/host">Host a game</a>
        </div>
        <p className={s.author}>
          Writing questions for someone else&apos;s house party? <a href="/author">Start here</a>.
        </p>
      </div>
    </main>
  );
}
