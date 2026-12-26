'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { RulesSection, RulesTemplate, Settings, TimerSettingKey } from '@/lib/types';
import { copyText, fmtDateTime } from './api';
import { QuestionsTab } from './QuestionsTab';
import { CoachPanel } from './CoachPanel';
import { QuickTimingsButton } from './RunConsole';
import { InlineEdit, NumberField, TabProps, TeamDot, teamLookup } from './ui';
import { QrImage, useJoinUrl } from '../screen/QrImage';
import { RejoinList, recommendedKey } from './YourMove';
import s from './host.module.css';

/** 'party' and 'players' are house-party tabs (HouseSetup). */
export type SetupTab = 'roster' | 'teams' | 'questions' | 'settings' | 'rules' | 'join' | 'publish' | 'party' | 'players';
const TABS: { id: SetupTab; label: string }[] = [
  { id: 'roster', label: 'Roster' },
  { id: 'teams', label: 'Teams' },
  { id: 'questions', label: 'Questions' },
  { id: 'settings', label: 'Settings' },
  { id: 'rules', label: 'Rules wording' },
  { id: 'publish', label: 'Publish and links' },
  { id: 'join', label: 'Join' },
];

export function SetupTabs({ view, act, tab, setTab }: TabProps & { tab: SetupTab; setTab: (t: SetupTab) => void }) {
  return (
    <>
      <CoachPanel view={view} act={act} />
      <div className={s.tabs}>
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? s.tabActive : s.tab} onClick={() => setTab(t.id)} style={recommendedKey(view) === `setup:${t.id}` ? { color: '#22c55e', borderBottomColor: '#22c55e' } : undefined}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'roster' && <RosterTab view={view} act={act} />}
      {tab === 'teams' && <TeamsTab view={view} act={act} />}
      {tab === 'questions' && <QuestionsTab view={view} act={act} />}
      {tab === 'settings' && <SettingsTab view={view} act={act} />}
      {tab === 'rules' && <RulesTab view={view} act={act} />}
      {tab === 'join' && <JoinTab view={view} act={act} />}
      {tab === 'publish' && <PublishTab view={view} act={act} />}
    </>
  );
}

// ---------------------------------------------------------------------------

