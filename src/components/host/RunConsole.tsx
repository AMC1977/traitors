'use client';

import { useState } from 'react';
import type { HostView } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import { formatClock, useCountdown } from '@/lib/client/countdown';
import { CoachPanel } from './CoachPanel';
import { SplitStealPanel, TiebreakPanel } from './Tiebreak';
import { fmtDateTime } from './api';
import { EVERYONE_IN, InlineEdit, PHASE_LABEL, successorIds, SpreadRow, RoleText, TabProps, TeamDot, teamLookup, useRoleShown } from './ui';
import { goClass, RejoinList } from './YourMove';
import s from './host.module.css';

export function RunConsole({ view, act, serverOffsetMs }: TabProps & { serverOffsetMs: number }) {
  return (
    <>
      <CoachPanel view={view} act={act} />
      <div className={s.runGrid}>
        <div>
          <Controls view={view} act={act} serverOffsetMs={serverOffsetMs} />
          <SplitStealPanel view={view} />
          <TiebreakPanel view={view} />
          <CurrentQuestion view={view} />
          <LivePanel view={view} />
          <Pots view={view} />
        </div>
        <div>
          <PlayersPanel view={view} act={act} />
        </div>
      </div>
    </>
  );
}

export function Controls({ view, act, serverOffsetMs }: TabProps & { serverOffsetMs: number }) {
  const status = view.session.status;
  const timer = view.timer;
  const remaining = useCountdown(timer, serverOffsetMs);
  const ph = view.phase;
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const timed = !!timer && timer.endsAt != null;
  const beatInfo =
    ph?.tableBeats && ph.beatIndex != null
      ? ` · beat ${ph.beatIndex + 1} of ${ph.tableBeats.length}`
      : ph?.finaleBeats && ph.beatIndex != null
        ? ` · beat ${ph.beatIndex + 1} of ${ph.finaleBeats.length}`
        : '';

  return (
    <div className={s.card}>
      {(status === 'setup' || status === 'published') && (
        <div className={s.stack}>
          <div className={s.phaseName}>The game has not started</div>
          <p className={s.muted}>
            {status === 'setup'
              ? 'Finish the setup and publish the briefings first.'
              : 'At the party, open the lobby so phones can join and the big screen shows the QR code.'}
          </p>
          {status === 'published' && (
            <div>
              <button
                className={s.btnHuge}
                onClick={() => {
                  const msg =
                    view.settings.briefingMode === 'eyes_down'
                      ? 'Open the lobby? Phones switch from the rules to the game. Roles are drawn when you press Start.'
                      : 'Open the lobby? Traitor briefings with answers disappear from phones.';
                  if (window.confirm(msg)) void act({ type: 'open_lobby' });
                }}
              >
                Open the lobby
              </button>
            </div>
          )}
        </div>
      )}

      {status === 'lobby' && (
        <div className={s.stack}>
          <div className={s.phaseName}>Lobby</div>
          {view.startCheck.problems.length > 0 && (
            <ul className={s.problems}>
              {view.startCheck.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {view.startCheck.warnings.length > 0 && (
            <ul className={s.warnings}>
              {view.startCheck.warnings.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className={s.row}>
            <button className={`${s.btnHuge} ${goClass(view, 'start')}`} disabled={busy || !view.startCheck.ok} onClick={() => run(() => act({ type: 'start' }))}>
              Start the game
            </button>
            <QuickTimingsButton view={view} act={act} />
          </div>
        </div>
      )}

      {status === 'in_game' && ph && (
        <div className={s.stack}>
          <div className={s.row}>
            <span className={s.phaseName}>
              {PHASE_LABEL[ph.phase]}
              {ph.questionIndex != null && ` · Q${ph.questionIndex + 1}`}
              {ph.table != null && ` · table ${ph.table}`}
              {beatInfo}
            </span>
            <div className={s.spacer} />
            {timer?.paused && <span className={s.badgeWarn}>Paused</span>}
            {timer?.waitingForHost && <span className={s.badgeWarn}>Waiting for you</span>}
            {!view.settings.autoRun && <span className={s.badge}>Manual running</span>}
          </div>
          <div className={s.row}>
            <span className={timer?.paused ? s.clockPaused : s.clock}>{timed ? formatClock(remaining) : '--:--'}</span>
            {view.everyoneIn ? (
              <button className={`${s.btnHuge} ${s.go}`} disabled={busy} onClick={() => run(() => act({ type: 'close_answers' }))}>
                {EVERYONE_IN}
              </button>
            ) : (
              <button className={`${s.btnHuge} ${goClass(view, 'next')}`} disabled={busy || !view.nextLabel} onClick={() => run(() => act({ type: 'next' }))}>
                {view.nextLabel ?? 'Next'}
              </button>
            )}
          </div>
          <div className={s.controlBar}>
            {view.canResume ? (
              <button className={`${s.btnPrimary} ${goClass(view, 'resume')}`} disabled={busy} onClick={() => run(() => act({ type: 'resume' }))}>
                Resume
              </button>
            ) : (
              <button className={s.btn} disabled={busy || !view.canPause} onClick={() => run(() => act({ type: 'pause' }))}>
                Pause
              </button>
            )}
            <button className={s.btn} disabled={busy || (!timed && !timer?.waitingForHost)} onClick={() => run(() => act({ type: 'add_time', seconds: 15 }))}>
              +15 s
            </button>
            <button className={s.btn} disabled={busy || !timed} onClick={() => run(() => act({ type: 'end_now' }))}>
              End now
            </button>
            <button
              className={s.btn}
              title={view.undoBlockedReason ?? 'Step back to the previous phase'}
              disabled={busy || !view.canUndo}
              onClick={() => {
                if (window.confirm('Step back to the previous phase? It comes back paused.')) void run(() => act({ type: 'undo' }));
              }}
            >
              Undo
            </button>
            {!view.canUndo && view.undoBlockedReason && <span className={`${s.muted} ${s.small}`}>Undo: {view.undoBlockedReason}</span>}
            <div className={s.spacer} />
            <button
              className={view.settings.soundOn ? s.btn : s.btnDanger}
              onClick={() => act({ type: 'update_settings', patch: { soundOn: !view.settings.soundOn } })}
            >
              {view.settings.soundOn ? 'Sound on' : 'Muted'}
            </button>
          </div>
        </div>
      )}

      {status === 'in_game' && !ph && <p className={s.muted}>Waiting for the game state…</p>}

      {status === 'ended' && (
        <div className={s.stack}>
          <div className={s.phaseName}>Game over</div>
          <p className={s.muted}>Open the Results tab to review and export, then delete the session.</p>
        </div>
      )}

      {(status === 'lobby' || status === 'ended') && (
        <div className={s.row} style={{ marginTop: 10 }}>
          <div className={s.spacer} />
          <button
            className={view.settings.soundOn ? s.btn : s.btnDanger}
            onClick={() => act({ type: 'update_settings', patch: { soundOn: !view.settings.soundOn } })}
          >
            {view.settings.soundOn ? 'Sound on' : 'Muted'}
          </button>
        </div>
      )}
    </div>
  );
}

function CurrentQuestion({ view }: { view: HostView }) {
  const q = view.currentQuestion;
  const ph = view.phase;
  // Outside question phases, show the question that comes next so the answer is always to hand.
  const upcoming =
    !q && view.playQuestions && ph && ph.phase !== 'ENDED' && ph.phase !== 'FINALE'
      ? view.playQuestions[view.questionResults.length] ?? null
      : null;
  const shown = q ?? upcoming;
  if (!shown) return null;
  return (
    <div className={s.card}>
      <div className={s.row}>
        <h2 className={s.h2} style={{ margin: 0 }}>
          {q ? 'Current question' : 'Next question'} {shown.index + 1} of {view.playQuestions?.length ?? 11}
        </h2>
        <span className={s.badge}>Round {shown.round}</span>
        <span className={s.badge}>{shown.value} points</span>
        <span className={shown.tag === 'knowable' ? s.badgeGold : s.badge}>{shown.tag}</span>
      </div>
      <p style={{ fontSize: 18, margin: '10px 0 0' }}>{shown.text}</p>
      <ul className={s.optionList}>
        {shown.options.map((o, i) => (
          <li key={i} className={i === shown.correctIndex ? s.optionCorrect : s.option}>
            {OPTION_LETTERS[i]}. {o} {i === shown.correctIndex && '✓'}
          </li>
        ))}
      </ul>
      {shown.funFact && <p className={`${s.muted} ${s.small}`}>Fun fact: {shown.funFact}</p>}
    </div>
  );
}

function LivePanel({ view }: { view: HostView }) {
  const live = view.live;
  const team = teamLookup(view);
  if (!live.kind) return null;
  const title =
    view.phase?.phase === 'TIEBREAK_QUESTION'
      ? 'Tie-break guesses'
      : view.phase?.phase === 'SPLITSTEAL_CHOOSE'
        ? 'Split or steal choices'
        : view.phase?.phase === 'TABLE_SUCCESSOR'
          ? 'Successors named'
      : ({ roles: 'Role check', answers: 'Answers', votes: 'Votes', decisions: 'Final decisions' } as Record<string, string>)[live.kind] ?? 'Live';
  const spreadOf = new Map((live.liveSpread ?? []).map((x) => [x.teamId, x.spread]));
  return (
    <div className={s.card}>
      <div className={s.row}>
        <h2 className={s.h2} style={{ margin: 0 }}>
          {title}: {live.done.length} of {live.done.length + live.waiting.length}
        </h2>
      </div>
      {live.liveCorrect && (
        <div className={s.row} style={{ margin: '8px 0' }}>
          {live.liveCorrect.map((x) => {
            const t = team(x.teamId);
            return (
              <span key={x.teamId} className={s.chip}>
                {t && <TeamDot colour={t.colour} />}
                {t?.name}: {x.correct} of {x.living} right so far
                <SpreadRow spread={spreadOf.get(x.teamId)} correctIndex={view.currentQuestion?.correctIndex} />
              </span>
            );
          })}
        </div>
      )}
      {live.waiting.length > 0 && (
        <>
          <div className={s.h3} style={{ marginTop: 8 }}>Waiting for</div>
          <div className={s.chips}>
            {live.waiting.map((w) => {
              const t = team(w.teamId);
              return (
                <span key={w.playerId} className={s.chipWait}>
                  {t && <TeamDot colour={t.colour} />}
                  {w.name}
                </span>
              );
            })}
          </div>
        </>
      )}
      {live.done.length > 0 && (
        <>
          <div className={s.h3} style={{ marginTop: 10 }}>Done</div>
          <div className={s.chips}>
            {live.done.map((d) => {
              const t = team(d.teamId);
              return (
                <span key={d.playerId} className={s.chipDone}>
                  {t && <TeamDot colour={t.colour} />}
                  {d.name}
                  {d.detail && <span className={s.muted}>{d.detail}</span>}
                </span>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function Pots({ view }: { view: HostView }) {
  return (
    <div className={s.card}>
      <h2 className={s.h2}>Pots</h2>
      <div className={s.row}>
        {view.teams.map((t) => (
          <span key={t.id} className={s.chip} style={{ fontSize: 16, padding: '6px 12px' }}>
            <TeamDot colour={t.colour} />
            <strong>{t.name}</strong> {t.potDisplay} · {t.living} living
            {t.startingSize != null && ` of ${t.startingSize}`}
          </span>
        ))}
      </div>
      {view.publicTraitorCount != null && (
        <p className={`${s.muted} ${s.small}`}>The room has been told there are {view.publicTraitorCount} traitors.</p>
      )}
    </div>
  );
}

function PlayersPanel({ view, act }: TabProps) {
  const { shown: held, control } = useRoleShown();
  const [newName, setNewName] = useState('');
  const team = teamLookup(view);
  const status = view.session.status;
  const ended = status === 'ended';
  const pending = view.joinRequests.filter((r) => r.status === 'pending');
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? 'Unknown';
  const successors = successorIds(view);
  // With eyes down there are no roles to replace until START draws them.
  const eyesDown = view.settings.briefingMode === 'eyes_down';
  const canAppoint =
    (!eyesDown && (status === 'published' || status === 'lobby')) ||
    (status === 'in_game' && (view.phase?.phase === 'BRIEFING' || view.phase?.phase === 'ROLES'));
  const order = { active: 0, watcher: 1, banished: 2, removed: 3 } as const;
  const players = [...view.players].sort(
    (a, b) => view.teams.findIndex((t) => t.id === a.teamId) - view.teams.findIndex((t) => t.id === b.teamId) || order[a.status] - order[b.status],
  );

  return (
    <div className={s.card}>
      <div className={s.row}>
        <h2 className={s.h2} style={{ margin: 0 }}>Players</h2>
        <div className={s.spacer} />
        {control}
      </div>
      <RejoinList view={view} act={act} />
      <div className={s.tableScroll}>
        <table className={s.table} style={{ marginTop: 10 }}>
          <tbody>
            {players.map((p) => {
              const t = team(p.teamId);
              return (
                <tr key={p.id} style={p.status === 'removed' ? { opacity: 0.5 } : undefined}>
                  <td style={{ width: 14 }}>{t && <TeamDot colour={t.colour} />}</td>
                  <td>
                    <InlineEdit value={p.name} maxLength={24} disabled={ended || p.status === 'removed'} onCommit={(name) => act({ type: 'rename_player', playerId: p.id, name })} />
                  </td>
                  <td>
                    {p.status === 'active' ? (
                      p.joinedAt == null ? (
                        <span className={s.badgeWarn}>not joined</span>
                      ) : p.connected ? (
                        <span className={s.badgeOk}>online</span>
                      ) : (
                        <span className={s.badgeBad}>offline</span>
                      )
                    ) : (
                      <span className={s.badge}>
                        {p.status}
                        {p.banishedAtTable ? ` at table ${p.banishedAtTable}` : ''}
                      </span>
                    )}
                    {p.isBot && <span className={s.badge}>bot</span>}
                    {p.addedLate && <span className={s.badge}>late</span>}
                  </td>
                  <td style={{ minWidth: 70 }}>
                    {held ? <RoleText role={p.role} /> : <span className={s.muted}>•••</span>}
                    {held && successors.has(p.id) && (
                      <span className={s.badge} title="Named as a successor by a banished traitor">
                        successor
                      </span>
                    )}
                  </td>
                  <td>
                    {p.status !== 'removed' && !ended && (
                      <button
                        className={s.btnSmall}
                        onClick={() => {
                          if (window.confirm(`Remove ${p.name} from the game? This cannot be undone.`)) void act({ type: 'remove_player', playerId: p.id });
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!ended && (
        <form
          className={s.row}
          style={{ marginTop: 12 }}
          onSubmit={async (e) => {
            e.preventDefault();
            const n = newName.trim();
            if (n && (await act({ type: 'add_player', name: n }))) setNewName('');
          }}
        >
          <input className={s.input} placeholder="Late arrival's name" maxLength={24} value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button className={s.btn} disabled={!newName.trim()}>Add late arrival</button>
        </form>
      )}
      {canAppoint && (
        <div className={s.row} style={{ marginTop: 10 }}>
          <button
            className={s.btnSmall}
            onClick={() => {
              if (window.confirm('Appoint a replacement traitor at random from the faithful players?')) void act({ type: 'appoint_replacement_traitor' });
            }}
          >
            Appoint a replacement traitor
          </button>
          <span className={`${s.muted} ${s.small}`}>Picked at random; you do not need to see roles.</span>
        </div>
      )}
      {view.log.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary className={s.muted}>Event log</summary>
          <div style={{ maxHeight: 240, overflow: 'auto' }} className={s.small}>
            {[...view.log]
              .reverse()
              .slice(0, 60)
              .map((l) => (
                <div key={l.seq} className={s.muted}>
                  {fmtDateTime(l.at)} · {l.action} · {l.actor}
                  {l.phase ? ` · ${l.phase}` : ''}
                </div>
              ))}
          </div>
        </details>
      )}
    </div>
  );
}


/** Rehearsal only, before START: timers for a game of about 10 minutes. */
export function QuickTimingsButton({ view, act }: TabProps) {
  const st = view.session.status;
  if (!view.session.isRehearsal || st === 'in_game' || st === 'ended') return null;
  return (
    <button className={s.btn} onClick={() => act({ type: 'apply_quick_timings' })} title="Shortens every timer for a quick rehearsal">
      Quick timings (about 10 minutes)
    </button>
  );
}
