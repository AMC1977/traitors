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
        <h2 className={s.modesTitle}>Two kinds of game</h2>
        <div className={s.modes}>
          <div className={s.mode}>
            <h3>Team party</h3>
            <p>A work party of 8 to 24 in teams. A games master runs it from a laptop and does not play.</p>
          </div>
          <div className={s.mode}>
            <h3>House party</h3>
            <p>5 to 8 friends or family round one table. The host plays too, from their phone.</p>
          </div>
        </div>
        <p className={s.modesNote}>Both start from the same place: Host a game.</p>
        <div className={s.links}>
          <a className={s.link} href="/host">Host a game</a>
          <a className={s.link} href="/rules">How to play</a>
        </div>
        <p className={s.author}>
          Not playing at a house party? <a href="/author">Write a sealed question set</a> for the host.
        </p>
      </div>
    </main>
  );
}