function RosterTab({ view, act }: TabProps) {
  const status = view.session.status;
  const [paste, setPaste] = useState('');
  const [newName, setNewName] = useState('');
  const [newTeam, setNewTeam] = useState('');
  const team = teamLookup(view);
  const ended = status === 'ended';
  const visible = view.players;

  const names = paste
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

  return (
    <div className={s.grid2}>
      <div>
        <div className={s.card}>
          <h2 className={s.h2}>Session name</h2>
          <InlineEdit className={s.inputWide} value={view.session.name} maxLength={60} onCommit={(name) => act({ type: 'rename_session', name })} />
        </div>
        {status === 'setup' && (
          <div className={s.card}>
            <h2 className={s.h2}>Paste the guest list</h2>
            <p className={`${s.muted} ${s.small}`}>One name per line (or separated by commas). This replaces the roster and deals players into balanced teams.</p>
            <textarea className={s.textarea} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Alice\nBen\nCharlie'} />
            <div className={s.row} style={{ marginTop: 8 }}>
              <button
                className={s.btnPrimary}
                disabled={names.length === 0}
                onClick={async () => {
                  if (view.players.length > 0 && !window.confirm(`Replace the current ${view.players.length} players with these ${names.length}?`)) return;
                  if (await act({ type: 'set_roster', names })) setPaste('');
                }}
              >
                Replace roster ({names.length})
              </button>
            </div>
          </div>
        )}
        {!ended && (
          <div className={s.card}>
            <h2 className={s.h2}>{status === 'setup' ? 'Add a player' : 'Add a late arrival'}</h2>
            {status !== 'setup' && (
              <p className={`${s.muted} ${s.small}`}>
                Late arrivals are always faithful and get their own link. After question 1 opens they can only watch.
              </p>
            )}
            <form
              className={s.row}
              onSubmit={async (e) => {
                e.preventDefault();
                const n = newName.trim();
                if (!n) return;
                if (await act({ type: 'add_player', name: n, teamId: newTeam || undefined })) setNewName('');
              }}
            >
              <input className={s.input} value={newName} maxLength={24} placeholder="Name" onChange={(e) => setNewName(e.target.value)} />
              <select className={s.select} value={newTeam} onChange={(e) => setNewTeam(e.target.value)}>
                <option value="">Smallest team</option>
                {view.teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button className={s.btn} disabled={!newName.trim()}>Add</button>
            </form>
          </div>
        )}
      </div>
      <div className={s.card}>
        <h2 className={s.h2}>Players ({view.players.filter((p) => p.status !== 'removed').length})</h2>
        {view.players.length === 0 && <p className={s.muted}>Nobody yet. Paste the guest list.</p>}
        <table className={s.table}>
          <tbody>
            {visible.map((p) => {
              const t = team(p.teamId);
              return (
                <tr key={p.id}>
                  <td>
                    <InlineEdit value={p.name} maxLength={24} disabled={ended} onCommit={(name) => act({ type: 'rename_player', playerId: p.id, name })} />
                  </td>
                  <td>
                    <span className={s.row}>
                      {t && <TeamDot colour={t.colour} />} {t?.name}
                    </span>
                  </td>
                  <td>
                    {p.status !== 'active' && <span className={s.badge}>{p.status}</span>}
                    {p.isBot && <span className={s.badge}>bot</span>}
                    {p.addedLate && <span className={s.badge}>late</span>}
                  </td>
                  <td>
                    {p.status !== 'removed' && !ended && (
                      <button
                        className={s.btnSmall}
                        onClick={() => {
                          const msg =
                            status === 'setup'
                              ? `Remove ${p.name} from the roster?`
                              : `Remove ${p.name}? They leave the game for good and their link stops working.`;
                          if (window.confirm(msg)) void act({ type: 'remove_player', playerId: p.id });
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

const SWATCHES = ['#e5484d', '#3e63dd', '#30a46c', '#f76b15', '#8e4ec6', '#ffc53d', '#12a594', '#d6409f'];

function ColourPicker({ value, onPick, disabled }: { value: string; onPick: (c: string) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<number | null>(null);
  useEffect(() => setDraft(value), [value]);
  return (
    <span className={s.row}>
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          disabled={disabled}
          aria-label={`Colour ${c}`}
          onClick={() => onPick(c)}
          style={{
            width: 20,
            height: 20,
            borderRadius: '50%',
            background: c,
            border: c.toLowerCase() === value.toLowerCase() ? '2px solid #fff' : '1px solid #0006',
            cursor: 'pointer',
            padding: 0,
          }}
        />
      ))}
      <input
        type="color"
        value={draft}
        disabled={disabled}
        onChange={(e) => {
          const c = e.target.value;
          setDraft(c);
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => onPick(c), 500);
        }}
        style={{ width: 32, height: 24, border: 'none', background: 'transparent', padding: 0 }}
      />
    </span>
  );
}

function TeamsTab({ view, act }: TabProps) {
  const status = view.session.status;
  const setup = status === 'setup';
  const canMove = status === 'setup' || status === 'published' || status === 'lobby';
  const [over, setOver] = useState<string | null>(null);
  const members = (teamId: string) => view.players.filter((p) => p.teamId === teamId && p.status !== 'removed');
  const sizes = view.teams.map((t) => members(t.id).length);
  const uneven = sizes.length > 0 && Math.max(...sizes) - Math.min(...sizes) > 1;

  return (
    <>
      <div className={s.card}>
        <div className={s.row}>
          <label className={s.label}>
            Number of teams
            <select
              className={s.select}
              disabled={!setup}
              value={view.settings.teamCount ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                void act({ type: 'set_team_count', teamCount: v === '' ? null : (Number(v) as 2 | 3) });
              }}
            >
              <option value="">Automatic ({view.effective.defaultTeamCount})</option>
              <option value="2">2 teams</option>
              <option value="3">3 teams</option>
            </select>
          </label>
          <button
            className={s.btn}
            disabled={!setup || view.players.length === 0}
            onClick={() => {
              if (window.confirm('Shuffle every player into new balanced teams?')) void act({ type: 'shuffle_teams' });
            }}
          >
            Shuffle teams
          </button>
          <span className={`${s.muted} ${s.small}`}>
            Drag a name to another team, or use its drop-down. Each team needs at least 4 players.
            {!setup && canMove && ' After publishing, a move must keep the traitor limits.'}
          </span>
        </div>
        {uneven && <p className={s.warnings}>Team sizes differ by more than one.</p>}
      </div>
      <div className={s.teamCols}>
        {view.teams.map((t) => (
          <div
            key={t.id}
            className={over === t.id ? s.teamColOver : s.teamCol}
            style={{ borderTop: `4px solid ${t.colour}` }}
            onDragOver={(e) => {
              if (!canMove) return;
              e.preventDefault();
              setOver(t.id);
            }}
            onDragLeave={() => setOver((o) => (o === t.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const pid = e.dataTransfer.getData('text/plain');
              const p = view.players.find((x) => x.id === pid);
              if (p && p.teamId !== t.id) void act({ type: 'move_player', playerId: pid, teamId: t.id });
            }}
          >
            <div className={s.stack}>
              <InlineEdit value={t.name} maxLength={20} onCommit={(name) => act({ type: 'update_team', teamId: t.id, name })} />
              <ColourPicker value={t.colour} onPick={(colour) => act({ type: 'update_team', teamId: t.id, colour })} />
              <div className={s.h3}>{members(t.id).length} players</div>
            </div>
            {members(t.id).map((p) => (
              <div
                key={p.id}
                className={s.memberRow}
                draggable={canMove}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', p.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
              >
                <span style={{ flex: 1 }}>{p.name}</span>
                {p.status !== 'active' && <span className={s.badge}>{p.status}</span>}
                <select
                  className={s.select}
                  style={{ padding: '2px 4px', fontSize: 12 }}
                  disabled={!canMove}
                  value={p.teamId}
                  onChange={(e) => act({ type: 'move_player', playerId: p.id, teamId: e.target.value })}
                  aria-label={`Move ${p.name}`}
                >
                  {view.teams.map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------

const TIMERS: { key: TimerSettingKey; label: string; min: number; max: number; fallback?: (st: Settings) => number }[] = [
  { key: 'briefingSeconds', label: 'Briefing (rules on the big screen)', min: 10, max: 600 },
  { key: 'rolesSeconds', label: 'Roles at the start', min: 10, max: 300 },
  { key: 'nextUpSeconds', label: 'Next-up card', min: 2, max: 30 },
  { key: 'roleCheckSeconds', label: 'Role check after round tables 1 and 2', min: 3, max: 60, fallback: () => 15 },
  { key: 'discussSeconds', label: 'Question discussion (rounds 1 and 2)', min: 5, max: 300 },
  { key: 'round3DiscussSeconds', label: 'Question discussion (round 3)', min: 5, max: 300, fallback: (st) => st.discussSeconds },
  { key: 'answerSeconds', label: 'Last answers (after the discussion)', min: 5, max: 120 },
  { key: 'revealSeconds', label: 'Question reveal', min: 3, max: 120 },
  { key: 'tableDiscussSeconds', label: 'Round table discussion (tables 1 and 2)', min: 10, max: 600 },
  { key: 'finalDiscussSeconds', label: 'Final vote discussion', min: 10, max: 600 },
  { key: 'voteSeconds', label: 'Vote', min: 5, max: 180 },
  { key: 'revoteSeconds', label: 'Revote', min: 5, max: 180 },
  { key: 'voteGraceSeconds', label: 'Extra time for missing votes', min: 5, max: 120, fallback: () => 20 },
  { key: 'successorSeconds', label: 'Naming a successor', min: 5, max: 120, fallback: () => 20 },
  { key: 'finalDecisionSeconds', label: 'Final decision (end or banish)', min: 5, max: 180 },
  { key: 'revealBeatSeconds', label: 'Vote reveal beat', min: 2, max: 30 },
  { key: 'finaleBeatSeconds', label: 'Finale beat', min: 2, max: 60 },
];

function SettingsTab({ view, act }: TabProps) {
  const st = view.settings;
  const setup = view.session.status === 'setup';
  const ended = view.session.status === 'ended';
  const patch = (p: Partial<Settings>) => act({ type: 'update_settings', patch: p });
  const toggle = (key: 'autoRun' | 'manualReveals' | 'soundOn', label: string, help: string) => (
    <label className={s.check}>
      <input type="checkbox" checked={st[key] ?? true} disabled={ended} onChange={(e) => patch({ [key]: e.target.checked })} />
      <span>
        <strong>{label}</strong> <span className={`${s.muted} ${s.small}`}>{help}</span>
      </span>
    </label>
  );
  const briefingMode = st.briefingMode ?? 'advance';
  // The server refuses a change once the briefings have been published.
  const modeEditable = setup && !view.publish;
  const BRIEFING_MODES = [
    { id: 'advance', title: 'Private link the day before', help: 'Traitors read the answers in advance.' },
    { id: 'eyes_down', title: 'Eyes down on the night', help: "Roles are drawn at the start; traitors see each round's answers just before it." },
  ] as const;
  return (
    <div className={s.grid2}>
      <div className={s.card}>
        <h2 className={s.h2}>Game</h2>
        <div className={s.stack}>
          <div className={s.label}>
            How traitors learn the answers
            <div className={s.modeChoice} role="radiogroup" aria-label="How traitors learn the answers" style={{ marginBottom: 0 }}>
              {BRIEFING_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={briefingMode === m.id}
                  disabled={!modeEditable}
                  className={briefingMode === m.id ? s.modeOptionActive : s.modeOption}
                  style={!modeEditable && briefingMode !== m.id ? { opacity: 0.5, cursor: 'default' } : !modeEditable ? { cursor: 'default' } : undefined}
                  onClick={() => briefingMode !== m.id && patch({ briefingMode: m.id })}
                >
                  <strong>{m.title}</strong>
                  <span className={s.small}>{m.help}</span>
                </button>
              ))}
            </div>
            {!modeEditable && <span className={`${s.muted} ${s.small}`}>Fixed once the briefings have been published.</span>}
          </div>
          <label className={s.label}>
            Traitors
            <select
              className={s.select}
              disabled={!setup}
              value={st.traitorCount ?? ''}
              onChange={(e) => patch({ traitorCount: e.target.value === '' ? null : (Number(e.target.value) as 2 | 3 | 4) })}
            >
              <option value="">Automatic ({view.effective.defaultTraitorCount})</option>
              <option value="2">2 traitors</option>
              <option value="3">3 traitors</option>
              <option value="4">4 traitors</option>
            </select>
          </label>
          <div className={s.row}>
            <label className={s.label}>
              Points per question
              <NumberField value={st.baseQuestionValue} min={10} max={10000} disabled={!setup} onCommit={(v) => patch({ baseQuestionValue: v })} />
            </label>
            <label className={s.label}>
              Round 3 multiplier
              <NumberField value={st.round3Multiplier} min={1} max={10} disabled={!setup} onCommit={(v) => patch({ round3Multiplier: v })} />
            </label>
          </div>
          {!setup && <p className={`${s.muted} ${s.small}`}>Traitor count and points are fixed once the briefings are published.</p>}
          <label className={s.label}>
            Bonus for banishing a traitor (0 = off)
            <NumberField value={st.traitorCatchBonus ?? 150} min={0} max={10000} disabled={ended} onCommit={(v) => patch({ traitorCatchBonus: v })} />
            <span className={`${s.muted} ${s.small}`}>Added to the team&apos;s pot when its banished player is revealed as a traitor.</span>
          </label>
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
          <label className={s.label}>
            If first place is tied
            <select
              className={s.select}
              disabled={ended || view.phase?.phase === 'FINALE' || !!view.finalResults}
              value={st.tieMode}
              onChange={(e) => act({ type: 'set_tie_mode', mode: e.target.value as 'split_steal' | 'number' })}
            >
              <option value="split_steal">Split or steal (2 or 3 tied)</option>
              <option value="number">Number question (closest guess)</option>
            </select>
          </label>
          {view.session.isRehearsal && (
            <div className={s.row}>
              <QuickTimingsButton view={view} act={act} />
            </div>
          )}
          {toggle('autoRun', 'Automatic running', 'Phases move on by themselves. Off: every step waits for Next.')}
          {toggle('manualReveals', 'Manual reveals', 'Vote and finale reveals wait for you to tap Next.')}
          {toggle('soundOn', 'Sound', 'The big screen plays short sound effects.')}
        </div>
      </div>
      <div className={s.card}>
        <h2 className={s.h2}>Timers (seconds)</h2>
        <p className={`${s.muted} ${s.small}`}>A change applies from the next phase. You can change these during the game.</p>
        <table className={s.table}>
          <tbody>
            {TIMERS.map((t) => (
              <tr key={t.key}>
                <td>{t.label}</td>
                <td>
                  <NumberField value={st[t.key] ?? t.fallback?.(st) ?? 0} min={t.min} max={t.max} disabled={ended} onCommit={(v) => patch({ [t.key]: v })} />
                </td>
              </tr>
            ))}
            <tr>
              <td>Split or steal: talking time</td>
              <td>
                <NumberField value={st.splitStealTalkSeconds} min={10} max={600} disabled={ended} onCommit={(v) => patch({ splitStealTalkSeconds: v })} />
              </td>
            </tr>
            <tr>
              <td>Split or steal: secret choice</td>
              <td>
                <NumberField value={st.splitStealChooseSeconds} min={5} max={120} disabled={ended} onCommit={(v) => patch({ splitStealChooseSeconds: v })} />
              </td>
            </tr>
            <tr>
              <td>Tie-break number question</td>
              <td>
                <NumberField value={st.tiebreakSeconds} min={5} max={300} disabled={ended} onCommit={(v) => patch({ tiebreakSeconds: v })} />
              </td>
            </tr>
            <tr>
              <td>Lobby allowance (counted in the run length)</td>
              <td>
                <NumberField value={st.lobbyBudgetSeconds} min={0} max={1800} disabled={ended} onCommit={(v) => patch({ lobbyBudgetSeconds: v })} />
              </td>
            </tr>
            <tr>
              <td>Target run (minutes)</td>
              <td>
                <NumberField value={st.targetRunMinutes} min={10} max={120} disabled={ended} onCommit={(v) => patch({ targetRunMinutes: v })} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

const PLACEHOLDERS = [
  'traitors',
  'teams',
  'questions',
  'discussSeconds',
  'answerSeconds',
  'revealSeconds',
  'tableDiscussSeconds',
  'voteSeconds',
  'revoteSeconds',
  'finalDecisionSeconds',
  'round3Multiplier',
];

function normRules(t: RulesTemplate): string {
  return JSON.stringify(
    t.sections
      .map((x) => ({ title: x.title.trim(), items: x.items.map((i) => i.trim()).filter(Boolean) }))
      .filter((x) => x.title || x.items.length),
  );
}

export function RulesTab({ view, act, placeholders = PLACEHOLDERS }: TabProps & { placeholders?: string[] }) {
  const original = useMemo(() => normRules(view.rulesTemplate), [view.rulesTemplate]);
  const [draft, setDraft] = useState<RulesSection[]>(() => view.rulesTemplate.sections.map((x) => ({ title: x.title, items: [...x.items] })));
  const [texts, setTexts] = useState<string[]>(() => view.rulesTemplate.sections.map((x) => x.items.join('\n')));
  const [base, setBase] = useState(original);

  // Reload from the server when it changes and we have no local edits.
  const current = normRules({ sections: draft.map((d, i) => ({ title: d.title, items: (texts[i] ?? '').split('\n') })) });
  const dirty = current !== base;
  useEffect(() => {
    if (original !== base && !dirty) {
      setDraft(view.rulesTemplate.sections.map((x) => ({ title: x.title, items: [...x.items] })));
      setTexts(view.rulesTemplate.sections.map((x) => x.items.join('\n')));
      setBase(original);
    }
  }, [original, base, dirty, view.rulesTemplate]);

  function build() {
    return {
      sections: draft
        .map((d, i) => ({ title: d.title.trim(), items: (texts[i] ?? '').split('\n').map((x) => x.trim()).filter(Boolean) }))
        .filter((x) => x.title || x.items.length),
    };
  }

  return (
    <div className={s.card}>
      <div className={s.row}>
        <h2 className={s.h2} style={{ margin: 0 }}>Rules wording</h2>
        {view.rulesIsDefault ? <span className={s.badge}>Default wording</span> : <span className={s.badgeGold}>Edited for this session</span>}
        <div className={s.spacer} />
        <a className={s.btnSmall} href={`/rules/${view.session.joinCode}`} target="_blank" rel="noopener">Preview rules page</a>
      </div>
      <p className={`${s.muted} ${s.small}`}>
        One rule per line. Numbers fill in from the settings with these placeholders:{' '}
        {placeholders.map((p) => (
          <code key={p} className={s.mono} style={{ marginRight: 6 }}>{`{${p}}`}</code>
        ))}
      </p>
      <div className={s.stack}>
        {draft.map((sec, i) => (
          <div key={i} className={s.qItem}>
            <div className={s.row}>
              <input
                className={s.input}
                style={{ flex: 1 }}
                value={sec.title}
                placeholder="Section title"
                onChange={(e) => setDraft((d) => d.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
              />
              <button
                className={s.btnSmall}
                onClick={() => {
                  setDraft((d) => d.filter((_, j) => j !== i));
                  setTexts((t) => t.filter((_, j) => j !== i));
                }}
              >
                Remove section
              </button>
            </div>
            <textarea
              className={s.textarea}
              style={{ marginTop: 8, fontFamily: 'inherit', fontSize: 14 }}
              value={texts[i] ?? ''}
              onChange={(e) => setTexts((t) => t.map((x, j) => (j === i ? e.target.value : x)))}
            />
          </div>
        ))}
      </div>
      <div className={s.row} style={{ marginTop: 10 }}>
        <button
          className={s.btn}
          onClick={() => {
            setDraft((d) => [...d, { title: 'New section', items: [] }]);
            setTexts((t) => [...t, '']);
          }}
        >
          Add section
        </button>
        <div className={s.spacer} />
        <button
          className={s.btnGhost}
          disabled={view.rulesIsDefault}
          onClick={async () => {
            if (!window.confirm('Go back to the default wording?')) return;
            await act({ type: 'set_rules_template', template: null });
          }}
        >
          Reset to default
        </button>
        <button
          className={s.btnPrimary}
          disabled={!dirty}
          onClick={async () => {
            const t = build();
            if (await act({ type: 'set_rules_template', template: t })) setBase(normRules(t));
          }}
        >
          Save wording
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function JoinTab({ view, act }: TabProps) {
  const url = useJoinUrl(view.session.joinCode);
  const team = teamLookup(view);
  const pending = view.joinRequests.filter((r) => r.status === 'pending');
  const players = view.players.filter((p) => p.status !== 'removed');
  const joined = players.filter((p) => p.joinedAt != null).length;
  return (
    <div className={s.grid2}>
      <div className={s.card}>
        <h2 className={s.h2}>Join by QR code</h2>
        <p className={`${s.muted} ${s.small}`}>
          For anyone who has lost their link. They scan, pick their name, and you approve them here.
        </p>
        <div className={s.rowTop}>
          <div className={s.qrBox}>{url && <QrImage text={url} />}</div>
          <div className={s.stack}>
            <div className={s.joinCode}>{view.session.joinCode}</div>
            {url && <code className={`${s.mono} ${s.small}`}>{url}</code>}
            {url && <button className={s.btnSmall} onClick={() => copyText(url)}>Copy join link</button>}
            <a className={s.btn} href={view.session.screenPath} target="_blank" rel="noopener">
              Open the big screen
            </a>
            <span className={view.session.screenConnected ? s.badgeOk : s.badgeWarn}>
              Big screen {view.session.screenConnected ? 'connected' : 'not connected'}
            </span>
          </div>
        </div>
        {pending.length > 0 && (
          <>
            <h3 className={s.h3} style={{ marginTop: 16 }}>Waiting for approval</h3>
            <RejoinList view={view} act={act} />
          </>
        )}
      </div>
      <div className={s.card}>
        <h2 className={s.h2}>
          Connected phones: {joined} of {players.length}
        </h2>
        <table className={s.table}>
          <tbody>
            {players.map((p) => {
              const t = team(p.teamId);
              return (
                <tr key={p.id}>
                  <td>
                    <span className={s.row}>
                      {t && <TeamDot colour={t.colour} />}
                      {p.name}
                    </span>
                  </td>
                  <td>
                    {p.joinedAt == null ? (
                      <span className={s.badgeWarn}>not joined</span>
                    ) : p.connected ? (
                      <span className={s.badgeOk}>connected</span>
                    ) : (
                      <span className={s.badgeBad}>disconnected</span>
                    )}
                  </td>
                  <td className={`${s.muted} ${s.small}`}>{p.isBot ? 'bot' : p.status !== 'active' ? p.status : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function PublishTab({ view, act }: TabProps) {
  const status = view.session.status;
  const [origin, setOrigin] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => setOrigin(window.location.origin), []);
  const team = teamLookup(view);
  const check = view.publishCheck;
  const players = view.players.filter((p) => p.status !== 'removed');
  // Eyes down (MODIFICATIONS 4): the links carry the rules only; roles are drawn at Start.
  const eyesDown = view.settings.briefingMode === 'eyes_down';
  const canAppoint =
    (!eyesDown && (status === 'published' || status === 'lobby')) ||
    (status === 'in_game' && (view.phase?.phase === 'BRIEFING' || view.phase?.phase === 'ROLES'));

  async function copy(key: string, text: string) {
    if (await copyText(text)) {
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    }
  }
  const message = (link: string) =>
    eyesDown
      ? `Here is your link for ${view.session.name}. It has the rules, and it is how you join on the night: ${link}`
      : `Here is your private link for ${view.session.name}. Open it alone and tell nobody what it says: ${link}`;

  return (
    <>
      <div className={s.card}>
        <h2 className={s.h2}>Briefings</h2>
        {status === 'setup' && (
          <>
            {eyesDown ? (
              <p className={s.muted}>
                Publishing locks the questions and creates a link for every player. The links carry the rules only. Roles are
                drawn when you press Start, and traitors see each round&apos;s answers just before it.
              </p>
            ) : (
              <p className={s.muted}>
                Publishing draws the roles, locks the questions and creates a private link for every player. Publish at least a
                day ahead so traitors can learn their 11 answers.
              </p>
            )}
            {check.problems.length > 0 && (
              <ul className={s.problems}>
                {check.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            {check.warnings.length > 0 && (
              <ul className={s.warnings}>
                {check.warnings.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            <div className={s.row}>
              <button className={s.btnPrimary} disabled={!check.ok} onClick={() => act({ type: 'publish' })}>
                {view.publish ? 'Publish briefings again' : 'Publish briefings'}
              </button>
              {view.publish && !eyesDown && (
                <button
                  className={s.btnDanger}
                  onClick={() => {
                    if (window.confirm('Redraw every role? Traitors who already read their briefing will no longer be traitors.'))
                      void act({ type: 'redraw_roles' });
                  }}
                >
                  Redraw roles
                </button>
              )}
              {view.publish && !eyesDown && <span className={`${s.muted} ${s.small}`}>Republishing keeps the roles already drawn.</span>}
            </div>
          </>
        )}
        {status === 'published' && (
          <>
            <p>
              {eyesDown ? 'Links are live. Send each player their link below. Roles are drawn when you press Start.' : 'Briefings are live. Send each player their link below.'}
              {!eyesDown && view.publish?.questionsChanged && ' Traitors see a notice that the questions changed.'}
            </p>
            <div className={s.row}>
              <button
                className={s.btn}
                onClick={() => {
                  if (window.confirm('Unpublish? Briefings are withdrawn until you publish again; links stay the same.'))
                    void act({ type: 'unpublish' });
                }}
              >
                Unpublish to edit
              </button>
              {!eyesDown && (
                <button
                  className={s.btnDanger}
                  onClick={() => {
                    if (window.confirm('Redraw every role? Traitors who already read their briefing will no longer be traitors.'))
                      void act({ type: 'redraw_roles' });
                  }}
                >
                  Redraw roles
                </button>
              )}
              <div className={s.spacer} />
              <button
                className={s.btnPrimary}
                onClick={() => {
                  if (
                    window.confirm(
                      eyesDown
                        ? 'Open the lobby? Phones switch from the rules to the game, and this cannot be undone.'
                        : 'Open the lobby? Traitor briefings with answers disappear from phones, and this cannot be undone.',
                    )
                  )
                    void act({ type: 'open_lobby' });
                }}
              >
                Open the lobby (at the party)
              </button>
            </div>
          </>
        )}
        {(status === 'lobby' || status === 'in_game' || status === 'ended') && (
          <p className={s.muted}>The lobby is open. Links still work; phones now show the game.</p>
        )}
        {view.publish && (
          <div className={s.row} style={{ marginTop: 12 }}>
            <span className={s.badgeGold}>
              Links opened: {view.linksOpened.opened} of {view.linksOpened.total}
            </span>
            {eyesDown && !view.session.startedAt ? (
              <span className={s.badge}>Roles are drawn when you press Start</span>
            ) : !eyesDown ? (
              <span className={s.badgeGold}>
                Traitors briefed: {view.traitorsBriefed.opened} of {view.traitorsBriefed.total}
              </span>
            ) : null}
            {canAppoint && (
              <button
                className={s.btnSmall}
                onClick={() => {
                  if (window.confirm('Appoint a replacement traitor at random from the faithful players? They see the answers on their role screen.'))
                    void act({ type: 'appoint_replacement_traitor' });
                }}
              >
                Appoint a replacement traitor
              </button>
            )}
          </div>
        )}
      </div>

      <div className={s.card}>
        <h2 className={s.h2}>Player links</h2>
        {!view.publish && <p className={s.muted}>Links appear here once the briefings are published.</p>}
        <div className={s.tableScroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Player</th>
                <th>Team</th>
                <th>Opened</th>
                <th>Phone</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {players.map((p) => {
                const t = team(p.teamId);
                const link = p.personalPath ? `${origin}${p.personalPath}` : null;
                return (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>
                      <span className={s.row}>
                        {t && <TeamDot colour={t.colour} />}
                        {t?.name}
                      </span>
                    </td>
                    <td>
                      {p.briefingOpenedAt ? (
                        <span className={s.badgeOk}>opened {fmtDateTime(p.briefingOpenedAt)}</span>
                      ) : (
                        <span className={s.badgeWarn}>not opened</span>
                      )}
                    </td>
                    <td>{p.joinedAt ? <span className={s.badgeOk}>joined</span> : <span className={s.muted}>no</span>}</td>
                    <td>
                      {link && (
                        <span className={s.row}>
                          <button className={s.btnSmall} onClick={() => copy(`l:${p.id}`, link)}>
                            {copied === `l:${p.id}` ? 'Copied' : 'Copy link'}
                          </button>
                          <button className={s.btnSmall} onClick={() => copy(`m:${p.id}`, message(link))}>
                            {copied === `m:${p.id}` ? 'Copied' : 'Copy message'}
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
