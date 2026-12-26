'use client';

import { useState } from 'react';
import type { FinalChoice, PlayerScreen, PlayerView, TableNo, TableSkipReason, VoteTarget } from '@/lib/types';
import type { Act } from './PlayerApp';
import { Centre } from './Simple';
import { inferCorrect, SpreadLine } from './Spread';
import styles from './play.module.css';

type TableDiscussData = Extract<PlayerScreen, { type: 'tableDiscuss' }>;
type VoteData = Extract<PlayerScreen, { type: 'vote' }>;
type FinalDecisionData = Extract<PlayerScreen, { type: 'finalDecision' }>;
type FinalRevealData = Extract<PlayerScreen, { type: 'finalDecisionReveal' }>;
type VerdictData = Extract<PlayerScreen, { type: 'verdict' }>;

function tableTitle(table: TableNo): string {
  return table === 3 ? 'The final vote' : `Round table ${table}`;
}

/** Why this viewer does not act at a table. */
function sitOutLine(view: PlayerView, skipReason: TableSkipReason | null): string | null {
  if (view.mode === 'house') return houseSitOutLine(view, skipReason);
  if (view.me.status === 'banished') return 'You are on the jury, so you do not vote.';
  if (view.me.status === 'watcher') return 'You are watching, so you do not vote.';
  if (view.me.status === 'removed') return 'You are out of this game.';
  if (skipReason === 'two_left') return 'Your team has only two players left, so it sits out.';
  if (skipReason === 'chose_end') return 'Your team chose to end the game. Sit back and watch.';
  return null;
}

function houseSitOutLine(view: PlayerView, skipReason: TableSkipReason | null): string | null {
  if (view.me.status === 'banished') return 'You are on the jury, so you do not vote.';
  if (view.me.status === 'watcher') return 'You are watching, so you do not vote.';
  if (view.me.status === 'removed') return 'You are out of this game.';
  if (skipReason === 'too_few' || skipReason === 'two_left') return 'Too few players are left for a vote.';
  if (skipReason === 'chose_end') return 'The table chose to end the game. Sit back and watch.';
  return null;
}

/** "Your team" in teams mode, "The table" in a house party. */
function group(view: PlayerView, capital = true): string {
  if (view.mode === 'house') return capital ? 'The table' : 'the table';
  return capital ? 'Your team' : 'your team';
}

