'use client';

import { useState } from 'react';
import type { PlayerView, PlayReplayResponse } from '@/lib/types';
import { hostErrorMessage, postJson } from './api';
import styles from './play.module.css';

/** After the game: the house host sets up another one, and everyone else is led to it. */
export function ReplayCard({ view, headers, onError }: { view: PlayerView; headers: Record<string, string> | undefined; onError: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const r = view.replay;
  if (!r || (!r.path && !r.canCreate)) return null;

  const create = async () => {
    if (busy || !headers) return;
    setBusy(true);
    const res = await postJson<PlayReplayResponse>('/api/play/replay', {}, headers);
    if (res.ok) {
      window.location.assign(res.data.path);
      return;
    }
    setBusy(false);
    onError(hostErrorMessage(res.error, res.status));
  };

  return (
    <div className={`${styles.card} ${styles.cardAccent}`} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, margin: '12px 16px 0' }}>
      <p className={styles.text} style={{ fontWeight: 800 }}>{r.path ? 'Another game is ready' : 'Play another game?'}</p>
      <p className={styles.muted}>Same players, new questions. The traitors are drawn again.</p>
      {r.canCreate ? (
        <button className={styles.primary} disabled={busy} onClick={() => void create()}>
          {busy ? 'Setting it up…' : r.path ? 'Go to the new game' : 'Replay with the same players'}
        </button>
      ) : (
        <button className={styles.primary} onClick={() => window.location.assign(r.path!)}>
          Join the new game
        </button>
      )}
    </div>
  );
}
