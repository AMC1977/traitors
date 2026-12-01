'use client';

import { useState } from 'react';
import type { HouseEnterRequest, HouseEnterResponse, JoinInfoResponse } from '@/lib/types';
import { getDeviceId } from '@/lib/client/device';
import { postJson } from './api';
import { MessageScreen } from './Simple';
import styles from './play.module.css';

export const HOUSE_ACCENT = '#c9a227';
export const houseAppStyle = { ['--accent' as string]: HOUSE_ACCENT } as React.CSSProperties;

const TOO_MANY = 'Too many tries. Wait a minute.';

/**
 * House party join: type a name (or tap a name the host added) and go. "I'm the host"
 * reveals the party PIN field (4 digits, shown on the console). A name already playing on another phone needs the
 * host's approval, which the caller runs through the normal join request.
 */
export function HouseJoin({
  code,
  info,
  onToken,
  onNeedsApproval,
  onReload,
}: {
  code: string;
  info: JoinInfoResponse;
  onToken: (token: string) => void;
  onNeedsApproval: (playerId: string, name: string) => void;
  onReload: () => void;
}) {
  const [name, setName] = useState('');
  const [asHost, setAsHost] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const partyName = info.partyName || info.sessionName;

  if (!info.open) {
    return (
      <div className={`${styles.app} ${styles.house}`} style={houseAppStyle}>
        <MessageScreen kicker={partyName} title="The host hasn't opened the lobby yet" lines={['Try again in a moment. If the game has already finished, there is nothing to join.']}>
          <button className={styles.primary} onClick={onReload}>
            Try again
          </button>
        </MessageScreen>
      </div>
    );
  }

  const unclaimed = info.players.filter((p) => p.claimed === false);
  const trimmed = name.trim();

  const submit = async () => {
    if (!trimmed || sending) return;
    if (asHost && !/^[0-9]{4}$/.test(passcode)) {
      setMessage('Enter the 4-digit party PIN from the console, or tap "I\'m not the host".');
      return;
    }
    setSending(true);
    setMessage(null);
    const body: HouseEnterRequest = { name: trimmed, deviceId: getDeviceId() };
    if (asHost) body.hostPin = passcode;
    const res = await postJson<HouseEnterResponse>(`/api/join/${code}/enter`, body);
    setSending(false);
    if (res.ok) {
      if ('token' in res.data && res.data.token) onToken(res.data.token);
      else if ('needsApproval' in res.data && res.data.needsApproval) onNeedsApproval(res.data.playerId, trimmed);
      else setMessage('That did not work. Try again.');
      return;
    }
    if (res.status === 429) setMessage(res.error?.message || TOO_MANY);
    else if (!res.error) setMessage('Could not reach the game. Check your signal and try again.');
    else setMessage(res.error.message && !/^HTTP \d+$/.test(res.error.message) ? res.error.message : 'That did not work. Try again.');
  };

  return (
    <div className={`${styles.app} ${styles.house}`} style={houseAppStyle}>
      <form
        className={styles.main}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className={styles.center} style={{ justifyContent: 'flex-start' }}>
          <p className={styles.kicker}>The Traitors Quiz</p>
          <h1 className={styles.big}>{partyName}</h1>
          {info.canJoinNew === false && (
            <p className={styles.muted}>
              The game is under way, so new players can only watch. Already playing? Enter the same name to carry on on this phone.
            </p>
          )}
          <div className={styles.form}>
            <label className={styles.kicker} htmlFor="house-name" style={{ textAlign: 'left' }}>
              Your name
            </label>
            <input
              id="house-name"
              className={styles.nameInput}
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, 24))}
              maxLength={24}
              autoComplete="given-name"
              autoCapitalize="words"
              enterKeyHint="go"
            />
            {unclaimed.length > 0 && (
              <>
                <p className={styles.muted} style={{ textAlign: 'left' }}>
                  On the list already? Tap your name.
                </p>
                <div className={styles.chips} style={{ justifyContent: 'flex-start' }}>
                  {unclaimed.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`${styles.chipButton} ${trimmed === p.name ? styles.chipOn : ''}`}
                      onClick={() => setName(p.name)}
                      aria-pressed={trimmed === p.name}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            {asHost && (
              <>
                <label className={styles.kicker} htmlFor="house-pass" style={{ textAlign: 'left' }}>
                  Party PIN (on the console)
                </label>
                <input
                  id="house-pass"
                  className={styles.nameInput}
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                  autoComplete="off"
                />
              </>
            )}
            {message && (
              <p className={styles.text} role="alert">
                {message}
              </p>
            )}
            <button className={styles.primary} type="submit" disabled={!trimmed || sending}>
              {sending ? 'Joining…' : asHost ? 'Join as the host' : 'Join'}
            </button>
            <button
              type="button"
              className={styles.textLink}
              onClick={() => {
                setAsHost(!asHost);
                setPasscode('');
                setMessage(null);
              }}
            >
              {asHost ? "I'm not the host" : "I'm the host"}
            </button>
            <a className={styles.link} href={`/rules/${code}`}>
              Read the rules
            </a>
          </div>
        </div>
      </form>
    </div>
  );
}
