'use client';

import { useState } from 'react';
import type { HostView } from '@/lib/types';
import { formatClock, useCountdown } from '@/lib/client/countdown';
import { CoachPanel } from './CoachPanel';
import { QuickTimingsButton } from './RunConsole';
import { activeCount, beforeStart, HOUSE_MAX, HOUSE_MIN, HouseJoinCard, PresenceBadge } from './HouseSetup';
import { EVERYONE_IN, InlineEdit, PHASE_LABEL, RoleText, TabProps, useRoleShown } from './ui';
import { goClass, RejoinList } from './YourMove';
import s from './host.module.css';

/**
 * House party run console (TECH_SPEC 17.5). The host plays and runs the game from their phone,
 * so this is a backstop. While view.redacted, nothing hidden is shown: no roles, questions,
 * answers, votes or tie-breaks.
 */
export function HouseRun({ view, act, serverOffsetMs }: TabProps & { serverOffsetMs: number }) {
  return (
    <>
      <BackstopBanner view={view} />
      <CoachPanel view={view} act={act} />
      <div className={s.runGrid}>
        <div>
          <HouseControls view={view} act={act} serverOffsetMs={serverOffsetMs} />
          {view.session.status === 'lobby' && <HouseJoinCard view={view} act={act} />}
          <HouseLive view={view} />
          <PotCard view={view} />
        </div>
        <div>
          <HousePlayers view={view} act={act} />
        </div>
      </div>
    </>
  );
}

export function BackstopBanner({ view }: { view: HostView }) {
  if (view.session.isRehearsal) {
    return (
      <div className={s.backstop}>
        <div>
          <strong>House party rehearsal.</strong> Demo questions and simulated players, so roles show here. In a real house
          party this console shows no roles, questions or answers. Open the Table view to see the host&apos;s phone controls.
        </div>
      </div>
    );
  }
  return (
    <div className={s.backstop}>
      <div>
        <strong>You are playing, so play on your phone.</strong> Your phone has the controls: start, pause, add time, skip and
        rejoin approvals. This console is only a backstop if your phone gives out, and it never shows roles, questions or
        answers.
      </div>
    </div>
  );
}

export function PotBar({ pot, target }: { pot: number; target: number }) {
  const max = Math.max(target * 1.25, pot, 1);
  return (
    <div className={s.potBar} aria-label={`Pot ${pot} against a target of ${target}`}>
      <div className={s.potFill} style={{ width: `${Math.min(100, (pot / max) * 100)}%` }} />
      <div className={s.potTarget} style={{ left: `${(target / max) * 100}%` }} />
    </div>
  );
}

function PotCard({ view }: { view: HostView }) {
  const table = view.teams[0];
  if (!table) return null;
  const target = view.settings.potTarget ?? 550;
  return (
    <div className={s.card}>
      <div className={s.row}>
        <h2 className={s.h2} style={{ margin: 0 }}>Pot</h2>
        <strong style={{ fontSize: 20 }}>
          {table.potDisplay} <span className={s.muted}>of {target}</span>
        </strong>
        <div className={s.spacer} />
        <span className={`${s.muted} ${s.small}`}>
          {table.living} at the table{table.startingSize != null ? ` of ${table.startingSize}` : ''}
        </span>
      </div>
      <div style={{ marginTop: 10 }}>
        <PotBar pot={table.potDisplay} target={target} />
      </div>
      {view.publicTraitorCount != null && (
        <p className={`${s.muted} ${s.small}`}>
          The room has been told there {view.publicTraitorCount === 1 ? 'is 1 traitor' : `are ${view.publicTraitorCount} traitors`}.
        </p>
      )}
    </div>
  );
}

