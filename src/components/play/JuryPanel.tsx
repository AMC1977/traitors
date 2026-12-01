'use client';

import { useEffect, useRef, useState } from 'react';
import type { JuryPanel as JuryData } from '@/lib/types';
import type { Act } from './PlayerApp';
import styles from './play.module.css';

/** Banished players: role, jury status and suspect picks (up to maxPicks). */
export function JuryPanel({ jury, act, house = false }: { jury: JuryData; act: Act; house?: boolean }) {
  const serverKey = jury.myPicks.join(',');
  const [picks, setPicks] = useState<string[]>(jury.myPicks);
  const [sending, setSending] = useState(false);
  const inFlight = useRef(0);
  useEffect(() => {
    if (!sending) setPicks(serverKey ? serverKey.split(',') : []);
  }, [serverKey, sending]);

  // Latest tap wins: the UI shows each change at once; the queue sends the newest list.
  const toggle = async (id: string) => {
    if (!jury.canPick) return;
    const next = picks.includes(id) ? picks.filter((p) => p !== id) : [...picks, id];
    if (next.length > jury.maxPicks) return;
    setPicks(next);
    inFlight.current++;
    setSending(true);
    await act({ type: 'jury_picks', suspectIds: next });
    inFlight.current--;
    if (inFlight.current === 0) setSending(false); // then the server's picks take over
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
        {jury.sharesTeamResult &&
          (house ? (
            <p className={styles.muted}>If the pot reaches the target and every traitor is caught, you still win.</p>
          ) : (
            <p className={styles.muted}>You still share your team&apos;s result if it finishes clean.</p>
          ))}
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
                  {!house && (
                    <span className={styles.team}>
                      <span className={styles.dot} style={{ background: c.colour }} />
                      {c.teamName}
                    </span>
                  )}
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
