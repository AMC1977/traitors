'use client';

import { useState } from 'react';
import type { PlayerScreen, SplitStealChoice, SplitStealOutcome } from '@/lib/types';
import type { Act } from './PlayerApp';
import { Centre } from './Simple';
import styles from './play.module.css';

type Talk = Extract<PlayerScreen, { type: 'splitStealTalk' }>;
type Choose = Extract<PlayerScreen, { type: 'splitStealChoose' }>;
type Reveal = Extract<PlayerScreen, { type: 'splitStealReveal' }>;

const WORD: Record<SplitStealChoice, string> = { split: 'SPLIT', steal: 'STEAL' };

const OUTCOME: Record<SplitStealOutcome, string> = {
  all_split: 'Everyone split. The jackpot is shared.',
  one_steals: 'One stole, so the stealer takes the lot.',
  splitter_takes: 'More than one stole, so the splitter takes the jackpot.',
  all_steal: 'Everyone stole. Nobody gets the jackpot.',
};

function Dot({ colour }: { colour: string }) {
  return <span className={styles.dot} style={{ background: colour }} />;
}

/** SPLITSTEAL_TALK. */
export function SplitStealTalkScreen({ t }: { t: Talk }) {
  if (!t.inParty) {
    return (
      <Centre kicker="Split or steal" title="Watch the big screen" lines={[`First place is tied. ${t.jackpot} points are at stake.`]} />
    );
  }
  const others = t.parties.filter((p) => p.key !== t.partyKey);
  return (
    <>
      <div className={styles.center} style={{ flex: 'none', padding: '8px 0' }}>
        <p className={styles.kicker}>Split or steal</p>
        <h1 className={styles.big}>It&apos;s a tie. You&apos;re in the showdown.</h1>
        <p className={styles.kicker} style={{ marginTop: 8 }}>
          Jackpot
        </p>
        <p className={styles.huge}>{t.jackpot}</p>
      </div>
      {others.length > 0 && (
        <div>
          <p className={styles.kicker} style={{ marginBottom: 8 }}>
            Up against
          </p>
          <ul className={styles.list}>
            {others.map((p) => (
              <li key={p.key} className={styles.row}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Dot colour={p.colour} />
                  {p.label}
                </span>
                <span className={styles.rowValue}>{p.display}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className={styles.status}>Make your case out loud. You&apos;ll choose in secret next.</p>
    </>
  );
}

/** SPLITSTEAL_CHOOSE. Same layout for a team member and a lone traitor. */
export function SplitStealChooseScreen({ c, act }: { c: Choose; act: Act }) {
  const [pending, setPending] = useState<SplitStealChoice | null>(null);
  if (!c.inParty) {
    return <Centre kicker="Split or steal" title="Watch the big screen" lines={['The tied players are choosing in secret.']} />;
  }
  const shown = pending ?? c.myChoice;
  const onTeam = c.partyKey != null && c.parties.some((p) => p.kind === 'team' && p.key === c.partyKey);
  const choose = async (choice: SplitStealChoice) => {
    if (!c.canChoose || choice === shown) return;
    setPending(choice);
    await act({ type: 'split_steal_choice', choice });
    setPending(null);
  };

  let status: string;
  if (!c.canChoose) status = c.myChoice ? `Time is up. You chose ${WORD[c.myChoice]}.` : 'Time is up. No choice counts as split.';
  else if (pending) status = 'Sending…';
  else if (c.myChoice) status = `You chose ${WORD[c.myChoice]}. You can change it until time runs out.`;
  else status = 'Tap one. Nobody can see your choice.';

  return (
    <>
      <div className={styles.center} style={{ flex: 'none', padding: '8px 0' }}>
        <p className={styles.kicker}>Split or steal · jackpot {c.jackpot}</p>
        <h1 className={styles.big}>Split or steal?</h1>
      </div>
      <div className={styles.ssButtons}>
        {(['split', 'steal'] as const).map((choice) => (
          <button
            key={choice}
            className={`${styles.ssBtn} ${choice === 'split' ? styles.ssSplit : styles.ssSteal} ${shown === choice ? styles.ssOn : ''}`}
            disabled={!c.canChoose}
            aria-pressed={shown === choice}
            onClick={() => void choose(choice)}
          >
            {WORD[choice]}
          </button>
        ))}
      </div>
      <p className={styles.big} style={{ textAlign: 'center', fontSize: 24, minHeight: '1.2em' }} aria-live="polite">
        {shown ? `Your choice: ${WORD[shown]}` : ''}
      </p>
      <p className={styles.reserved} style={{ visibility: onTeam ? 'visible' : 'hidden' }} aria-hidden={!onTeam}>
        Your team steals only if more than half of you choose steal.
      </p>
      <p className={styles.status}>{status}</p>
      <ul className={styles.list}>
        {c.parties.map((p) => (
          <li key={p.key} className={styles.row}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Dot colour={p.colour} />
              {p.label}
            </span>
            <span className={styles.rowValue}>
              {p.chosen} of {p.eligible} locked in
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** SPLITSTEAL_REVEAL. */
export function SplitStealRevealScreen({ r }: { r: Reveal }) {
  const shown = r.parties.filter((p) => p.shown);
  let title = 'Look at the big screen';
  if (r.youWon === true) title = 'You win';
  else if (r.youWon === false) title = 'Not this time';
  return (
    <>
      <div className={styles.center} style={{ flex: 'none', padding: '8px 0' }}>
        <p className={styles.kicker}>Split or steal · jackpot {r.jackpot}</p>
        <h1 className={styles.big}>{title}</h1>
        {r.outcome && <p className={styles.text}>{OUTCOME[r.outcome]}</p>}
      </div>
      {shown.length > 0 && (
        <ul className={styles.list}>
          {shown.map((p) => (
            <li key={p.key} className={styles.row}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Dot colour={p.colour} />
                {p.label}
              </span>
              <span style={{ textAlign: 'right' }}>
                <span className={styles.rowValue} style={{ color: p.decision === 'steal' ? '#ff6b70' : p.decision === 'split' ? '#4cc38a' : undefined }}>
                  {p.decision ? WORD[p.decision] : '…'}
                </span>
                {p.payoutDisplay != null && (
                  <>
                    <br />
                    <span className={`${styles.muted} ${styles.small}`}>gets {p.payoutDisplay}</span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {r.myHolding != null && (
        <div className={`${styles.card} ${styles.cardAccent}`} style={{ textAlign: 'center' }}>
          <p className={styles.kicker}>You now hold</p>
          <p className={styles.huge}>{r.myHolding}</p>
        </div>
      )}
    </>
  );
}
