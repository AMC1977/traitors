'use client';

import { useState } from 'react';
import type { Awards, OkResponse, TallyEntry } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import { api, errorText } from './api';
import { SplitStealPanel, TiebreakPanel } from './Tiebreak';
import { nameLookup, successorIds, RoleText, SpreadRow, TabProps, TeamDot, teamLookup, useRoleShown } from './ui';
import { ReplayButton } from './ReplayButton';
import s from './host.module.css';

function tallyText(t: TallyEntry[] | null, name: (id: string) => string) {
  if (!t) return '';
  return [...t]
    .sort((a, b) => b.votes - a.votes)
    .map((x) => `${name(x.target)} ${x.votes}`)
    .join(', ');
}

const AWARD_ROWS: { key: keyof Awards; title: string; help: string; unit: (n: number) => string }[] = [
  { key: 'mostCorrect', title: 'Most correct answers', help: 'Answers given while still in the game.', unit: (n) => (n === 1 ? 'right answer' : 'right answers') },
  { key: 'loneCorrect', title: 'Best lone answers', help: 'The only one on their team to get it right.', unit: (n) => (n === 1 ? 'time' : 'times') },
  { key: 'mostVotedInnocent', title: 'Most-suspected innocent', help: 'The faithful player with the most banishment votes.', unit: (n) => (n === 1 ? 'vote' : 'votes') },
];

