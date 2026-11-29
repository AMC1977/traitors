'use client';

import type { PlayerResultPublic, PlayerScreen, PlayerView } from '@/lib/types';
import { Centre } from './Simple';
import styles from './play.module.css';

type EndedData = Extract<PlayerScreen, { type: 'ended' }>;

export function ordinal(n: number): string {
  const s = n % 100;
  if (s >= 11 && s <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function ResultCard({ r }: { r: PlayerResultPublic }) {
  return (
    <div className={`${styles.card} ${styles.cardAccent}`} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p className={styles.kicker}>{r.role === 'traitor' ? 'You were a traitor' : 'You were faithful'}</p>
      <p className={styles.huge}>{r.holdsDisplay}</p>
      <p className={styles.muted}>points held</p>
      <p className={styles.big} style={{ fontSize: 26 }}>
        {r.won ? 'You won' : r.rank != null ? `You placed ${ordinal(r.rank)}` : 'You hold nothing'}
      </p>
      {r.line && <p className={styles.text}>{r.line}</p>}
      {r.bestDetective && <p className={styles.text} style={{ fontWeight: 800 }}>You are the best detective.</p>}
    </div>
  );
}

export function FinaleScreen({ myResult }: { myResult: PlayerResultPublic | null }) {
  return (
    <>
      <Centre kicker="The finale" title="Look at the big screen" lines={myResult ? [] : ['Every team is about to find out.']} />
      {myResult && <ResultCard r={myResult} />}
    </>
  );
}

export function EndedScreen({ view, e }: { view: PlayerView; e: EndedData }) {
  return (
    <>
      <div className={styles.center} style={{ flex: 'none', padding: '8px 0' }}>
        <p className={styles.kicker}>{view.sessionName}</p>
        <h1 className={styles.big}>Game over</h1>
      </div>
      <ResultCard r={e.myResult} />
      <div>
        <p className={styles.kicker} style={{ marginBottom: 8 }}>
          Leaderboard
        </p>
        <ol className={styles.list}>
          {e.leaderboard.map((row, i) => (
            <li key={`${row.kind}:${row.label}:${i}`} className={`${styles.row} ${row.teamId === view.myTeam.id ? styles.rowMine : ''}`}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span className={styles.rowValue}>{ordinal(row.rank)}</span>
                <span className={styles.dot} style={{ background: row.colour }} />
                <span>
                  {row.label}
                  {row.kind === 'traitor' ? ' (traitor)' : ''}
                  {row.winner ? ' · winner' : ''}
                </span>
              </span>
              <span className={styles.rowValue}>{row.display}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className={styles.status}>
        {e.detective.awarded && e.detective.winnerName
          ? `Best detective: ${e.detective.winnerName}${e.detective.correct != null ? `, with ${e.detective.correct} right` : ''}.`
          : 'No best detective this time.'}
      </p>
    </>
  );
}
