'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClaimResponse, PlayerAction, PlayerActionResponse, PlayerView } from '@/lib/types';
import { usePoll } from '@/lib/client/usePoll';
import { getDeviceId, playerHeaders, setStoredToken } from '@/lib/client/device';
import { actionErrorMessage, postJson } from './api';
import { useWakeLock } from './useWakeLock';
import { Header, TimerStrip } from './Chrome';
import { RulesOverlay } from './RulesOverlay';
import { ScreenSwitch, screenKey } from './ScreenSwitch';
import { JuryPanel } from './JuryPanel';
import { MessageScreen } from './Simple';
import styles from './play.module.css';

export type Act = (action: PlayerAction) => Promise<boolean>;

type ClaimState = 'pending' | 'done' | 'invalid';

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

  const doClaim = useCallback(async (): Promise<void> => {
    if (!deviceId) return;
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await postJson<ClaimResponse>('/api/play/claim', { deviceId }, playerHeaders(token, deviceId));
      if (res.ok) {
        replace(res.data.view);
        setClaim('done');
        return;
      }
      if (res.error?.error === 'unauthorized' || res.error?.error === 'not_found') {
        setClaim('invalid');
        return;
      }
      if (res.error) break; // a real server answer: polling will carry on
      await new Promise((r) => setTimeout(r, attempt === 0 ? 1000 : 2000));
    }
    setClaim('done');
  }, [deviceId, token, replace]);

  useEffect(() => {
    void doClaim();
  }, [doClaim]);

  const act: Act = useCallback(
    async (action) => {
      if (!headers) return false;
      const res = await postJson<PlayerActionResponse>('/api/play/action', { action }, headers);
      if (res.ok) {
        replace(res.data.view);
        return true;
      }
      showToast(actionErrorMessage(res.error));
      if (res.error?.error === 'moved') refresh();
      return false;
    },
    [headers, replace, refresh, showToast],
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

  const accent = view.screen.type === 'briefing' ? view.screen.teamColour : view.myTeam.colour;

  return (
    <div className={styles.app} style={{ ['--accent' as string]: accent } as React.CSSProperties}>
      {!poll.online && <div className={styles.banner}>Reconnecting…</div>}
      <Header view={view} onHelp={() => setRulesOpen(true)} />
      <TimerStrip view={view} serverOffsetMs={poll.serverOffsetMs} />
      {view.me.status === 'watcher' && (
        <p className={`${styles.status} ${styles.small}`} style={{ padding: '8px 16px 0' }}>
          You arrived after the game began, so you are watching this one.
        </p>
      )}
      <main className={styles.main}>
        <ScreenSwitch key={screenKey(view)} view={view} act={act} />
      </main>
      {view.jury && <JuryPanel jury={view.jury} act={act} />}
      {rulesOpen && <RulesOverlay code={view.joinCode} onClose={() => setRulesOpen(false)} />}
      {toast && (
        <div className={styles.toast} role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