/** End-of-game awards (MODIFICATIONS 8), player ids mapped to names. `house` rewords the lone-answer line. */
export function AwardsCard({ awards, name, house = false }: { awards: Awards | null | undefined; name: (id: string) => string; house?: boolean }) {
  const any = !!awards && AWARD_ROWS.some((r) => awards[r.key]);
  return (
    <div className={s.card}>
      <h2 className={s.h2}>Awards</h2>
      {!any ? (
        <p className={s.muted}>No awards this time.</p>
      ) : (
        <table className={s.table}>
          <tbody>
            {AWARD_ROWS.map((r) => {
              const a = awards?.[r.key] ?? null;
              return (
                <tr key={r.key}>
                  <td>
                    <strong>{r.title}</strong>
                    <div className={`${s.muted} ${s.small}`}>{house && r.key === 'loneCorrect' ? 'The only one at the table to get it right.' : r.help}</div>
                  </td>
                  <td>{a ? a.playerIds.map(name).join(', ') : <span className={s.muted}>Nobody</span>}</td>
                  <td className={s.small}>{a ? `${a.value} ${r.unit(a.value)}` : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function ResultsView({ view }: TabProps) {
  const { shown: held, control } = useRoleShown();
  const [err, setErr] = useState<string | null>(null);
  const ended = view.session.status === 'ended';
  const showRoles = ended || held;
  const team = teamLookup(view);
  const name = nameLookup(view);
  const successors = successorIds(view);
  const fr = view.finalResults;
  const qs = view.playQuestions ?? [];
  const holdOf = new Map((fr?.players ?? []).map((p) => [p.playerId, p]));
  const players = [...view.players].sort(
    (a, b) => view.teams.findIndex((t) => t.id === a.teamId) - view.teams.findIndex((t) => t.id === b.teamId) || a.name.localeCompare(b.name),
  );
  const answerOf = (pid: string, i: number) => view.answers.find((a) => a.playerId === pid && a.questionIndex === i);
  const csvHref = `/api/host/sessions/${encodeURIComponent(view.session.id)}/results.csv`;

  return (
    <>
      <div className={s.card}>
        <div className={s.row}>
          <h2 className={s.h2} style={{ margin: 0 }}>Results</h2>
          {!ended && <span className={s.badgeWarn}>The game is not over yet; these are the results so far.</span>}
          <div className={s.spacer} />
          {!ended && control}
          <ReplayButton view={view} onError={setErr} />
          <a className={s.btn} href={csvHref} download>
            Download CSV
          </a>
          <button
            className={s.btnDanger}
            onClick={async () => {
              if (!window.confirm(`Delete "${view.session.name}" and all its data? Download the CSV first if you want to keep it.`)) return;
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
      </div>

      {fr && (
        <div className={s.grid2}>
          <div className={s.card}>
            <h2 className={s.h2}>
              Leaderboard{' '}
              {fr.decidedBy === 'split_steal' ? (
                <span className={s.badgeGold}>tie settled by split or steal</span>
              ) : (fr.decidedBy === 'number' || fr.decidedByTiebreak) ? (
                <span className={s.badgeGold}>decided by the tie-break</span>
              ) : null}
            </h2>
            {fr.leaderboard.map((e, i) => (
              <div key={i} className={s.leaderRow}>
                <span className={s.rank}>{e.rank}</span>
                <TeamDot colour={e.colour} />
                <span style={{ flex: 1 }}>
                  <strong>{e.label}</strong>
                  <span className={s.muted}>
                    {e.kind === 'traitor' ? ` (traitor in ${team(e.teamId)?.name ?? ''})` : `: ${e.memberIds.map(name).join(', ')}`}
                  </span>
                </span>
                <strong>{e.display}</strong>
                {e.winner && <span className={s.badgeGold}>Winner</span>}
              </div>
            ))}
          </div>
          <div className={s.card}>
            <h2 className={s.h2}>Best detective</h2>
            {fr.detective.awarded && fr.detective.winnerId ? (
              <p style={{ fontSize: 18 }}>{name(fr.detective.winnerId)}</p>
            ) : (
              <p className={s.muted}>No award: nobody on the jury named a traitor.</p>
            )}
            {fr.detective.scores.length > 0 && (
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Juror</th>
                    <th title="Traitor picks that were right">Traitors named</th>
                    <th title="Banishment predictions that came true">Predictions right</th>
                    <th>Score</th>
                    <th>Picks</th>
                  </tr>
                </thead>
                <tbody>
                  {fr.detective.scores.map((d) => {
                    const predicted = d.predictionsCorrect ?? 0;
                    return (
                      <tr key={d.juryPlayerId}>
                        <td>
                          {name(d.juryPlayerId)}
                          {fr.detective.winnerId === d.juryPlayerId && <span className={s.badgeGold}>best</span>}
                        </td>
                        <td>{d.correct - predicted}</td>
                        <td>{predicted}</td>
                        <td>
                          <strong>{d.correct}</strong>
                        </td>
                        <td>{d.picks}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {fr && <AwardsCard awards={fr.awards} name={name} />}

      <SplitStealPanel view={view} />
      <TiebreakPanel view={view} />

      {view.questionResults.length > 0 && (
        <div className={s.card}>
          <h2 className={s.h2}>Team results per question</h2>
          <div className={s.tableScroll}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th>Question</th>
                  {view.teams.map((t) => (
                    <th key={t.id}>
                      <span className={s.row}>
                        <TeamDot colour={t.colour} />
                        {t.name}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.questionResults.map((qr) => {
                  const pq = qs[qr.questionIndex];
                  return (
                    <tr key={qr.questionIndex}>
                      <td title={pq?.text}>
                        Q{qr.questionIndex + 1}
                        {pq && <span className={s.muted}> ({OPTION_LETTERS[pq.correctIndex]})</span>}
                      </td>
                      {view.teams.map((t) => {
                        const r = qr.teams.find((x) => x.teamId === t.id);
                        return (
                          <td key={t.id}>
                            {r ? (
                              <span className={s.row} style={{ gap: 6 }}>
                                <strong>
                                  {r.correct}/{r.living}
                                </strong>
                                <SpreadRow spread={r.spread} correctIndex={pq?.correctIndex} />
                              </span>
                            ) : (
                              ''
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className={s.card}>
        <h2 className={s.h2}>Players and answers</h2>
        <div className={s.tableScroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Player</th>
                <th>Role</th>
                <th>Status</th>
                {qs.map((q) => (
                  <th key={q.index} title={`${q.text} (${OPTION_LETTERS[q.correctIndex]}: ${q.options[q.correctIndex]})`}>
                    Q{q.index + 1}
                  </th>
                ))}
                <th>Right</th>
                {fr && <th>Holds</th>}
              </tr>
            </thead>
            <tbody>
              {players.map((p) => {
                const t = team(p.teamId);
                const right = view.answers.filter((a) => a.playerId === p.id && a.correct).length;
                const h = holdOf.get(p.id);
                return (
                  <tr key={p.id}>
                    <td>
                      <span className={s.row}>
                        {t && <TeamDot colour={t.colour} />}
                        {p.name}
                      </span>
                    </td>
                    <td>{showRoles ? <RoleText role={p.role} /> : <span className={s.muted}>•••</span>}</td>
                    <td className={s.small}>
                      {p.status}
                      {p.banishedAtTable ? ` (table ${p.banishedAtTable})` : ''}
                      {p.replacementTraitor && showRoles ? ', replacement' : ''}
                      {showRoles && successors.has(p.id) && (
                        <span className={s.badge} title="Named as a successor by a banished traitor">
                          successor
                        </span>
                      )}
                    </td>
                    {qs.map((q) => {
                      const a = answerOf(p.id, q.index);
                      return (
                        <td key={q.index} className={a ? (a.correct ? s.correctCell : s.wrongCell) : s.muted}>
                          {a ? OPTION_LETTERS[a.option] : '·'}
                        </td>
                      );
                    })}
                    <td>{right}</td>
                    {fr && (
                      <td>
                        {h?.display ?? 0}
                        {h?.won && ' ★'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {qs.length > 0 && (
          <details style={{ marginTop: 10 }}>
            <summary className={s.muted}>Questions and correct answers</summary>
            <ol className={s.small}>
              {qs.map((q) => (
                <li key={q.index}>
                  {q.text} <strong>{OPTION_LETTERS[q.correctIndex]}: {q.options[q.correctIndex]}</strong>
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>

      <div className={s.card}>
        <h2 className={s.h2}>Round tables</h2>
        {view.tables.length === 0 && <p className={s.muted}>No round tables yet.</p>}
        {view.tables.map((tb) => (
          <div key={tb.table} style={{ marginBottom: 14 }}>
            <h3 className={s.h3}>
              {tb.table === 3 ? 'The final vote' : `Round table ${tb.table}`}
              {!tb.held && ' (not held)'}
            </h3>
            <table className={s.table}>
              <tbody>
                {tb.teams.map((tt) => {
                  const t = team(tt.teamId);
                  const votes = view.votes.filter((v) => v.table === tb.table && view.players.find((p) => p.id === v.playerId)?.teamId === tt.teamId);
                  return (
                    <tr key={tt.teamId}>
                      <td style={{ width: 120 }}>
                        <span className={s.row}>
                          {t && <TeamDot colour={t.colour} />}
                          {t?.name}
                        </span>
                      </td>
                      <td>
                        {!tt.eligible && <span className={s.badge}>sat out (two left)</span>}
                        {tt.finalChoice && (
                          <span className={s.badge}>
                            chose {tt.finalChoice} ({tt.finalBanishCount} of {tt.finalLiving} for banish)
                          </span>
                        )}
                        {tt.outcome && (
                          <strong>
                            {' '}
                            {tt.outcome.kind === 'banish'
                              ? `Banished ${name(tt.outcome.playerId)}${tt.outcome.byDraw ? ' (random draw after a second tie)' : ''}`
                              : tt.outcome.reason === 'tie_after_revote'
                                ? 'Nobody (tied after revote)'
                                : 'Nobody'}
                          </strong>
                        )}
                        {tt.mainTally && <div className={s.small}>Votes: {tallyText(tt.mainTally, name)}</div>}
                        {tt.revoteTally && <div className={s.small}>Revote: {tallyText(tt.revoteTally, name)}</div>}
                        {tt.successor?.playerId != null && showRoles && (
                          <div className={s.small}>
                            Successor: {name(tt.successor.byId)} → {name(tt.successor.playerId)}
                            {tt.successor.auto ? ' (picked by the game)' : ''}
                            {tt.successor.effective ? '' : ' (already a traitor, so nothing changed)'}
                          </div>
                        )}
                        {votes.length > 0 && (
                          <div className={`${s.small} ${s.muted}`}>
                            {votes.map((v) => `${name(v.playerId)} → ${name(v.target)}${v.stage === 'revote' ? ' (revote)' : ''}${v.byGame ? ' (cast by the game)' : ''}`).join(' · ')}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
        {view.finalDecisions.length > 0 && (
          <p className={`${s.small} ${s.muted}`}>
            Final decisions: {view.finalDecisions.map((d) => `${name(d.playerId)} ${d.choice}`).join(' · ')}
          </p>
        )}
      </div>

      <div className={s.card}>
        <h2 className={s.h2}>Jury picks</h2>
        {(() => {
          const jurors = view.players.filter((p) => p.status === 'banished' || view.juryPicks.some((j) => j.juryPlayerId === p.id));
          if (jurors.length === 0) return <p className={s.muted}>Nobody was banished, so there is no jury.</p>;
          return jurors.map((p) => {
            const j = view.juryPicks.find((x) => x.juryPlayerId === p.id);
            return (
              <div key={p.id} className={s.small}>
                <strong>{p.name}</strong>
                {p.banishedAtTable ? <span className={s.muted}> (table {p.banishedAtTable})</span> : null}:{' '}
                {j && j.suspectIds.length ? j.suspectIds.map(name).join(', ') : <span className={s.muted}>no picks</span>}
              </div>
            );
          });
        })()}
      </div>
    </>
  );
}
