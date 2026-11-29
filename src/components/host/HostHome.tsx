'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  CreateSessionRequest,
  CreateSessionResponse,
  HostMeResponse,
  OkResponse,
  QuestionSetsListResponse,
  QuestionSetSummary,
  SessionsListResponse,
  SessionSummary,
} from '@/lib/types';
import { api, errorText, fmtDateTime, STATUS_LABEL } from './api';
import s from './host.module.css';

export function HostHome() {
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    api<HostMeResponse>('/api/host/me')
      .then((r) => setAuthed(r.authed))
      .catch(() => setAuthed(false));
  }, []);

  return (
    <div className={s.page}>
      <header className={s.topbar}>
        <a href="/" className={s.brand}>The Traitors Quiz</a>
        <span className={s.muted}>Games master</span>
        <div className={s.spacer} />
        {authed && (
          <button
            className={s.btnGhost}
            onClick={async () => {
              await api<OkResponse>('/api/host/logout', { method: 'POST' }).catch(() => null);
              setAuthed(false);
            }}
          >
            Sign out
          </button>
        )}
      </header>
      {authed === null && <div className={s.container}><p className={s.muted}>Loading…</p></div>}
      {authed === false && <Login onDone={() => setAuthed(true)} />}
      {authed === true && <Sessions />}
    </div>
  );
}

export function Login({ onDone }: { onDone: () => void }) {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className={s.narrow}>
      <div className={s.card}>
        <h1 className={s.h1}>Games master</h1>
        <p className={s.muted}>Enter the passcode to open the console.</p>
        <form
          className={s.stack}
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await api<OkResponse>('/api/host/login', { method: 'POST', body: { passcode } });
              onDone();
            } catch (err) {
              setError(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <input
            className={s.inputWide}
            type="password"
            autoFocus
            autoComplete="current-password"
            placeholder="Passcode"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
          />
          <button className={s.btnPrimary} disabled={busy || !passcode}>Sign in</button>
          {error && <p className={s.problems}>{error}</p>}
        </form>
      </div>
    </div>
  );
}

function Sessions() {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [sets, setSets] = useState<QuestionSetSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('Christmas party');
  const [setId, setSetId] = useState<string>('starter');
  const [botCount, setBotCount] = useState(8);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<SessionsListResponse>('/api/host/sessions');
      setSessions(r.sessions);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void load();
    api<QuestionSetsListResponse>('/api/host/question-sets')
      .then((r) => setSets(r.sets))
      .catch(() => setSets([]));
  }, [load]);

  async function create(body: CreateSessionRequest) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<CreateSessionResponse>('/api/host/sessions', { method: 'POST', body });
      window.location.href = `/host/${encodeURIComponent(r.sessionId)}`;
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  async function duplicate(id: string, oldName: string) {
    const newName = window.prompt('Name for the copy', `${oldName} (copy)`);
    if (newName === null) return;
    try {
      await api<CreateSessionResponse>(`/api/host/sessions/${encodeURIComponent(id)}/duplicate`, {
        method: 'POST',
        body: { name: newName.trim() || undefined },
      });
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function remove(id: string, sName: string) {
    if (!window.confirm(`Delete "${sName}" and every player link in it? This cannot be undone.`)) return;
    try {
      await api<OkResponse>(`/api/host/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className={s.container}>
      <div className={s.grid2}>
        <div className={s.card}>
          <h2 className={s.h2}>New game</h2>
          <div className={s.stack}>
            <label className={s.label}>
              Session name
              <input className={s.inputWide} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className={s.label}>
              Start with questions from
              <select className={s.select} value={setId} onChange={(e) => setSetId(e.target.value)}>
                <option value="">No questions yet</option>
                {sets.length === 0 && <option value="starter">Starter bank</option>}
                {sets.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name} ({q.count})
                  </option>
                ))}
              </select>
            </label>
            <div className={s.row}>
              <button
                className={s.btnPrimary}
                disabled={busy || !name.trim()}
                onClick={() => create({ name: name.trim(), questionSetId: setId || null })}
              >
                Create session
              </button>
            </div>
          </div>
        </div>
        <div className={s.card}>
          <h2 className={s.h2}>Rehearsal</h2>
          <p className={s.muted}>
            A test game with simulated players. The briefings are published and the lobby is open, so you only press
            Start and watch every phase run, with the big screen open beside you.
          </p>
          <div className={s.row}>
            <label className={s.label}>
              Simulated players
              <input
                className={s.inputNum}
                type="number"
                min={8}
                max={24}
                value={botCount}
                onChange={(e) => setBotCount(Math.max(8, Math.min(24, Number(e.target.value) || 8)))}
              />
            </label>
            <button
              className={s.btn}
              disabled={busy}
              onClick={() => create({ name: 'Rehearsal', rehearsal: { players: botCount } })}
            >
              New rehearsal
            </button>
          </div>
        </div>
      </div>

      <div className={s.card}>
        <div className={s.row}>
          <h2 className={s.h2} style={{ margin: 0 }}>Sessions</h2>
          <div className={s.spacer} />
          <button className={s.btnSmall} onClick={() => void load()}>Refresh</button>
        </div>
        {error && <p className={s.problems}>{error}</p>}
        {sessions === null && <p className={s.muted}>Loading…</p>}
        {sessions?.length === 0 && <p className={s.muted}>No sessions yet. Create one above.</p>}
        {sessions?.map((x) => (
          <div key={x.id} className={s.sessionRow}>
            <a className={s.sessionName} href={`/host/${encodeURIComponent(x.id)}`}>
              {x.name}
            </a>
            {x.isRehearsal && <span className={s.badgeGold}>Rehearsal</span>}
            <span className={x.status === 'ended' ? s.badge : x.status === 'in_game' ? s.badgeOk : s.badgeWarn}>
              {STATUS_LABEL[x.status] ?? x.status}
            </span>
            <span className={`${s.muted} ${s.small}`}>
              {x.playerCount} players · code <span className={s.mono}>{x.joinCode}</span> · updated {fmtDateTime(x.updatedAt)}
            </span>
            <div className={s.spacer} />
            <a className={s.btnSmall} href={`/host/${encodeURIComponent(x.id)}`}>Open</a>
            <button className={s.btnSmall} onClick={() => duplicate(x.id, x.name)}>Duplicate</button>
            <button className={s.btnSmall} onClick={() => remove(x.id, x.name)}>Delete</button>
          </div>
        ))}
      </div>
    </div>
  );
}
