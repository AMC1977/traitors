'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostAction, HostView, SessionStatus } from '@/lib/types';
import { usePoll } from '@/lib/client/usePoll';
import { errorText, HostApiError, postHostAction, STATUS_LABEL, type StepGuard } from './api';
import { Login } from './HostHome';
import { SetupTabs, type SetupTab } from './SetupTabs';
import { YourMove } from './YourMove';
import { RunConsole } from './RunConsole';
import { ResultsView } from './ResultsView';
import { HOUSE_TABS, HouseSetup } from './HouseSetup';
import { HouseRun } from './HouseRun';
import { HouseResults } from './HouseResults';
import { RolesHiddenContext, useHideRolesPref } from './ui';
import { OriginsCard } from './OriginsCard';
import s from './host.module.css';

const GUARDED = new Set(['start', 'next', 'end_now', 'close_answers']);

type MainTab = 'setup' | 'run' | 'results';

function defaultTab(status: SessionStatus): MainTab {
  if (status === 'setup' || status === 'published') return 'setup';
  if (status === 'ended') return 'results';
  return 'run';
}

/** Host view polling plus an action dispatcher with error toasts. */
export function useHostSession(sessionId: string) {
  const [loginNeeded, setLoginNeeded] = useState(false);
  const url = loginNeeded ? null : `/api/host/sessions/${encodeURIComponent(sessionId)}`;
  const poll = usePoll<HostView>(url, { since: true, intervalMs: 1000 });
  const [toast, setToast] = useState<string | null>(null);
  const { replace, refresh } = poll;
  const viewRef = useRef<HostView | null>(null);
  viewRef.current = poll.data;

  useEffect(() => {
    if (poll.error?.error === 'unauthorized') setLoginNeeded(true);
  }, [poll.error]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const act = useCallback(
    async (action: HostAction): Promise<boolean> => {
      // Guard stepping actions with the step we are showing (a stale press is ignored by the server).
      const ph = viewRef.current?.phase;
      const guard: StepGuard | undefined =
        GUARDED.has(action.type) && ph ? { expectSeq: ph.seq, ...(ph.beatIndex != null ? { expectBeat: ph.beatIndex } : {}) } : undefined;
      try {
        const { view: v, stale } = await postHostAction(sessionId, action, guard);
        replace(v);
        if (stale) refresh();
        return true;
      } catch (e) {
        if (e instanceof HostApiError && e.code === 'confirm_required' && (action.type === 'start' || action.type === 'next')) {
          if (window.confirm(`${e.message}`)) {
            try {
              const { view: v } = await postHostAction(sessionId, { type: 'start', force: true }, guard);
              replace(v);
              return true;
            } catch (e2) {
              setToast(errorText(e2));
              return false;
            }
          }
          return false;
        }
        if (e instanceof HostApiError && e.code === 'unauthorized') setLoginNeeded(true);
        setToast(errorText(e));
        refresh();
        return false;
      }
    },
    [sessionId, replace, refresh],
  );

  return { poll, view: poll.data, act, toast, setToast, loginNeeded, setLoginNeeded };
}

export function SessionConsole({ sessionId }: { sessionId: string }) {
  const { poll, view, act, toast, setToast, loginNeeded, setLoginNeeded } = useHostSession(sessionId);
  const [tab, setTab] = useState<MainTab | null>(null);
  const [setupTab, setSetupTab] = useState<SetupTab>('roster');
  const lastStatus = useRef<SessionStatus | null>(null);
  const [rolesHidden, setRolesHidden] = useHideRolesPref();

  // Follow the session status into the matching tab when it changes.
  useEffect(() => {
    if (!view) return;
    const st = view.session.status;
    if (lastStatus.current !== st) {
      const prev = lastStatus.current;
      lastStatus.current = st;
      if (prev === null || defaultTab(prev) !== defaultTab(st)) setTab(defaultTab(st));
    }
  }, [view]);

  if (loginNeeded) {
    return (
      <div className={s.page}>
        <header className={s.topbar}>
          <a href="/host" className={s.brand}>The Traitors Quiz</a>
        </header>
        <Login onDone={() => setLoginNeeded(false)} />
      </div>
    );
  }

  if (!view) {
    return (
      <div className={s.page}>
        <header className={s.topbar}>
          <a href="/host" className={s.brand}>The Traitors Quiz</a>
        </header>
        <div className={s.container}>
          {poll.error ? (
            <div className={s.card}>
              <p className={s.problems}>{poll.error.message}</p>
              <a className={s.btn} href="/host">Back to sessions</a>
            </div>
          ) : (
            <p className={s.muted}>Loading the session…</p>
          )}
        </div>
      </div>
    );
  }

  const current = tab ?? defaultTab(view.session.status);
  const house = view.mode === 'house';
  // Team party and house party have different setup tabs; fall back to each mode's first tab.
  const houseTab = HOUSE_TABS.some((t) => t.id === setupTab) ? setupTab : 'party';
  const teamsTab: SetupTab = setupTab === 'party' || setupTab === 'players' ? 'roster' : setupTab;

  return (
    <div className={s.page}>
      <header className={s.topbar}>
        <a href="/host" className={s.brand} title="All sessions">The Traitors Quiz</a>
        <strong>{view.session.name}</strong>
        {house && <span className={s.modeBadgeHouse}>House party</span>}
        {view.session.isRehearsal && <span className={s.badgeGold}>Rehearsal</span>}
        <span className={view.session.status === 'in_game' ? s.badgeOk : s.badge}>
          {STATUS_LABEL[view.session.status] ?? view.session.status}
        </span>
        <span className={s.muted}>
          Code <span className={s.mono}>{view.session.joinCode}</span>
        </span>
        <div className={s.spacer} />
        <nav className={s.mainTabs}>
          {(['setup', 'run', 'results'] as const).map((t) => (
            <button key={t} className={current === t ? s.mainTabActive : s.mainTab} onClick={() => setTab(t)}>
              {t === 'setup' ? 'Setup' : t === 'run' ? 'Run' : 'Results'}
            </button>
          ))}
        </nav>
        {!view.redacted && (
          <button className={rolesHidden ? s.btnGhost : s.btn} onClick={() => setRolesHidden(!rolesHidden)} title="Hidden roles show only while you hold a button">
            {rolesHidden ? 'Show roles' : 'Hide roles'}
          </button>
        )}
        {view.session.isRehearsal && (
          <a className={s.btn} href={`/host/${encodeURIComponent(view.session.id)}/table`} target="_blank" rel="noopener">
            Table view
          </a>
        )}
        <a className={s.btn} href={view.session.screenPath} target="_blank" rel="noopener">
          Big screen {view.session.screenConnected ? <span className={s.badgeOk}>connected</span> : <span className={s.badgeWarn}>not open</span>}
        </a>
        {!poll.online && <span className={s.badgeBad}>Reconnecting…</span>}
      </header>
      <RolesHiddenContext.Provider value={rolesHidden}>
      <div className={s.container}>
        {current !== 'results' && (
          <YourMove
            view={view}
            act={act}
            serverOffsetMs={poll.serverOffsetMs}
            onGoSetup={(t) => {
              setSetupTab(t);
              setTab('setup');
            }}
          />
        )}
        {house ? (
          <>
            {current === 'setup' && <HouseSetup view={view} act={act} tab={houseTab} setTab={setSetupTab} />}
            {current === 'run' && <HouseRun view={view} act={act} serverOffsetMs={poll.serverOffsetMs} />}
            {current === 'results' && <HouseResults view={view} act={act} />}
          </>
        ) : (
          <>
            {current === 'setup' && <SetupTabs view={view} act={act} tab={teamsTab} setTab={setSetupTab} />}
            {current === 'run' && <RunConsole view={view} act={act} serverOffsetMs={poll.serverOffsetMs} />}
            {current === 'results' && <ResultsView view={view} act={act} />}
          </>
        )}
        {current !== 'run' && <OriginsCard view={view} />}
      </div>
      </RolesHiddenContext.Provider>
      {toast && (
        <div className={s.toast} role="alert">
          <span>{toast}</span>
          <button className={s.btnSmall} onClick={() => setToast(null)}>Close</button>
        </div>
      )}
    </div>
  );
}
