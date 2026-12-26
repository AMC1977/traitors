'use client';

import { useState } from 'react';
import type { CreateSessionResponse, HostView } from '@/lib/types';
import { api, errorText } from './api';
import s from './host.module.css';

/** Results tab: a new game with the same players, new roles and new questions. */
export function ReplayButton({ view, onError }: { view: HostView; onError: (msg: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  if (view.session.status !== 'ended' || view.session.isRehearsal) return null;
  return (
    <button
      className={s.btnPrimary}
      disabled={busy}
      title="Same players, new questions, traitors drawn again. These results are kept."
      onClick={async () => {
        setBusy(true);
        onError(null);
        try {
          const r = await api<CreateSessionResponse>(`/api/host/sessions/${encodeURIComponent(view.session.id)}/replay`, { method: 'POST', body: {} });
          window.location.href = `/host/${encodeURIComponent(r.sessionId)}`;
        } catch (e) {
          onError(errorText(e));
          setBusy(false);
        }
      }}
    >
      {busy ? 'Setting it up…' : view.replay ? 'Go to the new game' : 'Replay with the same players'}
    </button>
  );
}
