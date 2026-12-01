'use client';

import { useCallback, useEffect, useState } from 'react';
import type { JoinInfoResponse, JoinRequestCreated, JoinRequestStatusResponse, PlayerPollResponse } from '@/lib/types';
import { getDeviceId, getStoredToken, playerHeaders, setStoredToken } from '@/lib/client/device';
import { getJson, postJson } from './api';
import { MessageScreen } from './Simple';
import { HouseJoin, houseAppStyle } from './HouseJoin';
import styles from './play.module.css';

type Step =
  | { kind: 'checking' }
  | { kind: 'code'; message: string | null }
  | { kind: 'loading'; code: string }
  | { kind: 'pick'; code: string; info: JoinInfoResponse }
  | { kind: 'waiting'; code: string; name: string; playerId: string; requestId: string; secret: string; house?: boolean }
  | { kind: 'rejected'; code: string; name: string; house?: boolean }
  | { kind: 'expired'; code: string; name: string; playerId: string; house?: boolean };

const TOO_MANY = 'Too many tries. Wait a minute.';

const CODE_RE = /^[A-Z]{5}$/;

function goToGame(token: string) {
  window.location.replace(`/play/${encodeURIComponent(token)}`);
}

/** QR join: code entry, pick your name, wait for the games master to approve. */
export function JoinFlow({ initialCode }: { initialCode: string }) {
  const [step, setStep] = useState<Step>({ kind: 'checking' });
  const [codeInput, setCodeInput] = useState(initialCode);
  const [sending, setSending] = useState(false);

  const loadCode = useCallback(async (code: string) => {
    const c = code.trim().toUpperCase();
    if (!CODE_RE.test(c)) {
      setStep({ kind: 'code', message: 'A game code is five letters.' });
      return;
    }
    setStep({ kind: 'loading', code: c });
    const res = await getJson<JoinInfoResponse>(`/api/join/${c}`);
    if (res.ok) setStep({ kind: 'pick', code: c, info: res.data });
    else if (res.status === 429) setStep({ kind: 'code', message: TOO_MANY });
    else if (res.error?.error === 'not_found') setStep({ kind: 'code', message: 'No game has that code. Check the big screen.' });
    else setStep({ kind: 'code', message: 'Could not reach the game. Check your signal and try again.' });
  }, []);

  // A stored token for this game goes straight back in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = getStoredToken();
      if (token) {
        const res = await getJson<PlayerPollResponse>('/api/play/view', playerHeaders(token, getDeviceId()));
        if (cancelled) return;
        if (res.ok && 'kind' in res.data && res.data.kind === 'player') {
          if (!initialCode || res.data.joinCode.toUpperCase() === initialCode) {
            goToGame(token);
            return;
          }
        }
      }
      if (cancelled) return;
      if (initialCode) void loadCode(initialCode);
      else setStep({ kind: 'code', message: null });
    })();
    return () => {
      cancelled = true;
    };
  }, [initialCode, loadCode]);

  // Waiting for approval: poll every 2 s.
  useEffect(() => {
    if (step.kind !== 'waiting') return;
    const { code, requestId, secret, name, playerId, house } = step;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = async () => {
      const res = await getJson<JoinRequestStatusResponse>(
        `/api/join/${code}/request/${encodeURIComponent(requestId)}?secret=${encodeURIComponent(secret)}`,
      );
      if (stop) return;
      if (res.ok && res.data.status === 'approved' && res.data.playerToken) {
        setStoredToken(res.data.playerToken);
        goToGame(res.data.playerToken);
        return;
      }
      if (res.ok ? res.data.status === 'rejected' : res.error?.error === 'not_found') {
        setStep({ kind: 'rejected', code, name, house });
        return;
      }
      if (res.ok && res.data.status === 'expired') {
        setStep({ kind: 'expired', code, name, playerId, house });
        return;
      }
      timer = setTimeout(check, !res.ok && res.status === 429 ? 10000 : 2000);
    };
    timer = setTimeout(check, 2000);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [step]);

  const requestJoin = async (code: string, playerId: string, name: string, house = false) => {
    setSending(true);
    const res = await postJson<JoinRequestCreated>(`/api/join/${code}`, { playerId, deviceId: getDeviceId() });
    setSending(false);
    if (res.ok) {
      setStep({ kind: 'waiting', code, name, playerId, requestId: res.data.requestId, secret: res.data.requestSecret, house });
    } else if (res.status === 429) {
      setStep({ kind: 'code', message: TOO_MANY });
    } else if (res.error?.error === 'wrong_status') {
      setStep({ kind: 'code', message: house ? 'The host hasn\'t opened the lobby yet.' : 'This game is not open for joining right now.' });
    } else {
      setStep({ kind: 'code', message: res.error ? 'That did not work. Try again.' : 'Could not reach the game. Check your signal and try again.' });
    }
  };

  switch (step.kind) {
    case 'checking':
    case 'loading':
      return (
        <div className={styles.app}>
          <MessageScreen kicker="The Traitors Quiz" title="One moment…" />
        </div>
      );
    case 'code':
      return (
        <div className={styles.app}>
          <form
            className={styles.main}
            onSubmit={(e) => {
              e.preventDefault();
              void loadCode(codeInput);
            }}
          >
            <div className={styles.center}>
              <p className={styles.kicker}>The Traitors Quiz</p>
              <h1 className={styles.big}>Join the game</h1>
              <p className={styles.muted}>Type the five-letter code from the big screen.</p>
              <input
                className={styles.input}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5))}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                inputMode="text"
                aria-label="Game code"
                placeholder="ABCDE"
              />
              {step.message && <p className={styles.text}>{step.message}</p>}
              <button className={styles.primary} type="submit" disabled={codeInput.length !== 5}>
                Next
              </button>
              <a className={styles.link} href="/rules">
                Read the rules
              </a>
            </div>
          </form>
        </div>
      );
    case 'pick': {
      const { info, code } = step;
      if (info.mode === 'house') {
        return (
          <HouseJoin
            code={code}
            info={info}
            onToken={(token) => {
              setStoredToken(token);
              goToGame(token);
            }}
            onNeedsApproval={(playerId, name) => void requestJoin(code, playerId, name, true)}
            onReload={() => void loadCode(code)}
          />
        );
      }
      if (!info.open) {
        return (
          <div className={styles.app}>
            <MessageScreen kicker={info.sessionName} title="Not open yet" lines={['This game is not open for joining yet. Try again in a moment.']}>
              <button className={styles.primary} onClick={() => void loadCode(code)}>
                Try again
              </button>
            </MessageScreen>
          </div>
        );
      }
      return (
        <div className={styles.app}>
          <div className={styles.main}>
            <p className={styles.kicker}>{info.sessionName}</p>
            <h1 className={styles.big}>Who are you?</h1>
            <p className={styles.muted}>Tap your name. The games master will confirm it is you.</p>
            <div className={styles.options}>
              {info.players.map((p) => (
                <button key={p.id} className={styles.option} disabled={sending} onClick={() => void requestJoin(code, p.id, p.name)}>
                  <span className={styles.dot} style={{ background: p.teamColour }} />
                  <span style={{ flex: 1 }}>{p.name}</span>
                  <span className={styles.optMark}>{p.teamName}</span>
                </button>
              ))}
            </div>
            <p className={styles.muted}>Not on the list? Ask the games master to add you.</p>
          </div>
        </div>
      );
    }
    case 'waiting':
      if (step.house) {
        return (
          <div className={`${styles.app} ${styles.house}`} style={houseAppStyle}>
            <MessageScreen
              kicker="Nearly there"
              title="Waiting for the host"
              lines={[
                `${step.name} is already playing on another phone. Ask the host to approve this phone.`,
                'Keep this page open until they do.',
              ]}
            >
              <button className={styles.secondary} onClick={() => void loadCode(step.code)}>
                That is not me
              </button>
            </MessageScreen>
          </div>
        );
      }
      return (
        <div className={styles.app}>
          <MessageScreen
            kicker="Nearly there"
            title="Waiting for the games master"
            lines={[`You asked to join as ${step.name}. Keep this page open until they approve it.`]}
          >
            <button className={styles.secondary} onClick={() => void loadCode(step.code)}>
              That is not me
            </button>
          </MessageScreen>
        </div>
      );
    case 'expired':
      if (step.house) {
        return (
          <div className={`${styles.app} ${styles.house}`} style={houseAppStyle}>
            <MessageScreen kicker="Not approved yet" title="That request expired. Try again." lines={[`Ask the host again to approve this phone for ${step.name}.`]}>
              <button className={styles.primary} disabled={sending} onClick={() => void requestJoin(step.code, step.playerId, step.name, true)}>
                Ask again
              </button>
              <button className={styles.secondary} style={{ marginTop: 12 }} onClick={() => void loadCode(step.code)}>
                Use a different name
              </button>
            </MessageScreen>
          </div>
        );
      }
      return (
        <div className={styles.app}>
          <MessageScreen kicker="Not approved yet" title="That request expired. Try again." lines={[`Ask again to join as ${step.name}.`]}>
            <button className={styles.primary} disabled={sending} onClick={() => void requestJoin(step.code, step.playerId, step.name)}>
              Ask again
            </button>
            <button className={styles.secondary} style={{ marginTop: 12 }} onClick={() => void loadCode(step.code)}>
              Pick a different name
            </button>
          </MessageScreen>
        </div>
      );
    case 'rejected':
      if (step.house) {
        return (
          <div className={`${styles.app} ${styles.house}`} style={houseAppStyle}>
            <MessageScreen kicker="Not approved" title="The host said no" lines={[`The host did not approve this phone for ${step.name}. Speak to the host.`]}>
              <button className={styles.primary} onClick={() => void loadCode(step.code)}>
                Try again
              </button>
            </MessageScreen>
          </div>
        );
      }
      return (
        <div className={styles.app}>
          <MessageScreen kicker="Not approved" title="The games master said no" lines={[`Your request to join as ${step.name} was not approved. Speak to the games master.`]}>
            <button className={styles.primary} onClick={() => void loadCode(step.code)}>
              Try again
            </button>
          </MessageScreen>
        </div>
      );
  }
}
