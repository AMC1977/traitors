'use client';

import { useEffect, useRef, useState } from 'react';
import type { HostPanel as HostPanelData, HostPhoneAction, Phase, PlayerActionResponse, PlayerStatus } from '@/lib/types';
import type { PostResult } from './api';
import { hostErrorMessage, ONE_STEP } from './api';
import styles from './play.module.css';

export type HostAct = (action: HostPhoneAction, step: { seq: number | null; beat: number | null }) => Promise<PostResult<PlayerActionResponse>>;

/** Phases where the host is playing like everyone else: the panel starts folded away, so it never hides their own screen. */
const PLAYING_PHASES: ReadonlySet<Phase> = new Set<Phase>([
  'ROLES',
  'EYES_DOWN',
  'QUESTION_DISCUSS',
  'QUESTION_ANSWER',
  'QUESTION_REVEAL',
  'TABLE_VOTE',
  'TABLE_REVOTE',
  'VOTE_GRACE',
  'TABLE_SUCCESSOR',
  'ROLE_CHECK',
  'FINAL_DECISION',
]);

/** A tap this soon after the step changed was aimed at the old one. */
const JUST_CHANGED_MS = 500;
const EXTRA_SECONDS = 20;
const TOO_LATE_FOR_TIME = 'That step had just finished, so no time was added.';

function statusWord(status: PlayerStatus): string | null {
  if (status === 'banished') return 'banished';
  if (status === 'watcher') return 'watching';
  return null;
}

/**
 * House host's phone: control strip, coach, join requests and the player list.
 * Built only from HostPanel, which carries no hidden data.
 */
