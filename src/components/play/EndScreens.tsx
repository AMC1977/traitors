'use client';

import type { PlayerRecord, PlayerResultPublic, PlayerScreen, PlayerView, PublicAward, PublicAwards, PublicDetective, PublicHouseResult } from '@/lib/types';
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
        {r.won ? 'You won' : r.rank != null ? `You placed ${ordinal(r.rank)}` : r.record ? 'Your game' : 'You hold nothing'}
      </p>
      {r.line && <p className={styles.text}>{r.line}</p>}
      {r.record && <RecordRow record={r.record} />}
      {r.bestDetective && <p className={styles.text} style={{ fontWeight: 800 }}>You are the best detective.</p>}
    </div>
  );
}

/** House: no leaderboard or rank; the points show only for a winner. */
function HouseResultCard({ r }: { r: PlayerResultPublic }) {
  return (
    <div className={`${styles.card} ${styles.cardAccent}`} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p className={styles.kicker}>{r.role === 'traitor' ? 'You were a traitor' : 'You were faithful'}</p>
      <p className={styles.big} style={{ fontSize: 28 }}>
        {r.won ? 'You won' : 'Not this time'}
      </p>
      {r.won && r.holdsDisplay > 0 && (
        <>
          <p className={styles.huge}>{r.holdsDisplay}</p>
          <p className={styles.muted}>points held</p>
        </>
      )}
      {r.line && <p className={styles.text}>{r.line}</p>}
      {r.record && <RecordRow record={r.record} />}
      {r.bestDetective && <p className={styles.text} style={{ fontWeight: 800 }}>You are the best detective.</p>}
    </div>
  );
}

/** The player's own record as a small stats row (MODIFICATIONS 9). */
function RecordRow({ record }: { record: PlayerRecord }) {
  const stats: { value: string; label: string }[] = [
    { value: `${record.correct}/${record.answered}`, label: 'answers right' },
  ];
  if (record.juryCorrect > 0) stats.push({ value: String(record.juryCorrect), label: 'right on the jury' });
  stats.push({ value: String(record.votesCast), label: record.votesCast === 1 ? 'vote cast' : 'votes cast' });
  if (record.votesCast > 0) stats.push({ value: record.votedForTraitor ? 'Yes' : 'No', label: 'voted for a traitor' });
  return (
    <ul className={styles.stats} aria-label="Your record">
      {stats.map((st) => (
        <li key={st.label} className={styles.stat}>
          <span className={styles.statValue}>{st.value}</span>
          <span className={styles.statLabel}>{st.label}</span>
        </li>
      ))}
    </ul>
  );
}

