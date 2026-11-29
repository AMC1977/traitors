'use client';

import { useEffect, useRef } from 'react';
import type { ChecklistItem, HostAction } from '@/lib/types';
import { formatClock, useCountdown } from '@/lib/client/countdown';
import { runCoachAction } from './CoachPanel';
import type { SetupTab } from './SetupTabs';
import type { TabProps } from './ui';
import s from './host.module.css';

const CHECK_TAB: Record<ChecklistItem['id'], SetupTab | null> = {
  roster: 'roster',
  teams: 'teams',
  questions: 'questions',
  mix: 'questions',
  rehearsal: null,
  publish: 'publish',
  links: 'publish',
};

interface Btn {
  label: string;
  onClick: () => void;
  primary?: boolean;
}

interface Move {
  /** Identifies the matching button elsewhere on the console (coloured green), or null. */
  key: string | null;
  /** urgent = flashing; steady = needs attention, no flashing; calm = nothing to do. */
  level: 'urgent' | 'steady' | 'calm';
  text: string;
  sub?: string;
  buttons: Btn[];
}

/**
 * The single most important thing for the games master right now, with one
 * big button that runs the same handler as the button elsewhere on the console.
 */
export function YourMove({
  view,
  act,
  serverOffsetMs,
  onGoSetup,
}: TabProps & { serverOffsetMs: number; onGoSetup?: (tab: SetupTab) => void }) {
  const remaining = useCountdown(view.timer, serverOffsetMs);
  const move = chooseMove(view, act, onGoSetup);
  const urgent = move.level === 'urgent';

  // Browser tab title.
  const baseTitle = useRef<string | null>(null);
  useEffect(() => {
    if (baseTitle.current === null) baseTitle.current = document.title.replace(/^● Your move · /, '');
    document.title = urgent ? `● Your move · ${baseTitle.current}` : baseTitle.current;
  }, [urgent]);
  useEffect(
    () => () => {
      if (baseTitle.current !== null) document.title = baseTitle.current;
    },
    [],
  );

  const timed = !!view.timer && view.timer.endsAt != null;
  const cls = move.level === 'urgent' ? s.moveUrgent : move.level === 'steady' ? s.moveSteady : s.moveCalm;
  return (
    <section className={cls} aria-live="polite" aria-label="Your move">
      <div className={s.moveText}>
        <div className={s.moveKicker}>{move.level === 'calm' ? 'Nothing to do' : 'Your move'}</div>
        <div className={s.moveMain}>{move.text}</div>
        {move.sub && <div className={s.moveSub}>{move.sub}</div>}
      </div>
      {move.level === 'calm' && timed && (
        <span className={s.moveClock}>
          {view.timer?.paused ? 'Paused ' : ''}
          {formatClock(remaining)}
        </span>
      )}
      {move.buttons.map((b, i) => (
        <button key={i} className={b.primary === false ? s.btn : `${s.moveBtn} ${move.key ? s.go : ''}`} onClick={b.onClick}>
          {b.label}
        </button>
      ))}
    </section>
  );
}