export function HostPanel({ panel, hostAct, onError }: { panel: HostPanelData; hostAct: HostAct; onError: (msg: string) => void }) {
  const playing = panel.phase != null && PLAYING_PHASES.has(panel.phase);
  // null = follow the default (open outside question phases); reset when that default flips.
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  useEffect(() => setUserOpen(null), [playing]);
  const open = userOpen ?? !playing;

  const [busy, setBusy] = useState<string | null>(null);
  const [confirmStart, setConfirmStart] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);

  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = Date.now();
  }, [panel.seq, panel.beat]);

  const run = async (key: string, action: HostPhoneAction): Promise<boolean> => {
    if (busy) return false;
    // The screen changed under their finger: they meant the step before this one.
    if (ONE_STEP.has(action.type) && Date.now() - shownAt.current < JUST_CHANGED_MS) {
      if (action.type === 'add_time') onError(TOO_LATE_FOR_TIME);
      return false;
    }
    setBusy(key);
    const res = await hostAct(action, { seq: panel.seq, beat: panel.beat });
    setBusy(null);
    if (res.ok) {
      if (action.type === 'add_time' && res.data.view.hostPanel?.seq !== panel.seq) onError(TOO_LATE_FOR_TIME);
      return true;
    }
    if (action.type === 'start' && res.error?.error === 'confirm_required') {
      setConfirmStart(res.error.message || 'Some names have not joined yet.');
      return false;
    }
    onError(hostErrorMessage(res.error, res.status));
    return false;
  };

  const requests = panel.joinRequests.length;
  const inLobby = panel.status === 'lobby';
  const ended = panel.status === 'ended';
  const pausedNow = panel.canResume;

  const badges: string[] = [];
  if (requests > 0) badges.push(`${requests} to approve`);
  if (pausedNow) badges.push('Paused');

  return (
    <section className={styles.hp} aria-label="Host controls">
      <button className={styles.hpBar} onClick={() => setUserOpen(!open)} aria-expanded={open}>
        <span>Host controls</span>
        {badges.map((b) => (
          <span key={b} className={styles.hpBadge}>
            {b}
          </span>
        ))}
        <span className={styles.hpChevron}>{open ? 'Hide' : 'Show'}</span>
      </button>
      {/* Outside the fold: during questions the panel is folded away. */}
      {panel.everyoneIn && (
        <button className={`${styles.hpBtn} ${styles.hpEveryone}`} disabled={busy != null} onClick={() => void run('everyone', { type: 'close_answers' })}>
          {busy === 'everyone' ? 'Sending…' : 'Everyone is in. Next question?'}
        </button>
      )}
      {!open && panel.canAddTime && panel.phase !== 'QUESTION_REVEAL' && (
        <button className={`${styles.hpBtn} ${styles.hpExtra}`} disabled={busy != null} onClick={() => void run('add', { type: 'add_time', seconds: EXTRA_SECONDS })}>
          {busy === 'add' ? 'Adding…' : `Need longer? Add ${EXTRA_SECONDS} seconds`}
        </button>
      )}
      {open && (
        <div className={styles.hpBody}>
          {!ended && (
            <div className={styles.hpStrip}>
              {inLobby ? (
                <button
                  className={`${styles.hpBtn} ${styles.hpWide}`}
                  disabled={!panel.canStart || busy != null}
                  onClick={async () => {
                    setConfirmStart(null);
                    await run('start', { type: 'start' });
                  }}
                >
                  {busy === 'start' ? 'Starting…' : 'Start'}
                </button>
              ) : (
                <button className={`${styles.hpBtn} ${styles.hpWide}`} disabled={!panel.canNext || busy != null} onClick={() => void run('next', { type: 'next' })}>
                  {busy === 'next' ? 'Sending…' : `Next${panel.nextLabel ? `: ${panel.nextLabel}` : ''}`}
                </button>
              )}
              {!inLobby && (
                <>
                  {panel.canResume ? (
                    <button className={styles.hpBtn} disabled={busy != null} onClick={() => void run('resume', { type: 'resume' })}>
                      Resume
                    </button>
                  ) : (
                    <button className={styles.hpBtn} disabled={!panel.canPause || busy != null} onClick={() => void run('pause', { type: 'pause' })}>
                      Pause
                    </button>
                  )}
                  <button className={styles.hpBtn} disabled={!panel.canAddTime || busy != null} onClick={() => void run('add', { type: 'add_time', seconds: EXTRA_SECONDS })}>
                    +{EXTRA_SECONDS} s
                  </button>
                  <button className={styles.hpBtn} disabled={!panel.canSkip || busy != null} onClick={() => void run('skip', { type: 'end_now' })}>
                    Skip
                  </button>
                </>
              )}
            </div>
          )}

          {inLobby && confirmStart && (
            <div className={styles.hpSection}>
              <p className={styles.hpProblem}>{confirmStart}</p>
              <button
                className={styles.hpBtn}
                disabled={busy != null}
                onClick={async () => {
                  if (await run('start', { type: 'start', force: true })) setConfirmStart(null);
                }}
              >
                Start without them
              </button>
              <button className={styles.hpBtn} disabled={busy != null} onClick={() => setConfirmStart(null)}>
                Wait for them
              </button>
            </div>
          )}

          {inLobby && panel.startProblems.length > 0 && (
            <div className={styles.hpSection}>
              <p className={styles.hpHead}>Before you can start</p>
              {panel.startProblems.map((p) => (
                <p key={p} className={styles.hpProblem}>
                  {p}
                </p>
              ))}
            </div>
          )}

          {inLobby && panel.notJoined.length > 0 && (
            <p className={styles.muted}>Not joined yet: {panel.notJoined.join(', ')}.</p>
          )}

          <div className={styles.hpSection}>
            <p className={styles.hpHead}>Now</p>
            <p className={styles.text}>{panel.coach.now}</p>
            <p className={styles.hpHead}>Next</p>
            <p className={styles.text}>{panel.coach.next}</p>
            {panel.coach.waiting.length > 0 && (
              <p className={styles.muted}>Waiting for: {panel.coach.waiting.join(', ')}</p>
            )}
          </div>

          {panel.coach.sayThis.length > 0 && (
            <div className={styles.hpSection}>
              <p className={styles.hpHead}>Say this</p>
              {panel.coach.sayThis.map((line, i) => (
                <p key={i} className={styles.hpSay}>
                  {line}
                </p>
              ))}
            </div>
          )}

          {requests > 0 && (
            <div className={styles.hpSection}>
              <p className={styles.hpHead}>Asking to join on a new phone</p>
              {panel.joinRequests.map((r) => (
                <div key={r.id} className={styles.hpRow}>
                  <span className={styles.hpRowName}>
                    {r.playerName}
                    <span className={styles.muted} style={{ display: 'block', fontWeight: 400, fontSize: 14 }}>
                      {r.deviceLabel || 'Unknown phone'}
                      {r.seenBefore ? ' · played before' : ''}
                    </span>
                  </span>
                  <button
                    className={`${styles.hpSmallBtn} ${styles.hpOk}`}
                    disabled={busy != null}
                    onClick={() => void run(`ok:${r.id}`, { type: 'approve_rejoin', requestId: r.id })}
                  >
                    Approve
                  </button>
                  <button className={styles.hpSmallBtn} disabled={busy != null} onClick={() => void run(`no:${r.id}`, { type: 'reject_rejoin', requestId: r.id })}>
                    Reject
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className={styles.hpSection}>
            <p className={styles.hpHead}>Players ({panel.players.length})</p>
            {panel.players.map((p) => {
              const joined = !panel.notJoined.includes(p.name);
              const extra = statusWord(p.status);
              return (
                <div key={p.id} className={styles.hpRow}>
                  <span className={styles.hpRowName}>
                    {p.name}
                    {p.isHost && <span className={styles.hpBadge} style={{ marginLeft: 8 }}>Host</span>}
                    <span style={{ display: 'block', fontWeight: 400, fontSize: 14 }}>
                      {!joined ? (
                        <span className={styles.hpOffline}>Not joined yet</span>
                      ) : p.connected ? (
                        <span className={styles.hpOnline}>Connected</span>
                      ) : (
                        <span className={styles.hpOffline}>Not connected</span>
                      )}
                      {extra && <span className={styles.muted}> · {extra}</span>}
                    </span>
                  </span>
                  {!p.isHost && !ended && removing !== p.id && (
                    <button className={styles.hpSmallBtn} disabled={busy != null} onClick={() => setRemoving(p.id)}>
                      Remove
                    </button>
                  )}
                  {removing === p.id && (
                    <>
                      <button
                        className={`${styles.hpSmallBtn} ${styles.hpDanger}`}
                        disabled={busy != null}
                        onClick={async () => {
                          await run(`rm:${p.id}`, { type: 'remove_player', playerId: p.id });
                          setRemoving(null);
                        }}
                      >
                        Yes, remove
                      </button>
                      <button className={styles.hpSmallBtn} disabled={busy != null} onClick={() => setRemoving(null)}>
                        Keep
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className={styles.hpSection}>
            <p className={styles.hpHead}>Big screen</p>
            <a className={styles.hpLink} href={`${origin}${panel.screenPath}`} target="_blank" rel="noopener noreferrer">
              Open the big screen
            </a>
            <p className={styles.muted} style={{ fontSize: 14, wordBreak: 'break-all' }}>
              Or type this on the TV: {origin}
              {panel.screenPath}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
