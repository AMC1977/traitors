'use client';

import { useEffect, useState } from 'react';
import type { HostView, Settings, TimerSettingKey } from '@/lib/types';
import { copyText } from './api';
import { CoachPanel } from './CoachPanel';
import { QuickTimingsButton } from './RunConsole';
import { RulesTab, type SetupTab } from './SetupTabs';
import { InlineEdit, NumberField, TabProps } from './ui';
import { QrImage, useJoinUrl } from '../screen/QrImage';
import { RejoinList, recommendedKey } from './YourMove';
import s from './host.module.css';

/**
 * House party setup (TECH_SPEC 17). Replaces the team party setup tabs when view.mode === 'house'.
 * Never shows question text, answers or roles while the view is redacted.
 */

export const HOUSE_TABS: { id: SetupTab; label: string }[] = [
  { id: 'party', label: 'Party' },
  { id: 'questions', label: 'Questions' },
  { id: 'settings', label: 'Settings' },
  { id: 'players', label: 'Players' },
  { id: 'rules', label: 'Rules wording' },
  { id: 'join', label: 'Join and lobby' },
];

export const HOUSE_NAME_MAX = 40;
export const HOUSE_MIN = 5;
export const HOUSE_MAX = 8;
export const HOST_JOIN_LINE = "On your own phone, scan the code, tap I'm the host and enter the party PIN below.";

const HOUSE_PLACEHOLDERS = [
  'traitorsHouse',
  'tickLine',
  'traitors',
  'potTarget',
  'eyesDownSeconds',
  'discussSeconds',
  'answerSeconds',
  'revealSeconds',
  'tableDiscussSeconds',
  'voteSeconds',
  'revoteSeconds',
  'finalDecisionSeconds',
  'questions',
  'round3Multiplier',
];

/** Settings and the question source can change until the game starts. */
export function beforeStart(view: HostView): boolean {
  return view.session.status === 'setup' || view.session.status === 'lobby';
}

export function activeCount(view: HostView): number {
  return view.players.filter((p) => p.status === 'active').length;
}

export function hostPlayer(view: HostView) {
  return view.players.find((p) => p.isHost && p.status !== 'removed') ?? null;
}

export function HouseSetup({ view, act, tab, setTab }: TabProps & { tab: SetupTab; setTab: (t: SetupTab) => void }) {
  const current = HOUSE_TABS.some((t) => t.id === tab) ? tab : 'party';
  const rec = recommendedKey(view);
  return (
    <>
      <CoachPanel view={view} act={act} />
      <div className={s.tabs}>
        {HOUSE_TABS.map((t) => (
          <button
            key={t.id}
            className={current === t.id ? s.tabActive : s.tab}
            onClick={() => setTab(t.id)}
            style={rec === `setup:${t.id}` ? { color: '#22c55e', borderBottomColor: '#22c55e' } : undefined}
          >
            {t.label}
          </button>
        ))}
      </div>
      {current === 'party' && <PartyTab view={view} act={act} setTab={setTab} />}
      {current === 'questions' && <SourceTab view={view} act={act} />}
      {current === 'settings' && <HouseSettingsTab view={view} act={act} />}
      {current === 'players' && <HousePlayersTab view={view} act={act} />}
      {current === 'rules' && <RulesTab view={view} act={act} placeholders={HOUSE_PLACEHOLDERS} />}
      {current === 'join' && <HouseJoinTab view={view} act={act} />}
    </>
  );
}

// ---------------------------------------------------------------------------

function sourceLine(view: HostView): string {
  const src = view.houseSource ?? { kind: 'blind', sealed: null };
  if (src.kind === 'demo' || view.session.isRehearsal) return 'Demo questions (rehearsal only)';
  if (src.kind === 'sealed') return src.sealed ? `Sealed set "${src.sealed.name}" (code ${src.sealed.code})` : 'Sealed set (not loaded)';
  const base = view.settings.familySafeOnly === false ? 'Blind draw from the whole bank' : 'Blind draw, family-safe questions only';
  return view.settings.christmasQuestions === false ? `${base}, no Christmas questions` : base;
}