function HouseControls({ view, act, serverOffsetMs }: TabProps & { serverOffsetMs: number }) {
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
  const notJoined = view.players.filter((p) => p.status === 'active' && p.joinedAt == null);
  const n = activeCount(view);
  const beatInfo =
    ph?.tableBeats && ph.beatIndex != null && !view.redacted
      ? ` · beat ${ph.beatIndex + 1} of ${ph.tableBeats.length}`
      : ph?.finaleBeats && ph.beatIndex != null
        ? ` · beat ${ph.beatIndex + 1} of ${ph.finaleBeats.length}`
        : '';
  const soundBtn = (
    <button
      className={view.settings.soundOn ? s.btn : s.btnDanger}
      onClick={() => act({ type: 'update_settings', patch: { soundOn: !view.settings.soundOn } })}
    >
      {view.settings.soundOn ? 'Sound on' : 'Muted'}
    </button>
  );

  return (
    <div className={s.card}>
      {status === 'setup' && (
        <div className={s.stack}>
          <div className={s.phaseName}>The game has not started</div>
          <p className={s.muted}>
            When everyone is in the room, open the lobby so phones can join and the big screen shows the QR code. There is no
            publishing step in a house party.
          </p>
          <div>
            <button
              className={s.btnHuge}
              onClick={() => {
                if (window.confirm('Open the lobby? Phones can then join with the QR code.')) void act({ type: 'open_lobby' });
              }}
            >
              Open the lobby
            </button>
          </div>
        </div>
      )}

      {status === 'lobby' && (
        <div className={s.stack}>
          <div className={s.row}>
            <span className={s.phaseName}>Lobby</span>
            <span className={`${s.muted} ${s.small}`}>
              {n} at the table (needs {HOUSE_MIN} to {HOUSE_MAX})
            </span>
          </div>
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
          <p className={`${s.muted} ${s.small}`} style={{ margin: 0 }}>
            Normally you start from your phone. Starting draws the roles, with you in the draw.
          </p>
          <div className={s.row}>
            <button className={`${s.btnHuge} ${goClass(view, 'start')}`} disabled={busy || !view.startCheck.ok} onClick={() => run(() => act({ type: 'start' }))}>
              Start the game
            </button>
            {notJoined.length > 0 && (
              <button
                className={s.btn}
                disabled={busy}
                title={`Takes ${notJoined.map((p) => p.name).join(', ')} off the table`}
                onClick={() => {
                  const names = notJoined.map((p) => p.name).join(', ');
                  if (window.confirm(`Start without ${names}? Their names are taken off the table.`)) void run(() => act({ type: 'start', force: true }));
                }}
              >
                Start without them
              </button>
            )}
            <QuickTimingsButton view={view} act={act} />
            <div className={s.spacer} />
            {soundBtn}
          </div>
        </div>
      )}

      {status === 'in_game' && ph && (
        <div className={s.stack}>
          <div className={s.row}>
            <span className={s.phaseName}>
              {PHASE_LABEL[ph.phase]}
              {ph.phase === 'EYES_DOWN' && ph.round != null && ` · round ${ph.round}`}
              {ph.questionIndex != null && ` · Q${ph.questionIndex + 1}`}
              {ph.table != null && (ph.table === 3 ? ' · final vote' : ` · table ${ph.table}`)}
              {beatInfo}
            </span>
            <div className={s.spacer} />
            {timer?.paused && <span className={s.badgeWarn}>Paused</span>}
            {timer?.waitingForHost && <span className={s.badgeWarn}>Waiting for the host</span>}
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
            <button className={s.btn} disabled={busy || (!timed && !timer?.waitingForHost)} onClick={() => run(() => act({ type: 'add_time', seconds: 20 }))}>
              +20 s
            </button>
            <button className={s.btn} disabled={busy || !timed} title="End this phase now" onClick={() => run(() => act({ type: 'end_now' }))}>
              Skip
            </button>
            {view.canUndo && (
              <button
                className={s.btn}
                disabled={busy}
                title="Step back to the previous phase"
                onClick={() => {
                  if (window.confirm('Step back to the previous phase? It comes back paused.')) void run(() => act({ type: 'undo' }));
                }}
              >
                Undo
              </button>
            )}
            <div className={s.spacer} />
            {soundBtn}
          </div>
        </div>
      )}

      {status === 'in_game' && !ph && <p className={s.muted}>Waiting for the game state…</p>}

      {status === 'ended' && (
        <div className={s.stack}>
          <div className={s.phaseName}>Game over</div>
          <p className={s.muted}>The results have unlocked. Open the Results tab to see every role, then export and delete the session.</p>
        </div>
      )}
    </div>
  );
}

