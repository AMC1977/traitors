'use client';

import { useEffect, useState } from 'react';
import { formatClock, useCountdown } from '@/lib/client/countdown';
import { Login } from './HostHome';
import { QuickTimingsButton } from './RunConsole';
import { useHostSession } from './SessionConsole';
import { YourMove } from './YourMove';
import { PHASE_LABEL, TeamDot, teamLookup } from './ui';
import { goClass } from './YourMove';
import s from './host.module.css';

const PHONE_W = 360;
const PHONE_H = 720;
const GAP = 12;

/** Rehearsal harness: every player's real phone page side by side. */
export function TableView({ sessionId }: { sessionId: string }) {
  const { poll, view, act, toast, setToast, loginNeeded, setLoginNeeded } = useHostSession(sessionId);
  const remaining = useCountdown(view?.timer ?? null, poll.serverOffsetMs);
  const [autoZoom, setAutoZoom] = useState(0.45);
  const [zoom, setZoom] = useState<number | null>(null);

  useEffect(() => {
    const fit = () => {
      const w = window.innerWidth - 32 - GAP * 7;
      setAutoZoom(Math.max(0.3, Math.min(1, w / 8 / PHONE_W)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  if (loginNeeded) {
    return (
      <div className={s.page}>
        <Login onDone={() => setLoginNeeded(false)} />
      </div>
    );
  }
  if (!view) {
    return (
      <div className={s.page}>
        <div className={s.container}>
          {poll.error ? <p className={s.problems}>{poll.error.message}</p> : <p className={s.muted}>Loading the table…</p>}
        </div>
      </div>
    );
  }
  if (!view.session.isRehearsal) {
    return (
      <div className={s.page}>
        <div className={s.container}>
          <p>The table view is only for rehearsals.</p>
          <a className={s.btn} href={`/host/${encodeURIComponent(sessionId)}`}>Back to the console</a>
        </div>
      </div>
    );
  }

  const z = zoom ?? autoZoom;
  const team = teamLookup(view);
  const order = new Map(view.teams.map((t, i) => [t.id, i]));
  const house = view.mode === 'house';
  // House: one table; the host's phone (with the host controls) comes first.
  const players = view.players
    .filter((p) => p.personalPath && p.status !== 'removed')
    .sort((a, b) => (house ? Number(!!b.isHost) - Number(!!a.isHost) : (order.get(a.teamId) ?? 0) - (order.get(b.teamId) ?? 0)));
  const status = view.session.status;
  const ph = view.phase;
  const timed = !!view.timer && view.timer.endsAt != null;
  const autoCount = view.players.filter((p) => p.autoPlay).length;

  return (
    <div className={s.page}>
      <header className={s.tableBar}>
        <a href={`/host/${encodeURIComponent(sessionId)}`} className={s.brand} title="Back to the console">
          Table
        </a>
        <strong>{view.session.name}</strong>
        <span className={s.phaseName} style={{ fontSize: 17 }}>
          {ph ? PHASE_LABEL[ph.phase] : status === 'published' ? 'Briefings published' : 'Setting up'}
          {ph?.phase === 'EYES_DOWN' && ph.round != null && ` · round ${ph.round}`}
          {ph?.questionIndex != null && ` · Q${ph.questionIndex + 1}`}
        </span>
        {house && (
          <span className={s.muted}>
            Pot {view.teams[0]?.potDisplay ?? 0} of {view.settings.potTarget ?? 700}
          </span>
        )}
        <span className={s.clockSmall}>{timed ? formatClock(remaining) : ''}</span>
        {view.timer?.paused && <span className={s.badgeWarn}>Paused</span>}
        {view.timer?.waitingForHost && <span className={s.badgeWarn}>Waiting for you</span>}
        {status === 'lobby' && (
          <button className={`${s.btnPrimary} ${goClass(view, 'start')}`} disabled={!view.startCheck.ok} onClick={() => act({ type: 'start' })}>
            Start
          </button>
        )}
        {status === 'in_game' && (
          <>
            <button className={`${s.btnPrimary} ${goClass(view, 'next')}`} disabled={!view.nextLabel} onClick={() => act({ type: 'next' })}>
              {view.nextLabel ?? 'Next'}
            </button>
            {view.canResume ? (
              <button className={`${s.btn} ${goClass(view, 'resume')}`} onClick={() => act({ type: 'resume' })}>Resume</button>
            ) : (
              <button className={s.btn} disabled={!view.canPause} onClick={() => act({ type: 'pause' })}>Pause</button>
            )}
          </>
        )}
        <QuickTimingsButton view={view} act={act} />
        <div className={s.spacer} />
        <span className={`${s.muted} ${s.small}`}>
          {autoCount} of {view.players.filter((p) => p.isBot && p.status !== 'removed').length} on auto
        </span>
        <button className={s.btnSmall} onClick={() => act({ type: 'set_auto_play', playerId: null, on: true })}>All auto</button>
        <button className={s.btnSmall} onClick={() => act({ type: 'set_auto_play', playerId: null, on: false })}>All manual</button>
        <select
          className={s.select}
          value={zoom ?? ''}
          onChange={(e) => setZoom(e.target.value ? Number(e.target.value) : null)}
          aria-label="Phone size"
        >
          <option value="">Fit 8 across</option>
          <option value="0.6">60%</option>
          <option value="0.75">75%</option>
          <option value="1">100%</option>
        </select>
        <a className={s.btnSmall} href={view.session.screenPath} target="_blank" rel="noopener">Big screen</a>
      </header>
      <div style={{ padding: '12px 16px 0' }}>
        <YourMove
          view={view}
          act={act}
          serverOffsetMs={poll.serverOffsetMs}
          onGoSetup={() => (window.location.href = `/host/${encodeURIComponent(sessionId)}`)}
        />
      </div>
      <div className={s.tableGrid}>
        {players.map((p) => {
          const t = house ? undefined : team(p.teamId);
          return (
            <div key={p.id} className={s.phoneCard} style={{ width: PHONE_W * z }}>
              <div className={s.phoneMeta}>
                {t && <TeamDot colour={t.colour} />}
                <span className={s.phoneName}>{p.name}</span>
                {p.isHost && <span className={s.badgeGold} title="This phone has the host controls">Host</span>}
                {p.role === 'traitor' ? <span className={s.traitorBadge}>Traitor</span> : p.role ? <span className={s.badge}>Faithful</span> : null}
                {p.status !== 'active' && <span className={s.badgeWarn}>{p.status}</span>}
                {p.isBot && (
                  <label className={s.autoToggle}>
                    <input
                      type="checkbox"
                      checked={p.autoPlay}
                      onChange={(e) => act({ type: 'set_auto_play', playerId: p.id, on: e.target.checked })}
                    />
                    Auto
                  </label>
                )}
              </div>
              <div className={s.phoneFrame} style={{ width: PHONE_W * z + 4, height: PHONE_H * z + 4 }}>
                <iframe src={p.personalPath!} title={`${p.name}'s phone`} style={{ transform: `scale(${z})` }} />
              </div>
            </div>
          );
        })}
      </div>
      {toast && (
        <div className={s.toast} role="alert">
          <span>{toast}</span>
          <button className={s.btnSmall} onClick={() => setToast(null)}>Close</button>
        </div>
      )}
    </div>
  );
}
