'use client';

import { useEffect, useRef } from 'react';
import type { HostView } from '@/lib/types';
import type { ChecklistItem, HostAction } from '@/lib/types';
import { formatClock, useCountdown } from '@/lib/client/countdown';
import { runCoachAction } from './CoachPanel';
import type { SetupTab } from './SetupTabs';
import { EVERYONE_IN, type TabProps } from './ui';
import s from './host.module.css';

const CHECK_HINT: Record<ChecklistItem['id'], string> = {
  roster: 'Paste the guest list on the Roster tab.',
  teams: 'Check the teams: two or three, at least 4 players each.',
  questions: 'Fill all 11 slots on the Questions tab.',
  mix: 'Give each round a mix of knowable and unknowable questions.',
  rehearsal: 'Run a practice game with simulated players from the sessions list.',
  publish: 'Publishing draws the roles and creates everyone\'s private link.',
  links: 'Send each player their private link from the Publish tab.',
  source: 'Pick a blind draw, or load a sealed set by its code, on the Questions tab.',
  lobby: 'Open the lobby on the Join tab and put the big screen on the TV.',
  host: "On your own phone, scan the code, tap I'm the host and enter the party PIN shown on the Join tab.",
};

/** House checklist hints where they differ from the team party wording. */
const HOUSE_HINT: Partial<Record<ChecklistItem['id'], string>> = {
  roster: 'Everyone scans the QR code on their own phone and enters their name.',
  rehearsal: 'Run a house party rehearsal from the sessions list. It uses demo questions only.',
};

const CHECK_TAB: Record<ChecklistItem['id'], SetupTab | null> = {
  roster: 'roster',
  teams: 'teams',
  questions: 'questions',
  mix: 'questions',
  rehearsal: null,
  publish: 'publish',
  links: 'publish',
  source: 'questions',
  lobby: 'join',
  host: 'join',
};