export function TableDiscussScreen({ view, d }: { view: PlayerView; d: TableDiscussData }) {
  const house = view.mode === 'house';
  const out = d.eligible ? null : sitOutLine(view, d.skipReason) ?? (house ? 'There is no vote this time.' : 'Your team sits out this one.');
  const juryLine = d.eligible && view.me.status !== 'active' ? sitOutLine(view, null) : null;
  return (
    <>
      <div className={styles.center} style={{ flex: 'none', padding: '8px 0' }}>
        <p className={styles.kicker}>{tableTitle(d.table)}</p>
        <h1 className={styles.big}>
          {out ? (house ? 'No vote this time' : 'Your team sits out') : d.table === 3 ? 'End the game or banish again?' : 'Who is the traitor?'}
        </h1>
        <p className={styles.muted}>
          {out ?? juryLine ?? (d.table === 3 ? 'Talk it over. You decide in a moment.' : 'Talk it over. Voting opens soon.')}
        </p>
      </div>
      {d.history.length > 0 && (
        <div>
          <p className={styles.kicker} style={{ marginBottom: 8 }}>
            {group(view)}, question by question
          </p>
          <ul className={styles.list}>
            {d.history.map((h) => (
              <li key={h.number} className={styles.historyRow}>
                <div className={styles.historyHead}>
                  <strong>Q{h.number}</strong>
                  <span className={styles.rowValue}>
                    {h.correct} of {h.living} right
                  </span>
                </div>
                {h.spread && <SpreadLine spread={h.spread} correctIndex={h.correctIndex ?? inferCorrect(h.spread, h.correct)} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

export function VoteScreen({ view, v, act }: { view: PlayerView; v: VoteData; act: Act }) {
  const [choice, setChoice] = useState<VoteTarget | null>(null);
  const [sending, setSending] = useState(false);
  const gameVoted = v.gameVotedFor ? `You ran out of time. The game voted for you: ${v.gameVotedFor}.` : null;
  const title = v.stage === 'revote' ? 'Revote' : v.grace ? 'Vote now' : 'Vote';

  if (!v.voting) {
    const line =
      sitOutLine(view, v.skipReason) ??
      (view.mode === 'house'
        ? 'You do not vote this time.'
        : v.stage === 'revote'
          ? 'Your team is not tied. Wait while the tied teams vote again.'
          : 'Your team does not vote this time.');
    return <Centre kicker={`${tableTitle(v.table)} · ${title}`} title="Not voting" lines={[...(gameVoted ? [gameVoted] : []), line]} />;
  }

  if (v.myVote != null) {
    const label = v.options.find((o) => o.target === v.myVote)?.label ?? 'your choice';
    return (
      <Centre
        kicker={`${tableTitle(v.table)} · ${title}`}
        title="Vote locked in"
        lines={[`You voted for ${label}.`, 'Wait for the others. Your vote is secret.']}
      />
    );
  }

  const chosenLabel = v.options.find((o) => o.target === choice)?.label;
  return (
    <>
      <p className={styles.kicker}>
        {tableTitle(v.table)} · {title}
      </p>
      <h1 className={styles.big}>{v.grace ? 'Vote now' : v.stage === 'revote' ? 'It is a tie. Vote again' : 'Who do you banish?'}</h1>
      {gameVoted && <p className={styles.muted}>{gameVoted}</p>}
      {v.grace ? (
        <p className={styles.text} style={{ fontWeight: 700 }}>
          Everyone is waiting for you. When the clock runs out, the game votes for you at random.
        </p>
      ) : (
        <p className={styles.muted}>Everyone must vote. Tap a name, then confirm. Your vote is secret and cannot be changed.</p>
      )}
      <div className={styles.options}>
        {v.options.map((o) => (
          <button
            key={o.target}
            className={`${styles.option} ${choice === o.target ? styles.optSelected : ''}`}
            onClick={() => setChoice(o.target)}
            aria-pressed={choice === o.target}
          >
            <span>{o.label}</span>
          </button>
        ))}
      </div>
      <button
        className={styles.primary}
        disabled={choice == null || sending}
        onClick={async () => {
          if (choice == null) return;
          setSending(true);
          await act({ type: 'vote', table: v.table, stage: v.stage, target: choice });
          setSending(false);
        }}
      >
        {sending ? 'Sending…' : chosenLabel ? `Confirm: ${chosenLabel}` : 'Confirm'}
      </button>
    </>
  );
}

export function FinalDecisionScreen({ view, d, act }: { view: PlayerView; d: FinalDecisionData; act: Act }) {
  const [choice, setChoice] = useState<FinalChoice | null>(null);
  const [sending, setSending] = useState(false);
  if (!d.eligible || view.me.status !== 'active') {
    return (
      <Centre
        kicker="The final vote"
        title="Not deciding"
        lines={[sitOutLine(view, d.skipReason) ?? (view.mode === 'house' ? 'You do not decide this time.' : 'Your team sits out this one.')]}
      />
    );
  }
  if (d.myChoice) {
    return (
      <Centre
        kicker="The final vote"
        title="Choice locked in"
        lines={[d.myChoice === 'end' ? 'You chose to end the game.' : 'You chose to banish again.', 'Wait for the others. Your choice is secret.']}
      />
    );
  }
  const labels: Record<FinalChoice, string> = { end: 'End the game', banish: 'Banish again' };
  return (
    <>
      <p className={styles.kicker}>The final vote</p>
      <h1 className={styles.big}>End the game, or banish again?</h1>
      <p className={styles.muted}>If more than half {group(view, false)} says banish, you vote once more. Tap, then confirm.</p>
      <div className={styles.options}>
        {(['end', 'banish'] as const).map((c) => (
          <button
            key={c}
            className={`${styles.option} ${choice === c ? styles.optSelected : ''}`}
            style={{ minHeight: 88, justifyContent: 'center', fontWeight: 800, fontSize: 24 }}
            onClick={() => setChoice(c)}
            aria-pressed={choice === c}
          >
            {labels[c]}
          </button>
        ))}
      </div>
      <button
        className={styles.primary}
        disabled={choice == null || sending}
        onClick={async () => {
          if (!choice) return;
          setSending(true);
          await act({ type: 'final_decision', choice });
          setSending(false);
        }}
      >
        {sending ? 'Sending…' : choice ? `Confirm: ${labels[choice]}` : 'Confirm'}
      </button>
    </>
  );
}

export function FinalDecisionRevealScreen({ view, r }: { view: PlayerView; r: FinalRevealData }) {
  const words = { end: 'ends the game', banish: 'banishes once more', sits_out: 'sits out' } as const;
  if (view.mode === 'house') {
    const outcome = r.teams[0]?.outcome ?? 'sits_out';
    const line =
      outcome === 'end' ? 'The table chose to end the game.' : outcome === 'banish' ? 'The table chose to banish once more.' : 'There was no vote.';
    return <Centre kicker="The final vote" title="Look at the big screen" lines={[line]} />;
  }
  return (
    <>
      <div className={styles.center} style={{ flex: 'none' }}>
        <p className={styles.kicker}>The final vote</p>
        <h1 className={styles.big}>Look at the big screen</h1>
      </div>
      <ul className={styles.list}>
        {r.teams.map((t) => (
          <li key={t.teamId} className={`${styles.row} ${t.teamId === view.myTeam.id ? styles.rowMine : ''}`}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className={styles.dot} style={{ background: t.colour }} />
              {t.name}
            </span>
            <span className={styles.rowValue}>{words[t.outcome]}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

type SuccessorData = Extract<PlayerScreen, { type: 'successor' }>;

/** TABLE_SUCCESSOR: the banished traitor names who takes over; everyone else waits. */
export function SuccessorScreen({ d, act }: { d: SuccessorData; act: Act }) {
  const [choice, setChoice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const kicker = tableTitle(d.table);
  if (!d.naming) {
    return <Centre kicker={kicker} title="A successor is being named" lines={['A banished traitor is choosing who takes over.', 'Everyone checks their role next.']} />;
  }
  const { options, myChoice } = d.naming;
  if (myChoice != null) {
    return (
      <Centre
        kicker={kicker}
        title="Successor named"
        lines={[`You named ${options.find((o) => o.id === myChoice)?.name ?? 'your successor'}.`, 'They find out in a moment. Tell nobody.']}
      />
    );
  }
  const name = options.find((o) => o.id === choice)?.name;
  return (
    <>
      <p className={styles.kicker}>{kicker}</p>
      <h1 className={styles.big}>Name your successor</h1>
      <p className={styles.muted}>They become a traitor from the next round. If you do not choose in time, the game picks for you.</p>
      <div className={styles.options}>
        {options.map((o) => (
          <button
            key={o.id}
            className={`${styles.option} ${choice === o.id ? styles.optSelected : ''}`}
            onClick={() => setChoice(o.id)}
            aria-pressed={choice === o.id}
          >
            <span>{o.name}</span>
          </button>
        ))}
      </div>
      <button
        className={styles.primary}
        disabled={choice == null || sending}
        onClick={async () => {
          if (choice == null) return;
          setSending(true);
          await act({ type: 'name_successor', table: d.table, target: choice });
          setSending(false);
        }}
      >
        {sending ? 'Sending…' : name ? `Confirm: ${name}` : 'Confirm'}
      </button>
    </>
  );
}

export function VerdictScreen({ v, house = false }: { v: VerdictData; house?: boolean }) {
  const gameVoted = v.gameVotedFor ? `You ran out of time. The game voted for you: ${v.gameVotedFor}.` : null;
  if (!v.voting) {
    return (
      <Centre
        kicker={tableTitle(v.table)}
        title="Look at the big screen"
        lines={[house ? 'There was no vote at this table.' : 'Your team did not vote at this table.']}
      />
    );
  }
  if (!v.result) {
    return <Centre kicker={tableTitle(v.table)} title="Look at the big screen" lines={[house ? 'The result is coming up.' : 'Your team’s result is coming up.', ...(gameVoted ? [gameVoted] : [])]} />;
  }
  const res = v.result;
  return (
    <>
      <div className={styles.center} style={{ flex: 'none' }}>
        <p className={styles.kicker}>{tableTitle(v.table)}</p>
        {res.youWereBanished ? (
          <>
            <h1 className={styles.big}>You have been banished</h1>
            <p className={styles.muted}>You are now on the jury.</p>
          </>
        ) : res.banishedName ? (
          <h1 className={styles.big}>{res.banishedName} is banished</h1>
        ) : (
          <h1 className={styles.big}>{house ? 'The table banished nobody' : 'Your team banished nobody'}</h1>
        )}
        {res.banishedName && (
          <p className={styles.text} style={{ fontSize: 22 }}>
            {res.banishedRole
              ? `${res.youWereBanished ? 'You were' : `${res.banishedName} was`} ${res.banishedRole === 'traitor' ? 'a traitor' : 'faithful'}.`
              : 'Their role is next…'}
          </p>
        )}
        {res.byDraw && <p className={styles.muted}>It was still a tie, so the game drew the name at random.</p>}
        {gameVoted && <p className={styles.muted}>{gameVoted}</p>}
        {res.banishedRole && res.catchBonus != null && res.catchBonus > 0 && (
          <p className={styles.text} style={{ fontWeight: 800, color: 'var(--good)' }}>
            +{res.catchBonus} points for catching a traitor
          </p>
        )}
      </div>
      <div>
        <p className={styles.kicker} style={{ marginBottom: 8 }}>
          The votes
        </p>
        <ul className={styles.list}>
          {res.tally.map((t) => (
            <li key={t.label} className={styles.row}>
              <span>{t.label}</span>
              <span className={styles.rowValue}>{t.votes}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