function PartyTab({ view, act, setTab }: TabProps & { setTab: (t: SetupTab) => void }) {
  const editable = beforeStart(view);
  const n = activeCount(view);
  const host = hostPlayer(view);
  return (
    <div className={s.grid2}>
      <div className={s.card}>
        <h2 className={s.h2}>Party name</h2>
        <InlineEdit
          className={s.inputWide}
          value={view.session.name}
          maxLength={HOUSE_NAME_MAX}
          placeholder="Sam's house party"
          disabled={!editable}
          onCommit={(name) => act({ type: 'rename_session', name })}
        />
        <p className={`${s.muted} ${s.small}`}>
          {editable
            ? `Up to ${HOUSE_NAME_MAX} characters. It shows on the big screen, every phone, the join screen and the rules page. You can change it until the game starts.`
            : 'The name is fixed now that the game has started.'}
        </p>
      </div>
      <div className={s.card}>
        <h2 className={s.h2}>How a house party works</h2>
        <ul className={s.small} style={{ margin: 0, paddingLeft: 18 }}>
          <li>One table of {HOUSE_MIN} to {HOUSE_MAX}. You play too, and you run the game from your own phone.</li>
          <li>The roles are drawn when the game starts, with you in the draw. Nobody, including this console, sees them until the end.</li>
          <li>The questions come from a blind draw or a sealed set, so you never see them.</li>
          <li>Use this console to set up and as a backstop if your phone gives out.</li>
        </ul>
      </div>
      <div className={s.card}>
        <h2 className={s.h2}>At a glance</h2>
        <table className={s.table}>
          <tbody>
            <tr>
              <td>Questions</td>
              <td>{sourceLine(view)}</td>
              <td><button className={s.btnSmall} onClick={() => setTab('questions')}>Change</button></td>
            </tr>
            <tr>
              <td>Players</td>
              <td>
                {n} of {HOUSE_MIN} to {HOUSE_MAX}
              </td>
              <td><button className={s.btnSmall} onClick={() => setTab('players')}>Players</button></td>
            </tr>
            <tr>
              <td>Host</td>
              <td>{host ? `${host.name}${host.joinedAt != null ? '' : ' (not joined)'}` : 'Nobody has joined as the host yet'}</td>
              <td><button className={s.btnSmall} onClick={() => setTab('join')}>Join</button></td>
            </tr>
            <tr>
              <td>Pot target</td>
              <td>{view.settings.potTarget ?? 550}</td>
              <td><button className={s.btnSmall} onClick={() => setTab('settings')}>Settings</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

const CODE_RE = /[^A-Za-z]/g;

function SourceTab({ view, act }: TabProps) {
  const src = view.houseSource ?? { kind: 'blind' as const, sealed: null };
  const editable = beforeStart(view);
  const [choice, setChoice] = useState<'blind' | 'sealed'>(src.kind === 'sealed' ? 'sealed' : 'blind');
  const [code, setCode] = useState(src.sealed?.code ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (src.kind === 'sealed') setChoice('sealed');
  }, [src.kind]);

  if (view.session.isRehearsal || src.kind === 'demo') {
    return (
      <div className={s.card}>
        <h2 className={s.h2}>Questions</h2>
        <p>This rehearsal uses the demo questions.</p>
        <p className={`${s.muted} ${s.small}`}>
          They are a fixed practice set that is never used in a real game, so rehearsing tells you nothing about the real
          questions. A real house party uses a blind draw or a sealed set.
        </p>
      </div>
    );
  }

  const familySafe = view.settings.familySafeOnly !== false;
  const christmas = view.settings.christmasQuestions !== false;
  const sealed = src.kind === 'sealed' ? src.sealed : null;

  return (
    <div className={s.grid2}>
      <div className={s.card}>
        <h2 className={s.h2}>Where the questions come from</h2>
        <p className={`${s.muted} ${s.small}`}>
          You are playing, so you must not see the questions. This console never shows them. Pick one of these.
        </p>
        <div className={s.modeChoice} role="radiogroup" aria-label="Question source">
          <button
            type="button"
            role="radio"
            aria-checked={choice === 'blind'}
            disabled={!editable}
            className={choice === 'blind' ? s.modeOptionActive : s.modeOption}
            onClick={() => {
              setChoice('blind');
              if (src.kind !== 'blind') void act({ type: 'set_house_source', kind: 'blind' });
            }}
          >
            <strong>Blind draw</strong>
            <span className={s.small}>11 questions picked from the bank when the game starts.</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={choice === 'sealed'}
            disabled={!editable}
            className={choice === 'sealed' ? s.modeOptionActive : s.modeOption}
            onClick={() => setChoice('sealed')}
          >
            <strong>Sealed set</strong>
            <span className={s.small}>11 questions written by someone who is not playing.</span>
          </button>
        </div>

        {choice === 'blind' && (
          <div className={s.stack}>
            <label className={s.check}>
              <input
                type="checkbox"
                checked={familySafe}
                disabled={!editable}
                onChange={(e) => act({ type: 'update_settings', patch: { familySafeOnly: e.target.checked } })}
              />
              <span>
                <strong>Family-safe questions only</strong>{' '}
                <span className={`${s.muted} ${s.small}`}>Recommended when children are playing.</span>
              </span>
            </label>
            <label className={s.check}>
              <input
                type="checkbox"
                checked={christmas}
                disabled={!editable}
                onChange={(e) => act({ type: 'update_settings', patch: { christmasQuestions: e.target.checked } })}
              />
              <span>
                <strong>Include Christmas questions</strong>{' '}
                <span className={`${s.muted} ${s.small}`}>Turn off for a party at any other time of year.</span>
              </span>
            </label>
            <p className={`${s.muted} ${s.small}`}>
              The draw keeps a mix of questions you could know and questions nobody could, puts the hardest in round 3, and
              avoids questions used in earlier games on this site.
            </p>
            {src.kind === 'blind' && <span className={s.badgeOk}>In use: blind draw</span>}
          </div>
        )}

        {choice === 'sealed' && (
          <div className={s.stack}>
            <form
              className={s.row}
              onSubmit={async (e) => {
                e.preventDefault();
                if (code.length !== 6) return;
                setBusy(true);
                try {
                  await act({ type: 'set_house_source', kind: 'sealed', code });
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className={s.label}>
                Sealed set code
                <input
                  className={`${s.input} ${s.mono}`}
                  value={code}
                  maxLength={6}
                  placeholder="ABCDEF"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={!editable}
                  style={{ letterSpacing: '0.2em', textTransform: 'uppercase', width: 140 }}
                  onChange={(e) => setCode(e.target.value.replace(CODE_RE, '').toUpperCase().slice(0, 6))}
                />
              </label>
              <button className={s.btnPrimary} disabled={!editable || busy || code.length !== 6}>
                {sealed && sealed.code === code ? 'Reload' : 'Load set'}
              </button>
            </form>
            {sealed ? (
              <div className={s.qItem}>
                <div className={s.row}>
                  <strong>{sealed.name}</strong>
                  <span className={s.badge}>code {sealed.code}</span>
                  <span className={s.badge}>{sealed.count} questions</span>
                  {sealed.problems.length === 0 ? <span className={s.badgeOk}>Ready to play</span> : <span className={s.badgeBad}>Not playable yet</span>}
                </div>
                {sealed.problems.length > 0 && (
                  <>
                    <ul className={s.problems}>
                      {sealed.problems.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                    <p className={`${s.muted} ${s.small}`}>
                      Ask the author to fix these on their edit link, then press Reload. The set is read again when the game starts.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <p className={`${s.muted} ${s.small}`}>No sealed set loaded. Until you load one, the game uses a blind draw.</p>
            )}
          </div>
        )}
        {!editable && <p className={`${s.muted} ${s.small}`}>The questions are fixed now that the game has started.</p>}
      </div>
      <div className={s.card}>
        <h2 className={s.h2}>Getting a sealed set</h2>
        <ol className={s.small} style={{ margin: 0, paddingLeft: 18 }}>
          <li>Ask someone who is not playing to open <a href="/author" target="_blank" rel="noopener">/author</a> on this site.</li>
          <li>They write 11 questions in play order (4 for round 1, 4 for round 2, 3 for round 3) and save.</li>
          <li>They send you the 6-letter code. Keep their private edit link to themselves.</li>
          <li>Enter the code here. You see only the set&apos;s name, how many questions it has and whether it is ready.</li>
        </ol>
        <div className={s.row} style={{ marginTop: 10 }}>
          <button
            className={s.btnSmall}
            onClick={() => {
              if (typeof window !== 'undefined') void copyText(`${window.location.origin}/author`);
            }}
          >
            Copy the author page link
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

const HOUSE_TIMERS: { key: TimerSettingKey; label: string; min: number; max: number }[] = [
  { key: 'rolesSeconds', label: 'Roles at the start', min: 10, max: 300 },
  { key: 'eyesDownSeconds', label: 'Eyes down (before each round)', min: 10, max: 300 },
  { key: 'discussSeconds', label: 'Question discussion', min: 5, max: 300 },
  { key: 'answerSeconds', label: 'Last answers (after the discussion)', min: 5, max: 120 },
  { key: 'revealSeconds', label: 'Question reveal', min: 3, max: 120 },
  { key: 'tableDiscussSeconds', label: 'Round table discussion (tables 1 and 2)', min: 10, max: 600 },
  { key: 'finalDiscussSeconds', label: 'Final vote discussion', min: 10, max: 600 },
  { key: 'voteSeconds', label: 'Vote', min: 5, max: 180 },
  { key: 'revoteSeconds', label: 'Revote', min: 5, max: 180 },
  { key: 'voteGraceSeconds', label: 'Extra time for missing votes', min: 5, max: 120 },
  { key: 'successorSeconds', label: 'Naming a successor', min: 5, max: 120 },
  { key: 'roleCheckSeconds', label: 'Role check after round tables 1 and 2', min: 3, max: 60 },
  { key: 'finalDecisionSeconds', label: 'Final decision (end or banish)', min: 5, max: 180 },
  { key: 'revealBeatSeconds', label: 'Vote reveal beat', min: 2, max: 30 },
  { key: 'finaleBeatSeconds', label: 'Finale beat', min: 2, max: 60 },
];

const TIMER_FALLBACK: Partial<Record<TimerSettingKey, number>> = { eyesDownSeconds: 45, voteGraceSeconds: 20, successorSeconds: 20, roleCheckSeconds: 15 };

function HouseSettingsTab({ view, act }: TabProps) {
  const st = view.settings;
  const ended = view.session.status === 'ended';
  const editable = beforeStart(view);
  const patch = (p: Partial<Settings>) => act({ type: 'update_settings', patch: p });
  const toggle = (key: 'autoRun' | 'manualReveals' | 'soundOn', label: string, help: string) => (
    <label className={s.check}>
      <input type="checkbox" checked={st[key]} disabled={ended} onChange={(e) => patch({ [key]: e.target.checked })} />
      <span>
        <strong>{label}</strong> <span className={`${s.muted} ${s.small}`}>{help}</span>
      </span>
    </label>
  );
  return (
    <div className={s.grid2}>
      <div className={s.card}>
        <h2 className={s.h2}>Game</h2>
        <div className={s.stack}>
          <label className={s.label}>
            Pot target
            <NumberField value={st.potTarget ?? 550} min={100} max={1400} step={10} disabled={!editable} onCommit={(v) => patch({ potTarget: v })} />
          </label>
          <p className={`${s.muted} ${s.small}`} style={{ margin: 0 }}>
            The pot must reach this for anyone to win. The most a table can score is 1,400. Pure guesswork averages
            about 350, and less after each banishment, so a table needs its own knowledge or its traitors&apos; help. Tune it after a rehearsal.
          </p>
          <p className={`${s.muted} ${s.small}`} style={{ margin: 0 }}>
            Traitors: 1 with 5 players, 2 with 6 to 8. They are drawn when the game starts.
          </p>
          {view.session.isRehearsal && (
            <div className={s.row}>
              <QuickTimingsButton view={view} act={act} />
            </div>
          )}
          <label className={s.label}>
            The traitor&apos;s green tick
            <select
              className={s.select}
              disabled={ended}
              value={st.traitorTick ?? 'always'}
              onChange={(e) => patch({ traitorTick: e.target.value as 'always' | 'hold' | 'off' })}
            >
              <option value="always">Always on during the question</option>
              <option value="hold">Only while they hold the question</option>
              <option value="off">Off</option>
            </select>
            <span className={`${s.muted} ${s.small}`}>
              A small green tick beside the right answer, on traitors&apos; phones only. &quot;Hold&quot; is safer if people sit close together.
            </span>
          </label>
          {toggle('autoRun', 'Automatic running', 'Phases move on by themselves. Off: every step waits for Next.')}
          {toggle('manualReveals', 'Manual reveals', 'Vote and finale reveals wait for a tap on Next.')}
          {toggle('soundOn', 'Sound', 'The big screen plays short sound effects.')}
        </div>
      </div>
      <div className={s.card}>
        <h2 className={s.h2}>Timers (seconds)</h2>
        <p className={`${s.muted} ${s.small}`}>A change applies from the next phase. Eyes down always runs its full time.</p>
        <table className={s.table}>
          <tbody>
            {HOUSE_TIMERS.map((t) => (
              <tr key={t.key}>
                <td>{t.label}</td>
                <td>
                  <NumberField
                    value={st[t.key] ?? TIMER_FALLBACK[t.key] ?? 0}
                    min={t.min}
                    max={t.max}
                    disabled={ended}
                    onCommit={(v) => patch({ [t.key]: v })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Joined / connected badge for a house player. */
export function PresenceBadge({ p }: { p: HostView['players'][number] }) {
  if (p.status === 'removed') return <span className={s.badge}>removed</span>;
  if (p.joinedAt == null) return <span className={s.badgeWarn}>not joined</span>;
  return p.connected ? <span className={s.badgeOk}>connected</span> : <span className={s.badgeBad}>offline</span>;
}

function HousePlayersTab({ view, act }: TabProps) {
  const status = view.session.status;
  const ended = status === 'ended';
  const [newName, setNewName] = useState('');
  const players = view.players.filter((p) => p.status !== 'removed');
  const n = activeCount(view);
  const full = n >= HOUSE_MAX;
  return (
    <div className={s.grid2}>
      <div className={s.card}>
        <h2 className={s.h2}>Add names (optional)</h2>
        <p className={`${s.muted} ${s.small}`}>
          Guests can simply scan the QR code and type their name. Adding names here lets them pick theirs instead. A name
          nobody has claimed when you start is taken off the table.
        </p>
        {!ended && (
          <form
            className={s.row}
            onSubmit={async (e) => {
              e.preventDefault();
              const name = newName.trim();
              if (name && (await act({ type: 'add_player', name }))) setNewName('');
            }}
          >
            <input className={s.input} value={newName} maxLength={24} placeholder="Name" disabled={full} onChange={(e) => setNewName(e.target.value)} />
            <button className={s.btn} disabled={full || !newName.trim()}>Add</button>
          </form>
        )}
        {full && <p className={`${s.muted} ${s.small}`}>The table is full at {HOUSE_MAX}.</p>}
      </div>
      <div className={s.card}>
        <h2 className={s.h2}>
          At the table: {n} <span className={`${s.muted} ${s.small}`}>(needs {HOUSE_MIN} to {HOUSE_MAX})</span>
        </h2>
        {players.length === 0 && <p className={s.muted}>Nobody yet. Open the lobby and let everyone scan the code.</p>}
        <table className={s.table}>
          <tbody>
            {players.map((p) => (
              <tr key={p.id}>
                <td>
                  <InlineEdit value={p.name} maxLength={24} disabled={ended} onCommit={(name) => act({ type: 'rename_player', playerId: p.id, name })} />
                </td>
                <td>
                  {p.isHost && <span className={s.badgeGold}>Host</span>} <PresenceBadge p={p} />
                  {p.status !== 'active' && <span className={s.badge}>{p.status}</span>}
                  {p.isBot && <span className={s.badge}>bot</span>}
                  {p.addedLate && <span className={s.badge}>late</span>}
                </td>
                <td>
                  {!ended && (
                    <button
                      className={s.btnSmall}
                      onClick={() => {
                        const msg =
                          status === 'setup' || status === 'lobby'
                            ? `Remove ${p.name} from the table?`
                            : `Remove ${p.name}? They leave the game for good.`;
                        if (window.confirm(msg)) void act({ type: 'remove_player', playerId: p.id });
                      }}
                    >
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/** QR, join link, big-screen link and the host instruction. Used in setup and in the lobby. */
export function HouseJoinCard({ view, act }: TabProps) {
  const url = useJoinUrl(view.session.joinCode);
  const [copied, setCopied] = useState(false);
  const host = hostPlayer(view);
  const status = view.session.status;
  return (
    <div className={s.card}>
      <h2 className={s.h2}>Join</h2>
      <div className={s.backstop} style={{ marginBottom: 12 }}>
        <div>
          <strong>You are the host and a player.</strong>
          <div>{HOST_JOIN_LINE}</div>
          {status !== 'ended' && (
            <div className={s.row} style={{ marginTop: 8, alignItems: 'center', gap: 12 }}>
              <span className={`${s.small} ${s.muted}`}>Party PIN</span>
              <span className={s.joinCode} style={{ letterSpacing: '0.3em' }}>{view.hostPin ?? '----'}</span>
              <button
                className={s.btnSmall}
                onClick={() => {
                  if (window.confirm('Make a new party PIN? The old one stops working; a host already joined stays the host.')) void act({ type: 'set_host_pin' });
                }}
              >
                New PIN
              </button>
            </div>
          )}
          <div className={`${s.small} ${s.muted}`} style={{ marginTop: 4 }}>
            Only the host needs the PIN. If your phone dies, rejoin the same way and you get your seat back.
          </div>
          <div className={`${s.small} ${s.muted}`} style={{ marginTop: 4 }}>
            {host
              ? host.joinedAt != null
                ? `${host.name} has joined as the host.`
                : `${host.name} is the host but has not joined yet.`
              : 'Nobody has joined as the host yet.'}
          </div>
        </div>
      </div>
      <div className={s.rowTop}>
        <div className={s.qrBox}>{url && <QrImage text={url} />}</div>
        <div className={s.stack}>
          <div className={s.joinCode}>{view.session.joinCode}</div>
          {url && <code className={`${s.mono} ${s.small}`}>{url}</code>}
          {url && (
            <button
              className={s.btnSmall}
              onClick={async () => {
                if (await copyText(url)) {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }
              }}
            >
              {copied ? 'Copied' : 'Copy join link'}
            </button>
          )}
          <a className={s.btn} href={view.session.screenPath} target="_blank" rel="noopener">
            Open the big screen
          </a>
          <span className={view.session.screenConnected ? s.badgeOk : s.badgeWarn}>
            Big screen {view.session.screenConnected ? 'connected' : 'not connected'}
          </span>
          {status === 'setup' && <span className={`${s.muted} ${s.small}`}>The code works once the lobby is open.</span>}
        </div>
      </div>
      {view.joinRequests.some((r) => r.status === 'pending') && (
        <>
          <h3 className={s.h3} style={{ marginTop: 16 }}>Waiting for approval</h3>
          <RejoinList view={view} act={act} />
        </>
      )}
    </div>
  );
}

function HouseJoinTab({ view, act }: TabProps) {
  const status = view.session.status;
  const players = view.players.filter((p) => p.status !== 'removed');
  const joined = players.filter((p) => p.joinedAt != null).length;
  return (
    <>
      {status === 'setup' && (
        <div className={s.card}>
          <h2 className={s.h2}>Open the lobby</h2>
          <p className={s.muted}>
            There are no briefings to publish in a house party. When everyone is in the room, open the lobby, put the big
            screen on the TV and let everyone scan the code. You can still change the settings and questions until you start.
          </p>
          <button
            className={s.btnHuge}
            onClick={() => {
              if (window.confirm('Open the lobby? Phones can then join with the QR code.')) void act({ type: 'open_lobby' });
            }}
          >
            Open the lobby
          </button>
        </div>
      )}
      {status === 'lobby' && (
        <div className={s.card}>
          <p style={{ margin: 0 }}>
            <span className={s.badgeOk}>Lobby open</span> Phones can join now. Start the game from your phone once everyone is in.
          </p>
        </div>
      )}
      <div className={s.grid2}>
        <HouseJoinCard view={view} act={act} />
        <div className={s.card}>
          <h2 className={s.h2}>
            Joined: {joined} of {players.length}
          </h2>
          <table className={s.table}>
            <tbody>
              {players.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>
                    {p.isHost && <span className={s.badgeGold}>Host</span>} <PresenceBadge p={p} />
                  </td>
                  <td className={`${s.muted} ${s.small}`}>{p.isBot ? 'bot' : p.status !== 'active' ? p.status : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
