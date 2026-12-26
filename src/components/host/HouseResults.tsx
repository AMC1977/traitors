'use client';

import { useState } from 'react';
import type { OkResponse } from '@/lib/types';
import { api, errorText } from './api';
import { PotBar } from './HouseRun';
import { nameLookup, RoleText, TabProps } from './ui';
import { AwardsCard } from './ResultsView';
import { ReplayButton } from './ReplayButton';
import s from './host.module.css';

const OUTCOME_TEXT = {
  short: 'The pot fell short of the target. Nobody wins.',
  traitors: 'The pot reached the target with a traitor at the table. The traitors win.',
  faithful: 'The pot reached the target and every traitor was banished. The faithful win.',
} as const;

/** House party results: unlocked at ENDED (or always in a rehearsal). No leaderboard. */
export function HouseResults({ view }: TabProps) {
  const [err, setErr] = useState<string | null>(null);
  const ended = view.session.status === 'ended';
  const fr = view.finalResults;
  const house = fr?.house ?? null;
  const name = nameLookup(view);
  const locked = view.redacted === true;
  const csvHref = `/api/host/sessions/${encodeURIComponent(view.session.id)}/results.csv`;
  const holdOf = new Map((fr?.players ?? []).map((p) => [p.playerId, p]));
  const winners = new Set(house?.winnerIds ?? []);
  const order = { active: 0, banished: 1, watcher: 2, removed: 3 } as const;
  const players = [...view.players].sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));

  return (
    <>
      <div className={s.card}>
        <div className={s.row}>
          <h2 className={s.h2} style={{ margin: 0 }}>Results</h2>
          {!ended && <span className={s.badgeWarn}>The game is not over yet.</span>}
          <div className={s.spacer} />
          <ReplayButton view={view} onError={setErr} />
          {!locked && (
            <a className={s.btn} href={csvHref} download>
              Download CSV
            </a>
          )}
          <button
            className={s.btnDanger}
            onClick={async () => {
              if (!window.confirm(`Delete "${view.session.name}" and all its data?${locked ? '' : ' Download the CSV first if you want to keep it.'}`)) return;
              try {
                await api<OkResponse>(`/api/host/sessions/${encodeURIComponent(view.session.id)}`, { method: 'DELETE' });
                window.location.href = '/host';
              } catch (e) {
                setErr(errorText(e));
              }
            }}
          >
            Delete session
          </button>
        </div>
        {err && <p className={s.problems}>{err}</p>}
        {locked && (
          <p className={s.muted}>
            The results unlock when the game ends. Until then nobody, this console included, can see the roles, answers or votes.
          </p>
        )}
      </div>

      {house && (
        <div className={s.grid2}>
          <div className={s.card}>
            <h2 className={s.h2}>The pot</h2>
            <div className={s.outcomeBig}>
              {house.potDisplay} <span className={s.muted} style={{ fontSize: 18 }}>of {house.target}</span>
            </div>
            <PotBar pot={house.potDisplay} target={house.target} />
            <p style={{ marginTop: 12 }}>
              {house.reached ? <span className={s.badgeOk}>Target reached</span> : <span className={s.badgeBad}>Short of the target</span>}{' '}
              {OUTCOME_TEXT[house.outcome]}
            </p>
            {house.outcome !== 'short' && (
              <>
                <div className={s.h3}>Winners</div>
                <p style={{ fontSize: 18, margin: 0 }}>
                  {house.winnerIds.length > 0 ? house.winnerIds.map(name).join(', ') : <span className={s.muted}>Nobody</span>}
                </p>
              </>
            )}
          </div>
          <div className={s.card}>
            <h2 className={s.h2}>Best detective</h2>
            {fr && fr.detective.awarded && fr.detective.winnerId ? (
              <p style={{ fontSize: 18 }}>{name(fr.detective.winnerId)}</p>
            ) : (
              <p className={s.muted}>
                {players.some((p) => p.status === 'banished') ? 'No award: no banished player named a traitor.' : 'No award: nobody was banished.'}
              </p>
            )}
            {fr && fr.detective.scores.length > 0 && (
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Detective</th>
                    <th>Correct</th>
                    <th>Picks</th>
                  </tr>
                </thead>
                <tbody>
                  {fr.detective.scores.map((d) => (
                    <tr key={d.juryPlayerId}>
                      <td>{name(d.juryPlayerId)}</td>
                      <td>{d.correct}</td>
                      <td>{d.picks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {!locked && fr && <AwardsCard awards={fr.awards} name={name} house />}

      {!locked && (
        <div className={s.card}>
          <h2 className={s.h2}>Everyone&apos;s role</h2>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Player</th>
                <th>Role</th>
                <th>Status</th>
                {house && <th>Holds</th>}
              </tr>
            </thead>
            <tbody>
              {players.map((p) => {
                const h = holdOf.get(p.id);
                return (
                  <tr key={p.id} style={p.status === 'removed' ? { opacity: 0.6 } : undefined}>
                    <td>
                      {p.name} {p.isHost && <span className={s.badgeGold}>Host</span>}
                    </td>
                    <td>{p.status === 'removed' && p.role == null ? <span className={s.muted}>not revealed</span> : <RoleText role={p.role} />}</td>
                    <td className={s.small}>
                      {p.status}
                      {p.banishedAtTable ? ` (${p.banishedAtTable === 3 ? 'final vote' : `table ${p.banishedAtTable}`})` : ''}
                    </td>
                    {house && (
                      <td>
                        {h?.display ?? 0}
                        {winners.has(p.id) && ' ★'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