/** House setup tabs for each checklist item. */
const HOUSE_TAB: Record<ChecklistItem['id'], SetupTab | null> = {
  ...CHECK_TAB,
  roster: 'players',
  rehearsal: null,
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
  /** Further rows shown under the headline (e.g. other pending rejoin requests). */
  extra?: React.ReactNode;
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
      <div className={s.moveText} style={move.buttons.length > 2 ? { flexBasis: '100%' } : undefined}>
        <div className={s.moveKicker}>{move.level === 'calm' ? 'Nothing to do' : 'Your move'}</div>
        <div className={s.moveMain} style={move.text.length > 90 ? { fontSize: 21 } : undefined}>
          {move.text}
        </div>
        {move.sub && <div className={s.moveSub}>{move.sub}</div>}
      </div>
      {move.level === 'calm' && timed && (
        <span className={s.moveClock}>
          {view.timer?.paused ? 'Paused ' : ''}
          {formatClock(remaining)}
        </span>
      )}
      {move.extra && <div style={{ flexBasis: '100%', order: 10 }}>{move.extra}</div>}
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

  // 1. Pending rejoin requests (seen-before phones first, then newest).
  const pending = pendingRequests(view);
  if (pending.length > 0) {
    const r = pending[0];
    return {
      key: `approve:${r.id}`,
      level: 'urgent',
      text: `Approve ${name(r.playerId)}'s rejoin`,
      sub: requestLine(view, r),
      buttons: [
        { label: 'Approve', onClick: () => void act({ type: 'approve_rejoin', requestId: r.id }) },
        { label: 'Reject', primary: false, onClick: () => void act({ type: 'reject_rejoin', requestId: r.id }) },
      ],
      extra: pending.length > 1 ? <RejoinList view={view} act={act} skipFirst /> : undefined,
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
      const sub = m.id === 'missing-players' ? 'Or wait: do nothing until they arrive.' : undefined;
      return { key: `coach:${m.id}`, level: 'urgent', text: m.text, sub, buttons };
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
    if (view.everyoneIn) {
      return {
        key: null,
        level: 'steady',
        text: 'Everyone has answered',
        sub: 'Skip to the reveal, or leave it and the timer runs as normal. They can still change their minds.',
        buttons: [{ label: EVERYONE_IN, onClick: () => void act({ type: 'close_answers' }) }],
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
    if (view.mode === 'house' && !view.session.isRehearsal) {
      return { key: null, level: 'calm', text: 'Nothing to do here. The game runs itself, and your phone has the controls.', sub: `Next: ${view.coach.next}`, buttons: [] };
    }
    return { key: null, level: 'calm', text: 'Nothing to do. The game runs itself.', sub: `Next: ${view.coach.next}`, buttons: [] };
  }

  // 5. Setup / published: the next unfinished checklist item.
  if (status === 'setup' || status === 'published') {
    const item = view.coach.checklist?.find((c) => c.current) ?? view.coach.checklist?.find((c) => !c.done);
    if (item) {
      const house = view.mode === 'house';
      const tab = (house ? HOUSE_TAB : CHECK_TAB)[item.id];
      const buttons: Btn[] = [];
      if (tab && onGoSetup) buttons.push({ label: 'Go there', onClick: () => onGoSetup(tab) });
      if (!tab) buttons.push({ label: 'Sessions list', onClick: () => (window.location.href = '/host') });
      const hint = (house ? HOUSE_HINT[item.id] : undefined) ?? CHECK_HINT[item.id];
      return { key: tab ? `setup:${tab}` : null, level: 'steady', text: item.label, sub: hint && hint !== item.label ? hint : undefined, buttons };
    }
    if (status === 'published') {
      return {
        key: 'setup:publish',
        level: 'steady',
        text: 'At the party, open the lobby',
        sub:
          view.settings.briefingMode === 'eyes_down'
            ? 'Phones switch from the rules to the game. Roles are drawn when you press Start.'
            : 'Traitor briefings with answers disappear from phones when you do.',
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

type Req = HostView['joinRequests'][number];

/** Pending rejoin requests, phones that have played before first, then newest. Expired ones are hidden. */
export function pendingRequests(view: HostView): Req[] {
  return view.joinRequests
    .filter((r) => r.status === 'pending')
    .sort((a, b) => Number(!!b.seenBefore) - Number(!!a.seenBefore) || b.createdAt - a.createdAt);
}

function ago(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 45) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  return `${Math.round(min / 60)} h ago`;
}

function requestLine(view: HostView, r: Req): string {
  const parts = [r.deviceLabel || 'Unknown phone', ago(view.serverNow - r.createdAt)];
  if (r.seenBefore) parts.push('this phone has played before');
  return parts.join(' · ');
}

/** Pending rejoin requests with device, age and a seen-before badge, each with Approve/Reject. */
export function RejoinList({ view, act, skipFirst }: TabProps & { skipFirst?: boolean }) {
  const list = pendingRequests(view).slice(skipFirst ? 1 : 0);
  if (list.length === 0) return null;
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? 'a player';
  return (
    <div className={s.stack} style={{ marginTop: 8 }}>
      {list.map((r) => (
        <div key={r.id} className={s.msgAction}>
          <span className={s.msgText}>
            Rejoin as <strong>{name(r.playerId)}</strong>{' '}
            <span className={s.muted}>
              {r.deviceLabel || 'Unknown phone'} · {ago(view.serverNow - r.createdAt)}
            </span>{' '}
            {r.seenBefore && <span className={s.badgeOk}>this phone has played before</span>}
          </span>
          <button className={`${s.btnPrimary} ${goClass(view, `approve:${r.id}`)}`} onClick={() => act({ type: 'approve_rejoin', requestId: r.id })}>
            Approve
          </button>
          <button className={s.btnSmall} onClick={() => act({ type: 'reject_rejoin', requestId: r.id })}>
            Reject
          </button>
        </div>
      ))}
    </div>
  );
}
