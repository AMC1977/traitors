'use client';

import type { Phase, PlayerView } from '@/lib/types';
import { formatClock, useCountdown } from '@/lib/client/countdown';
import styles from './play.module.css';

/** Header: name, team, pot and the rules button. Never the role. */
export function Header({ view, onHelp }: { view: PlayerView; onHelp: () => void }) {
  if (view.mode === 'house' && view.house) return <HouseHeader view={view} house={view.house} onHelp={onHelp} />;
  const teamName = view.screen.type === 'briefing' ? view.screen.teamName : view.myTeam.name;
  return (
    <header className={styles.header}>
      <div className={styles.who}>
        <div className={styles.name}>{view.me.name}</div>
        <div className={styles.team}>
          <span className={styles.dot} aria-hidden="true" />
          <span>{teamName}</span>
        </div>
      </div>
      {view.me.status !== 'removed' && (
        <div className={styles.pot}>
          <div className={styles.potValue}>{view.myTeam.potDisplay}</div>
          <div className={styles.potLabel}>Team pot</div>
        </div>
      )}
      <button className={styles.help} onClick={onHelp} aria-label="Rules">
        ?
      </button>
    </header>
  );
}

/** House header: name, party name and the pot against the target. Never the role. */
function HouseHeader({ view, house, onHelp }: { view: PlayerView; house: NonNullable<PlayerView['house']>; onHelp: () => void }) {
  return (
    <header className={styles.header}>
      <div className={styles.who}>
        <div className={styles.name}>{view.me.name}</div>
        <div className={styles.team}>
          <span className={styles.dot} aria-hidden="true" />
          <span className={styles.ellipsis}>{house.partyName}</span>
        </div>
      </div>
      {view.me.status !== 'removed' && (
        <div className={styles.pot} aria-label={`Pot ${house.potDisplay} of a ${house.potTarget} target`}>
          <div className={styles.potValue}>
            {house.potDisplay}
            <span className={styles.potTarget}> / {house.potTarget}</span>
          </div>
          <div className={styles.potLabel}>Pot / target</div>
        </div>
      )}
      <button className={styles.help} onClick={onHelp} aria-label="Rules">
        ?
      </button>
    </header>
  );
}

const TIMER_LABELS: Partial<Record<Phase, string>> = {
  BRIEFING: 'Briefing',
  ROLES: 'Role check',
  NEXT_UP: 'Starting in',
  EYES_DOWN: 'Eyes down',
  QUESTION_DISCUSS: 'Discuss',
  QUESTION_ANSWER: 'Answer now',
  QUESTION_REVEAL: 'Next in',
  TABLE_DISCUSS: 'Talk it over',
  TABLE_VOTE: 'Vote',
  TABLE_REVOTE: 'Revote',
  VOTE_GRACE: 'Vote now',
  TABLE_SUCCESSOR: 'Naming a successor',
  ROLE_CHECK: 'Role check',
  FINAL_DECISION: 'Decide',
  TIEBREAK_QUESTION: 'Tie-break',
  SPLITSTEAL_TALK: 'Showdown',
  SPLITSTEAL_CHOOSE: 'Choose',
};

/** Countdown strip, driven by phase only (identical for every role). */
export function TimerStrip({ view, serverOffsetMs }: { view: PlayerView; serverOffsetMs: number }) {
  const ms = useCountdown(view.timer, serverOffsetMs);
  const label = view.phase ? TIMER_LABELS[view.phase] : undefined;
  if (!label || !view.timer || view.status !== 'in_game') return null;
  const timer = view.timer;
  let value: string;
  if (timer.paused) value = 'Paused';
  else if (timer.waitingForHost) value = 'Waiting';
  else value = formatClock(ms);
  if (!value) return null;
  const low = !timer.paused && !timer.waitingForHost && ms != null && ms <= 5000;
  return (
    <div className={styles.timer} role="timer" aria-live="off">
      <span>{label}</span>
      <span className={`${styles.clock} ${low ? styles.clockLow : ''}`}>{value}</span>
    </div>
  );
}
