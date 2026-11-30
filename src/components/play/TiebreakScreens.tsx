'use client';

import { useRef, useState } from 'react';
import type { PlayerScreen } from '@/lib/types';
import type { Act } from './PlayerApp';
import { Centre } from './Simple';
import { formatNumber, parseGuess } from './guess';
import styles from './play.module.css';

type TQ = Extract<PlayerScreen, { type: 'tiebreakQuestion' }>;
type TR = Extract<PlayerScreen, { type: 'tiebreakReveal' }>;

function withUnit(n: number, unit: string | null): string {
  return unit ? `${formatNumber(n, unit)} ${unit}` : formatNumber(n, unit);
}

/** TIEBREAK_QUESTION. Tied parties type a number; everyone else watches. */
export function TiebreakQuestionScreen({ t, act }: { t: TQ; act: Act }) {
  const [text, setText] = useState(t.myGuess != null ? formatNumber(t.myGuess, t.unit) : '');
  const [sending, setSending] = useState(false);
  const inFlight = useRef(0);
  const value = parseGuess(text);

  if (!t.inParty) {
    return (
      <Centre kicker="Tie-break" title="Tie-break! Watch the big screen">
        <p className={styles.question} style={{ textAlign: 'center' }}>
          {t.text}
        </p>
      </Centre>
    );
  }

  const submit = async () => {
    if (value == null || !t.canGuess) return;
    inFlight.current++;
    setSending(true);
    await act({ type: 'tiebreak_guess', value });
    if (--inFlight.current === 0) setSending(false);
  };

  let status: string;
  if (!t.canGuess) status = t.myGuess != null ? `Time is up. Your guess: ${withUnit(t.myGuess, t.unit)}.` : 'Time is up. No guess was locked in.';
  else if (sending) status = 'Sending…';
  else if (t.myGuess != null) status = `Locked in: ${withUnit(t.myGuess, t.unit)}. You can change it until time runs out.`;
  else if (text && value == null) status = 'Type a number, for example 1,200.';
  else status = 'Closest guess wins first place.';

  return (
    <form
      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className={styles.kicker}>Tie-break{t.partyLabel ? ` · guessing for ${t.partyLabel}` : ''}</p>
      <p className={styles.question}>{t.text}</p>
      <input
        className={styles.guessInput}
        inputMode="decimal"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        placeholder={t.unit ? `Your guess (${t.unit})` : 'Your guess'}
        aria-label="Your guess"
        value={text}
        disabled={!t.canGuess}
        onChange={(e) => setText(e.target.value.slice(0, 24))}
      />
      <button className={styles.primary} type="submit" disabled={!t.canGuess || value == null || (!sending && value === t.myGuess)}>
        {t.myGuess != null && value !== t.myGuess ? 'Change my guess' : 'Lock in'}
      </button>
      <p className={styles.status} aria-live="polite">
        {status}
      </p>
    </form>
  );
}

/** TIEBREAK_REVEAL. Parties appear one by one; the answer and winners when the screen gets there. */
export function TiebreakRevealScreen({ t }: { t: TR }) {
  const shown = t.parties.filter((p) => p.shown);
  let outcome: string | null = null;
  if (t.youWon === true) outcome = 'You win the tie-break';
  else if (t.youWon === false) outcome = 'Not this time';
  const winners = t.winnerLabels && t.winnerLabels.length > 0 ? `Closest: ${t.winnerLabels.join(' and ')}.` : null;
  return (
    <>
      <div className={styles.center} style={{ flex: 'none', padding: '8px 0' }}>
        <p className={styles.kicker}>Tie-break</p>
        <h1 className={styles.big}>{outcome ?? 'Look at the big screen'}</h1>
        {winners && <p className={styles.text}>{winners}</p>}
      </div>
      <p className={styles.question}>{t.text}</p>
      {t.answer != null && (
        <div className={`${styles.card} ${styles.cardAccent}`} style={{ textAlign: 'center' }}>
          <p className={styles.kicker}>The answer</p>
          <p className={styles.huge} style={{ fontSize: 44 }}>
            {withUnit(t.answer, t.unit)}
          </p>
        </div>
      )}
      {shown.length > 0 && (
        <ul className={styles.list}>
          {shown.map((p) => (
            <li key={p.key} className={styles.row}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className={styles.dot} style={{ background: p.colour }} />
                {p.label}
              </span>
              <span style={{ textAlign: 'right' }}>
                <span className={styles.rowValue}>{p.guess != null ? withUnit(p.guess, t.unit) : 'No guess'}</span>
                {p.distance != null && (
                  <>
                    <br />
                    <span className={`${styles.muted} ${styles.small}`}>off by {formatNumber(p.distance, t.unit, false)}</span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
