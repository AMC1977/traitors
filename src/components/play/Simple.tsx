'use client';

import type { NextUpTarget, PlayerView, RoleCheck } from '@/lib/types';
import { RoleCheckHold } from './RoleScreen';
import { RulesView } from '@/components/rules/RulesView';
import { useRules } from '@/components/rules/useRules';
import styles from './play.module.css';

export function MessageScreen({
  kicker,
  title,
  lines = [],
  children,
}: {
  kicker?: string;
  title: string;
  lines?: string[];
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.main}>
      <div className={styles.center}>
        {kicker && <p className={styles.kicker}>{kicker}</p>}
        <h1 className={styles.big}>{title}</h1>
        {lines.map((l, i) => (
          <p key={i} className={styles.muted}>
            {l}
          </p>
        ))}
        {children && <div style={{ width: '100%', marginTop: 12 }}>{children}</div>}
      </div>
    </div>
  );
}

/** A centred message inside the main area (header stays). */
export function Centre({ kicker, title, lines = [], children }: { kicker?: string; title: string; lines?: string[]; children?: React.ReactNode }) {
  return (
    <div className={styles.center}>
      {kicker && <p className={styles.kicker}>{kicker}</p>}
      <h1 className={styles.big}>{title}</h1>
      {lines.map((l, i) => (
        <p key={i} className={styles.muted}>
          {l}
        </p>
      ))}
      {children}
    </div>
  );
}

export function WithdrawnScreen({ house = false, partyName = '' }: { house?: boolean; partyName?: string }) {
  if (house) {
    return <Centre kicker={partyName} title="The host hasn't opened the lobby yet" lines={['Keep this page open. It updates by itself.']} />;
  }
  return (
    <Centre
      kicker="Not ready yet"
      title="Your briefing is not available right now"
      lines={['The games master is making changes. Keep this link: it updates by itself.']}
    />
  );
}

export function RemovedScreen({ house = false }: { house?: boolean }) {
  if (house) return <Centre kicker="Game over for you" title="You have left this game" lines={['The host has taken you out of this game. Thanks for playing.']} />;
  return <Centre kicker="Game over for you" title="You have left this game" lines={['The games master has taken you out of this game. Thanks for playing.']} />;
}

export function LobbyScreen({ view, teammates }: { view: PlayerView; teammates: string[] }) {
  const rules = useRules(view.joinCode);
  const house = view.mode === 'house';
  return (
    <>
      <div className={styles.center} style={{ flex: 'none' }}>
        <p className={styles.kicker}>{house ? view.house?.partyName ?? view.sessionName : view.sessionName}</p>
        <h1 className={styles.big}>You&apos;re in</h1>
        {house ? (
          <HouseLobbyLines teammates={teammates} isHost={view.house?.isHost === true} />
        ) : (
          <>
            <p className={styles.text}>
              You are on <strong>{view.myTeam.name}</strong>
              {teammates.length > 0 ? ' with:' : '.'}
            </p>
            {teammates.length > 0 && (
              <div className={styles.chips}>
                {teammates.map((n) => (
                  <span key={n} className={styles.chip}>
                    {n}
                  </span>
                ))}
              </div>
            )}
            <p className={styles.muted}>Wait here. The game starts when the games master presses start.</p>
          </>
        )}
      </div>
      <div className={styles.card}>
        <h2 className={styles.kicker} style={{ marginBottom: 4 }}>
          The rules
        </h2>
        {rules.status === 'ready' ? <RulesView rules={rules.rules.rules} headingLevel={3} /> : <p className={styles.muted}>Loading the rules…</p>}
      </div>
    </>
  );
}

function HouseLobbyLines({ teammates, isHost }: { teammates: string[]; isHost: boolean }) {
  return (
    <>
      <p className={styles.text}>{teammates.length > 0 ? 'At the table so far:' : 'You are the first one here.'}</p>
      {teammates.length > 0 && (
        <div className={styles.chips}>
          {teammates.map((n) => (
            <span key={n} className={styles.chip}>
              {n}
            </span>
          ))}
        </div>
      )}
      <p className={styles.muted}>
        {isHost
          ? 'You are the host. When everyone is in, press Start in the host controls.'
          : 'Wait here. The game starts when the host presses start.'}
      </p>
    </>
  );
}

export function ListenScreen({ traitorCount }: { traitorCount: number }) {
  return (
    <Centre
      kicker="Briefing"
      title="Listen to the games master"
      lines={[`There ${traitorCount === 1 ? 'is 1 traitor' : `are ${traitorCount} traitors`} in this game.`, 'Tap ? at any time to read the rules.']}
    />
  );
}

export function NextUpScreen({
  target,
  label,
  house = false,
  roleCheck = null,
}: {
  target: NextUpTarget;
  label: string;
  house?: boolean;
  roleCheck?: RoleCheck | null;
}) {
  const hint =
    house && target.kind === 'table'
      ? target.table === 3
        ? 'The table decides: end the game, or banish once more.'
        : 'The table decides who, if anyone, to banish.'
      : target.kind === 'round'
      ? 'Get ready to talk it over.'
      : target.kind === 'table'
        ? target.table === 3
          ? 'Your team decides: end the game, or banish once more.'
          : 'Your team decides who, if anyone, to banish.'
        : target.kind === 'tiebreak'
          ? 'First place is tied. One number question settles it.'
          : target.kind === 'splitsteal'
            ? 'First place is tied. Split or steal decides it.'
            : 'Look at the big screen.';
  return (
    <Centre kicker="Next up" title={label}>
      <p className={styles.muted}>{hint}</p>
      {roleCheck && <RoleCheckHold check={roleCheck} />}
    </Centre>
  );
}