function names(list: string[]): string {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/** End-of-game awards for individuals (MODIFICATIONS 8). */
function AwardsList({ awards }: { awards: PublicAwards | null | undefined }) {
  if (!awards) return null;
  const rows: { title: string; award: PublicAward; unit: (n: number) => string }[] = [];
  if (awards.mostCorrect) rows.push({ title: 'Most correct answers', award: awards.mostCorrect, unit: (n) => String(n) });
  if (awards.loneCorrect) rows.push({ title: 'Best lone answers', award: awards.loneCorrect, unit: (n) => String(n) });
  if (awards.mostVotedInnocent)
    rows.push({ title: 'Most-suspected innocent', award: awards.mostVotedInnocent, unit: (n) => `${n} ${n === 1 ? 'vote' : 'votes'}` });
  const shown = rows.filter((r) => r.award.names.length > 0);
  if (shown.length === 0) return null;
  return (
    <div>
      <p className={styles.kicker} style={{ marginBottom: 8 }}>
        Awards
      </p>
      <ul className={styles.list}>
        {shown.map((r) => (
          <li key={r.title} className={styles.row}>
            <span style={{ minWidth: 0 }}>
              <span className={styles.muted}>{r.title}: </span>
              {names(r.award.names)}
            </span>
            <span className={styles.rowValue}>({r.unit(r.award.value)})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function detectiveLine(d: PublicDetective): string {
  return d.awarded && d.winnerName
    ? `Best detective: ${d.winnerName}${d.correct != null ? `, with ${d.correct} right` : ''}.`
    : 'No best detective this time.';
}

export function FinaleScreen({ myResult, house = false }: { myResult: PlayerResultPublic | null; house?: boolean }) {
  if (house) {
    return (
      <>
        <Centre kicker="The finale" title="Look at the big screen" lines={myResult ? [] : ['The whole table is about to find out.']} />
        {myResult && <HouseResultCard r={myResult} />}
      </>
    );
  }
  return (
    <>
      <Centre kicker="The finale" title="Look at the big screen" lines={myResult ? [] : ['Every team is about to find out.']} />
      {myResult && <ResultCard r={myResult} />}
    </>
  );
}

function outcomeTitle(h: PublicHouseResult): string {
  if (h.outcome === 'short') return 'The pot fell short';
  if (h.outcome === 'traitors') return h.winnerNames.length > 1 ? 'The traitors take the pot' : 'The traitor takes the pot';
  return 'The faithful win';
}

function outcomeLine(h: PublicHouseResult): string {
  if (h.outcome === 'short') return 'Nobody wins, traitors included.';
  if (h.winnerNames.length === 0) return '';
  return `${h.outcome === 'traitors' ? 'Winning' : 'Sharing the pot'}: ${h.winnerNames.join(', ')}.`;
}

function HouseEnded({ view, e, h }: { view: PlayerView; e: EndedData; h: PublicHouseResult }) {
  const winners = new Set(h.winnerNames);
  return (
    <>
      <div className={styles.center} style={{ flex: 'none', padding: '8px 0' }}>
        <p className={styles.kicker}>{view.house?.partyName ?? view.sessionName}</p>
        <h1 className={styles.big}>Game over</h1>
      </div>
      <div className={styles.card} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <p className={styles.kicker}>The pot</p>
        <p className={styles.huge}>
          {h.potDisplay}
          <span className={styles.potTarget} style={{ fontSize: 24 }}>
            {' '}
            / {h.target}
          </span>
        </p>
        <p className={styles.muted}>{h.reached ? 'Target reached' : 'Short of the target'}</p>
        <p className={styles.big} style={{ fontSize: 26 }}>
          {outcomeTitle(h)}
        </p>
        {outcomeLine(h) && <p className={styles.text}>{outcomeLine(h)}</p>}
      </div>
      <HouseResultCard r={e.myResult} />
      <AwardsList awards={e.awards} />
      <div>
        <p className={styles.kicker} style={{ marginBottom: 8 }}>
          Everyone&apos;s role
        </p>
        <ul className={styles.list}>
          {h.roles.map((p, i) => (
            <li key={`${p.name}:${i}`} className={`${styles.row} ${p.name === view.me.name ? styles.rowMine : ''}`}>
              <span style={{ minWidth: 0 }}>
                {p.name}
                {p.status === 'banished' ? <span className={styles.muted}> · banished</span> : null}
                {p.status === 'watcher' ? <span className={styles.muted}> · watched</span> : null}
                {winners.has(p.name) ? <span className={styles.muted}> · winner</span> : null}
              </span>
              <span className={`${styles.roleTag} ${p.role === 'traitor' ? styles.roleTraitor : ''}`}>{p.role === 'traitor' ? 'Traitor' : 'Faithful'}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className={styles.status}>{detectiveLine(e.detective)}</p>
    </>
  );
}

export function EndedScreen({ view, e }: { view: PlayerView; e: EndedData }) {
  if (view.mode === 'house') {
    if (e.house) return <HouseEnded view={view} e={e} h={e.house} />;
    return (
      <>
        <div className={styles.center} style={{ flex: 'none', padding: '8px 0' }}>
          <p className={styles.kicker}>{view.house?.partyName ?? view.sessionName}</p>
          <h1 className={styles.big}>Game over</h1>
        </div>
        <HouseResultCard r={e.myResult} />
        <AwardsList awards={e.awards} />
        <p className={styles.status}>{detectiveLine(e.detective)}</p>
      </>
    );
  }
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
      <AwardsList awards={e.awards} />
      <p className={styles.status}>{detectiveLine(e.detective)}</p>
    </>
  );
}
