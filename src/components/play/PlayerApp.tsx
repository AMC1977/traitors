'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClaimResponse, HostPhoneAction, PlayerAction, PlayerActionResponse, PlayerView } from '@/lib/types';
import { usePoll } from '@/lib/client/usePoll';
import { getDeviceId, nextActionSeq, playerHeaders, setStoredToken } from '@/lib/client/device';
import { ActionQueue } from '@/lib/client/actionQueue';
import { actionErrorMessage, claimRetryDelayMs, claimShouldRetry, postHostAction, postJson } from './api';
import { useWakeLock } from './useWakeLock';
import { Header, TimerStrip } from './Chrome';
import { RulesOverlay } from './RulesOverlay';
import { ScreenSwitch, screenKey } from './ScreenSwitch';
import { JuryPanel } from './JuryPanel';
import { MessageScreen } from './Simple';
import { HostPanel } from './HostPanel';
import type { HostAct } from './HostPanel';
import { ReplayCard } from './ReplayCard';
import styles from './play.module.css';

export type Act = (action: PlayerAction) => Promise<boolean>;

type ClaimState = 'pending' | 'done' | 'invalid';

const HOUSE_ACCENT = '#c9a227';

/** The personal-link app: claim this device, poll the view, render one screen. */
export function PlayerApp({ token }: { token: string }) {
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [claim, setClaim] = useState<ClaimState>('pending');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setStoredToken(token);
    setDeviceId(getDeviceId());
  }, [token]);

  const headers = useMemo(() => (deviceId ? playerHeaders(token, deviceId) : undefined), [token, deviceId]);
  const poll = usePoll<PlayerView>(deviceId ? '/api/play/view' : null, { headers });
  const { replace, refresh } = poll;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  // Claim this device. Retries network, conflict and 5xx failures with backoff until it lands.
  const claimGen = useRef(0);
  const doClaim = useCallback(async (): Promise<void> => {
    if (!deviceId) return;
    const gen = ++claimGen.current;
    for (let attempt = 0; ; attempt++) {
      const res = await postJson<ClaimResponse>('/api/play/claim', { deviceId }, playerHeaders(token, deviceId));
      if (gen !== claimGen.current) return;
      if (res.ok) {
        replace(res.data.view);
        setClaim('done');
        return;
      }
      if (res.error?.error === 'unauthorized' || res.error?.error === 'not_found') {
        setClaim('invalid');
        return;
      }
      if (!claimShouldRetry(res.error, res.status)) {
        setClaim('done'); // a definite answer: polling carries on
        return;
      }
      await new Promise((r) => setTimeout(r, claimRetryDelayMs(attempt)));
      if (gen !== claimGen.current) return;
    }
  }, [deviceId, token, replace]);

  useEffect(() => {
    void doClaim();
    return () => {
      claimGen.current++; // stop a retry loop on unmount or change
    };
  }, [doClaim]);

  // Latest tap wins: one request per slot in flight, newest choice queued, increasing seq.
  const headersRef = useRef(headers);
  headersRef.current = headers;
  const queue = useMemo(
    () =>
      new ActionQueue(async (action) => {
        const h = headersRef.current;
        if (!h) return false;
        const res = await postJson<PlayerActionResponse>('/api/play/action', { action }, h);
        if (res.ok) {
          replace(res.data.view);
          return true;
        }
        showToast(actionErrorMessage(res.error, res.status));
        if (res.error?.error === 'moved') refresh();
        return false;
      }, nextActionSeq),
    [replace, refresh, showToast],
  );
  const act: Act = useCallback((action) => queue.submit(action), [queue]);

  // House host's control strip: one request per tap, the returned view replaces the cached one.
  const hostAct: HostAct = useCallback(
    async (action: HostPhoneAction, step: { seq: number | null; beat: number | null }) => {
      const h = headersRef.current;
      if (!h) return { ok: false, error: null };
      const res = await postHostAction(action, h, step);
      if (res.ok) replace(res.data.view);
      else if (res.error?.error === 'moved') refresh();
      return res;
    },
    [replace, refresh],
  );

  const view = poll.data;
  useWakeLock(view != null && (view.status === 'in_game' || view.status === 'lobby'));

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const unauthorized = claim === 'invalid' || (poll.error?.error === 'unauthorized' && !view);
  if (unauthorized) {
    return (
      <div className={styles.app}>
        <MessageScreen kicker="The Traitors Quiz" title="This link does not work" lines={['Ask the games master for your link again, or scan the QR code at the party.']} />
      </div>
    );
  }

  if (poll.moved && claim !== 'pending') {
    return (
      <div className={styles.app}>
        <MessageScreen
          kicker="The Traitors Quiz"
          title="Moved to another device"
          lines={['Your game is now open on another phone or browser. Only one can play at a time.']}
        >
          <button className={styles.primary} onClick={() => void doClaim()}>
            Use this phone instead
          </button>
        </MessageScreen>
      </div>
    );
  }

  if (!view) {
    return (
      <div className={styles.app}>
        {!poll.online && <div className={styles.banner}>Reconnecting…</div>}
        <MessageScreen kicker="The Traitors Quiz" title="Connecting…" lines={['Keep this page open.']} />
      </div>
    );
  }

  const house = view.mode === 'house';
  // House: the single "Table" team's colour means nothing, so a neutral gold accent.
  const accent = house ? HOUSE_ACCENT : view.screen.type === 'briefing' ? view.screen.teamColour : view.myTeam.colour;

  return (
    <div className={`${styles.app} ${house ? styles.house : ''}`} style={{ ['--accent' as string]: accent } as React.CSSProperties}>
      {!poll.online && <div className={styles.banner}>Reconnecting…</div>}
      <Header view={view} onHelp={() => setRulesOpen(true)} />
      {view.me.status !== 'removed' && view.screen.type !== 'removed' && <TimerStrip view={view} serverOffsetMs={poll.serverOffsetMs} />}
      <ReplayCard view={view} headers={headers} onError={showToast} />
      {house && view.hostPanel && <HostPanel panel={view.hostPanel} hostAct={hostAct} onError={showToast} />}
      {view.me.status === 'watcher' && (
        <p className={`${styles.status} ${styles.small}`} style={{ padding: '8px 16px 0' }}>
          You arrived after the game began, so you are watching this one.
        </p>
      )}
      <main className={styles.main}>
        <ScreenSwitch key={screenKey(view)} view={view} act={act} />
      </main>
      {/* One list of names at a time: the jury list waits while they name a successor. */}
      {view.jury && !(view.screen.type === 'successor' && view.screen.naming) && <JuryPanel jury={view.jury} act={act} house={house} />}
      {rulesOpen && <RulesOverlay code={view.joinCode} onClose={() => setRulesOpen(false)} />}
      {toast && (
        <div className={styles.toast} role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
