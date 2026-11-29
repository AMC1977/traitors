'use client';

import { useEffect, useState } from 'react';
import type { JuryPanel as JuryData } from '@/lib/types';
import type { Act } from './PlayerApp';
import styles from './play.module.css';

/** Banished players: role, jury status and suspect picks (up to maxPicks). */
export function JuryPanel({ jury, act }: { jury: JuryData; act: Act }) {
  const serverKey = jury.myPicks.join(',');
  const [picks, setPicks] = useState<string[]>(jury.myPicks);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!sending) setPicks(serverKey ? serverKey.split(',') : []);
  }, [serverKey, sending]);

  const toggle = async (id: string) => {
    if (!jury.canPick || sending) return;
    const next = picks.includes(id) ? picks.filter((p) => p !== id) : [...picks, id];
    if (next.length > jury.maxPicks) return;
    setPicks(next);
    setSending(true);
    const ok = await act({ type: 'jury_picks', suspectIds: next });
    setSending(false);
    if (!ok) setPicks(jury.myPicks);
  };

  const names = jury.candidates.filter((c) => picks.includes(c.id)).map((c) => c.name);
  const full = picks.length >= jury.maxPicks;

  return (
    <section className={styles.jury} aria-label="Jury">
      <div>
        <p className={styles.kicker}>Banished at round table {jury.banishedAtTable}</p>
        <h2 className={styles.big} style={{ fontSize: 24 }}>
          You are now on the jury
        </h2>
        <p className={styles.text}>{jury.myRole === 'traitor' ? 'You were a traitor.' : 'You were faithful.'}</p>
        {jury.sharesTeamResult && <p className={styles.muted}>You still share your team&apos;s result if it finishes clean.</p>}
      </div>
      {!jury.canPick ? (
        <p className={styles.text}>{names.length ? `Your picks are locked: ${names.join(', ')}.` : 'Your picks are locked. You named nobody.'}</p>
      ) : jury.maxPicks <= 0 ? (
        <p className={styles.muted}>Every traitor has been revealed. There is nobody left to pick.</p>
      ) : (
        <>
          <p className={styles.muted}>
            Tick up to {jury.maxPicks} {jury.maxPicks === 1 ? 'player' : 'players'} you think {jury.maxPicks === 1 ? 'is a traitor' : 'are traitors'}. Name
            them right to win best detective. You can change your picks until the final vote closes.
          </p>
          <div className={styles.options}>
            {jury.candidates.map((c) => {
              const on = picks.includes(c.id);
              return (
                <button
                  key={c.id}
                  className={`${styles.pick} ${on ? styles.pickOn : ''}`}
                  disabled={!on && full}
                  onClick={() => void toggle(c.id)}
                  aria-pressed={on}
                >
                  <span className={styles.box}>{on ? '✓' : ''}</span>
                  <span style={{ flex: 1 }}>{c.name}</span>
                  <span className={styles.team}>
                    <span className={styles.dot} style={{ background: c.colour }} />
                    {c.teamName}
                  </span>
                </button>
              );
            })}
          </div>
          <p className={styles.status}>
            {picks.length} of {jury.maxPicks} picked{full ? '. Untick one to choose someone else.' : '.'}
          </p>
        </>
      )}
    </section>
  );
}