function HouseLive({ view }: { view: HostView }) {
  const live = view.live;
  if (!live.kind) return null;
  const title = view.phase?.phase === 'TABLE_SUCCESSOR' ? 'Successor named' : ({ roles: 'Role check', answers: 'Answers', votes: 'Votes', decisions: 'Final decisions' } as Record<string, string>)[live.kind] ?? 'Live';
  const correct = !view.redacted ? live.liveCorrect?.[0] : null;
  return (
    <div className={s.card}>
      <h2 className={s.h2} style={{ margin: 0 }}>
        {title}: {live.done.length} of {live.done.length + live.waiting.length}
      </h2>
      {correct && (
        <p className={`${s.small} ${s.muted}`}>
          {correct.correct} of {correct.living} right so far (rehearsal only)
        </p>
      )}
      {live.waiting.length > 0 && (
        <>
          <div className={s.h3} style={{ marginTop: 8 }}>Waiting for</div>
          <div className={s.chips}>
            {live.waiting.map((w) => (
              <span key={w.playerId} className={s.chipWait}>{w.name}</span>
            ))}
          </div>
        </>
      )}
      {live.done.length > 0 && (
        <>
          <div className={s.h3} style={{ marginTop: 10 }}>Done</div>
          <div className={s.chips}>
            {live.done.map((d) => (
              <span key={d.playerId} className={s.chipDone}>{d.name}</span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function HousePlayers({ view, act }: TabProps) {
  const redacted = view.redacted === true;
  const { shown, control } = useRoleShown();
  const [newName, setNewName] = useState('');
  const status = view.session.status;
  const ended = status === 'ended';
  const order = { active: 0, watcher: 1, banished: 2, removed: 3 } as const;
  const players = [...view.players].sort((a, b) => Number(!!b.isHost) - Number(!!a.isHost) || order[a.status] - order[b.status]);
  const roleKnown = !redacted && players.some((p) => p.role != null);

  return (
    <div className={s.card}>
      <div className={s.row}>
        <h2 className={s.h2} style={{ margin: 0 }}>Players</h2>
        <div className={s.spacer} />
        {roleKnown && control}
      </div>
      {redacted && <p className={`${s.muted} ${s.small}`}>Roles stay hidden from everyone, this console included, until the game ends.</p>}
      <RejoinList view={view} act={act} />
      <div className={s.tableScroll}>
        <table className={s.table} style={{ marginTop: 10 }}>
          <tbody>
            {players.map((p) => (
              <tr key={p.id} style={p.status === 'removed' ? { opacity: 0.5 } : undefined}>
                <td>
                  <InlineEdit
                    value={p.name}
                    maxLength={24}
                    disabled={ended || p.status === 'removed'}
                    onCommit={(name) => act({ type: 'rename_player', playerId: p.id, name })}
                  />
                </td>
                <td>
                  {p.isHost && <span className={s.badgeGold}>Host</span>}{' '}
                  {p.status === 'active' ? (
                    <PresenceBadge p={p} />
                  ) : (
                    <span className={s.badge}>
                      {p.status}
                      {p.banishedAtTable ? ` at table ${p.banishedAtTable}` : ''}
                    </span>
                  )}
                  {p.isBot && <span className={s.badge}>bot</span>}
                  {p.addedLate && <span className={s.badge}>late</span>}
                </td>
                {roleKnown && (
                  <td style={{ minWidth: 70 }}>{shown ? <RoleText role={p.role} /> : <span className={s.muted}>•••</span>}</td>
                )}
                <td>
                  {p.status !== 'removed' && !ended && (
                    <button
                      className={s.btnSmall}
                      onClick={() => {
                        const msg = beforeStart(view)
                          ? `Remove ${p.name} from the table?`
                          : `Remove ${p.name} from the game? They count as banished, with no role reveal. This cannot be undone.`;
                        if (window.confirm(msg)) void act({ type: 'remove_player', playerId: p.id });
                      }}
                    >
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!ended && (
        <form
          className={s.row}
          style={{ marginTop: 12 }}
          onSubmit={async (e) => {
            e.preventDefault();
            const name = newName.trim();
            if (name && (await act({ type: 'add_player', name }))) setNewName('');
          }}
        >
          <input className={s.input} placeholder={beforeStart(view) ? 'Name' : "Late arrival's name"} maxLength={24} value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button className={s.btn} disabled={!newName.trim()}>{beforeStart(view) ? 'Add' : 'Add late arrival'}</button>
        </form>
      )}
      {status === 'in_game' && (
        <p className={`${s.muted} ${s.small}`}>Late arrivals play as faithful until the first eyes down opens. After that they watch.</p>
      )}
    </div>
  );
}