function chooseMove(view: TabProps['view'], act: TabProps['act'], onGoSetup?: (tab: SetupTab) => void): Move {
  const status = view.session.status;
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? 'a player';

  // 1. Pending rejoin requests.
  const pending = view.joinRequests.filter((r) => r.status === 'pending');
  if (pending.length > 0) {
    const r = pending[0];
    return {
      key: `approve:${r.id}`,
      level: 'urgent',
      text: `Approve ${name(r.playerId)}'s rejoin`,
      sub: `A phone is asking to play as ${name(r.playerId)}.${pending.length > 1 ? ` ${pending.length - 1} more waiting.` : ''}`,
      buttons: [
        { label: 'Approve', onClick: () => void act({ type: 'approve_rejoin', requestId: r.id }) },
        { label: 'Reject', primary: false, onClick: () => void act({ type: 'reject_rejoin', requestId: r.id }) },
      ],
    };
  }

  // 2/3. Coach messages that carry an action: problems first, then actions (includes missing players at start).
  for (const sev of ['problem', 'action'] as const) {
    const m = view.coach.messages.find((x) => x.severity === sev && x.actions.some((a) => a.kind === 'host_action'));
    if (m) {
      const buttons: Btn[] = [];
      for (const a of m.actions) {
        if (a.kind !== 'host_action') continue;
        const action: HostAction = a.action;
        buttons.push({ label: a.label, primary: buttons.length === 0, onClick: () => runCoachAction(action, a.label, act) });
      }
      return { key: `coach:${m.id}`, level: 'urgent', text: m.text, buttons };
    }
  }

  // 4. The game is waiting for the host.
  if (status === 'lobby') {
    return {
      key: view.startCheck.ok ? 'start' : null,
      level: 'urgent',
      text: view.startCheck.ok ? 'Start the game when the room is ready' : 'The game cannot start yet',
      sub: view.startCheck.ok ? view.coach.now : view.startCheck.problems.join(' '),
      buttons: view.startCheck.ok ? [{ label: 'Start the game', onClick: () => void act({ type: 'start' }) }] : [],
    };
  }
  if (status === 'in_game') {
    const t = view.timer;
    if (t?.paused && view.canResume) {
      return {
        key: 'resume',
        level: 'urgent',
        text: 'The game is paused',
        sub: 'Resume when the room is ready.',
        buttons: [{ label: 'Resume', onClick: () => void act({ type: 'resume' }) }],
      };
    }
    const untimedStep = !!t && t.endsAt == null && view.phase?.phase !== 'ENDED';
    if (view.nextLabel && (view.coach.nextNeedsHost || t?.waitingForHost || untimedStep)) {
      return {
        key: 'next',
        level: 'urgent',
        text: view.nextLabel,
        sub: view.coach.next,
        buttons: [{ label: view.nextLabel, onClick: () => void act({ type: 'next' }) }],
      };
    }
    return { key: null, level: 'calm', text: 'Nothing to do. The game runs itself.', sub: `Next: ${view.coach.next}`, buttons: [] };
  }

  // 5. Setup / published: the next unfinished checklist item.
  if (status === 'setup' || status === 'published') {
    const item = view.coach.checklist?.find((c) => c.current) ?? view.coach.checklist?.find((c) => !c.done);
    if (item) {
      const tab = CHECK_TAB[item.id];
      const buttons: Btn[] = [];
      if (tab && onGoSetup) buttons.push({ label: 'Go there', onClick: () => onGoSetup(tab) });
      if (!tab) buttons.push({ label: 'Sessions list', onClick: () => (window.location.href = '/host') });
      return { key: tab ? `setup:${tab}` : null, level: 'steady', text: item.label, sub: view.coach.next, buttons };
    }
    if (status === 'published') {
      return {
        key: 'setup:publish',
        level: 'steady',
        text: 'At the party, open the lobby',
        sub: 'Traitor briefings with answers disappear from phones when you do.',
        buttons: onGoSetup ? [{ label: 'Go there', onClick: () => onGoSetup('publish') }] : [],
      };
    }
    return { key: null, level: 'calm', text: 'Setup looks complete.', sub: view.coach.next, buttons: [] };
  }

  return {
    key: null,
    level: 'calm',
    text: 'Game over. Announce the winner, export the results, then delete the session.',
    buttons: [],
  };
}

const noop: TabProps['act'] = async () => false;

/** Key of the single recommended button right now (see Move.key), or null when nothing is needed. */
export function recommendedKey(view: TabProps['view']): string | null {
  const m = chooseMove(view, noop);
  return m.level === 'calm' ? null : m.key;
}

/** Class to add to a button when it is the recommended next press. */
export function goClass(view: TabProps['view'], key: string): string {
  return recommendedKey(view) === key ? s.go : '';
}
