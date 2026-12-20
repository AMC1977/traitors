'use client';

import { useEffect, useMemo, useState } from 'react';
import type {
  CreateQuestionSetResponse,
  OptionIndex,
  Question,
  QuestionInput,
  QuestionSetsListResponse,
  QuestionSetSummary,
  QuestionTag,
} from '@/lib/types';
import { OPTION_LETTERS, SLOT_COUNT, SLOT_ROUNDS } from '@/lib/types';
import { api, errorText } from './api';
import type { TabProps } from './ui';
import { TiebreakSetup } from './Tiebreak';
import s from './host.module.css';

const BLANK: QuestionInput = {
  text: '',
  options: ['', '', '', ''],
  correctIndex: 0,
  tag: 'unknowable',
  themes: [],
  funFact: null,
};

export function QuestionsTab({ view, act }: TabProps) {
  const locked = view.questionsLocked;
  const [sets, setSets] = useState<QuestionSetSummary[]>([]);
  const [setId, setSetId] = useState('starter');
  const [paste, setPaste] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // question id or 'new'
  const [saveName, setSaveName] = useState('');

  const loadSets = () =>
    api<QuestionSetsListResponse>('/api/host/question-sets')
      .then((r) => setSets(r.sets))
      .catch(() => setSets([]));
  useEffect(() => {
    void loadSets();
  }, []);

  const byId = useMemo(() => new Map(view.questionPool.map((q) => [q.id, q])), [view.questionPool]);
  const slotOf = useMemo(() => {
    const m = new Map<string, number>();
    view.slots.forEach((id, i) => {
      if (id) m.set(id, i);
    });
    return m;
  }, [view.slots]);

  const rounds = [1, 2, 3] as const;
  const mix = (r: 1 | 2 | 3) => {
    let k = 0;
    let u = 0;
    let empty = 0;
    view.slots.forEach((id, i) => {
      if (SLOT_ROUNDS[i] !== r) return;
      const q = id ? byId.get(id) : undefined;
      if (!q) empty++;
      else if (q.tag === 'knowable') k++;
      else u++;
    });
    return { k, u, empty };
  };
  const filled = view.slots.filter((x) => x && byId.has(x)).length;

  return (
    <>
      {locked && (
        <div className={s.msgInfo} style={{ marginBottom: 16 }}>
          <span className={s.msgText}>Questions are locked because the briefings are published. Unpublish to edit them.</span>
        </div>
      )}
      <div className={s.grid2}>
        <div className={s.card}>
          <h2 className={s.h2}>Load questions</h2>
          <div className={s.row}>
            <select className={s.select} value={setId} onChange={(e) => setSetId(e.target.value)} disabled={locked}>
              {sets.length === 0 && <option value="starter">Starter bank</option>}
              {sets.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name} ({q.count}, {q.knowableCount} knowable, {q.christmasCount} Christmas)
                </option>
              ))}
            </select>
            <button className={s.btn} disabled={locked} onClick={() => act({ type: 'load_question_set', setId, mode: 'append' })}>
              Add to pool
            </button>
            <button
              className={s.btnGhost}
              disabled={locked}
              onClick={() => {
                if (window.confirm('Replace every question in this session (and clear the slots)?'))
                  void act({ type: 'load_question_set', setId, mode: 'replace' });
              }}
            >
              Replace pool
            </button>
          </div>
          <h3 className={s.h3} style={{ marginTop: 16 }}>Save this session&apos;s pool as a set</h3>
          <div className={s.row}>
            <input className={s.input} placeholder="Set name" value={saveName} onChange={(e) => setSaveName(e.target.value)} />
            <button
              className={s.btn}
              disabled={!saveName.trim() || view.questionPool.length === 0}
              onClick={async () => {
                try {
                  await api<CreateQuestionSetResponse>('/api/host/question-sets', {
                    method: 'POST',
                    body: { name: saveName.trim(), questions: view.questionPool },
                  });
                  setNote(`Saved "${saveName.trim()}".`);
                  setSaveName('');
                  void loadSets();
                } catch (e) {
                  setNote(errorText(e));
                }
              }}
            >
              Save set
            </button>
          </div>
          {note && <p className={`${s.muted} ${s.small}`}>{note}</p>}
        </div>
        <div className={s.card}>
          <h2 className={s.h2}>Paste rows</h2>
          <p className={`${s.muted} ${s.small}`}>
            One question per line, tab or comma separated: question, option A, option B, option C, option D, correct letter, tag
            (knowable or unknowable), fun fact, themes (split with |).
          </p>
          <textarea className={s.textarea} value={paste} disabled={locked} onChange={(e) => setPaste(e.target.value)} />
          <div className={s.row} style={{ marginTop: 8 }}>
            <button
              className={s.btnPrimary}
              disabled={locked || !paste.trim()}
              onClick={async () => {
                if (await act({ type: 'import_questions', text: paste, mode: 'append' })) setPaste('');
              }}
            >
              Add rows to pool
            </button>
            <button
              className={s.btnGhost}
              disabled={locked || !paste.trim()}
              onClick={async () => {
                if (!window.confirm('Replace every question in this session with these rows?')) return;
                if (await act({ type: 'import_questions', text: paste, mode: 'replace' })) setPaste('');
              }}
            >
              Replace pool
            </button>
          </div>
        </div>
      </div>

      <div className={s.card}>
        <div className={s.row}>
          <h2 className={s.h2} style={{ margin: 0 }}>The 11 slots</h2>
          <span className={filled === SLOT_COUNT ? s.badgeOk : s.badgeWarn}>
            {filled} of {SLOT_COUNT} filled
          </span>
          <div className={s.spacer} />
          <label className={s.check} title="When off, Fill empty slots skips Christmas questions">
            <input
              type="checkbox"
              checked={view.settings.christmasQuestions !== false}
              disabled={locked}
              onChange={(e) => act({ type: 'update_settings', patch: { christmasQuestions: e.target.checked } })}
            />
            <span>Christmas questions</span>
          </label>
          <button className={s.btn} disabled={locked} onClick={() => act({ type: 'auto_fill_slots' })} title="Picks questions not played before, or played longest ago">
            Fill empty slots
          </button>
          <button
            className={s.btn}
            disabled={locked}
            title="Empties the 11 slots and picks a whole new set, avoiding questions played before"
            onClick={() => {
              if (window.confirm('Replace all 11 questions with a fresh set?')) void act({ type: 'auto_fill_slots', fresh: true });
            }}
          >
            Pick a fresh set
          </button>
        </div>
        {rounds.map((r) => {
          const m = mix(r);
          const value = r === 3 ? view.settings.baseQuestionValue * view.settings.round3Multiplier : view.settings.baseQuestionValue;
          return (
            <div key={r}>
              <div className={s.roundHead}>
                <strong>Round {r}</strong>
                <span className={s.muted}>{value} points each</span>
                <span className={m.k === 0 || m.u === 0 ? s.badgeWarn : s.badge}>
                  {m.k} knowable, {m.u} unknowable{m.empty ? `, ${m.empty} empty` : ''}
                </span>
              </div>
              {view.slots.map((id, i) => {
                if (SLOT_ROUNDS[i] !== r) return null;
                const q = id ? byId.get(id) : undefined;
                return (
                  <div key={i} className={s.slotRow}>
                    <span className={s.muted}>Q{i + 1}</span>
                    <select
                      className={s.select}
                      disabled={locked}
                      value={id ?? ''}
                      onChange={(e) => act({ type: 'set_slot', slot: i, questionId: e.target.value || null })}
                    >
                      <option value="">(empty)</option>
                      {view.questionPool.map((pq) => {
                        const other = slotOf.get(pq.id);
                        return (
                          <option key={pq.id} value={pq.id}>
                            {other != null && other !== i ? `[Q${other + 1}] ` : ''}
                            {pq.tag === 'knowable' ? 'K' : 'U'} · {pq.text.slice(0, 90)}
                          </option>
                        );
                      })}
                    </select>
                    <span className={s.row}>
                      {q && <span className={q.tag === 'knowable' ? s.badgeGold : s.badge}>{q.tag}</span>}
                      <button className={s.btnSmall} disabled={locked || i === 0} onClick={() => act({ type: 'move_slot', from: i, to: i - 1 })} aria-label="Move up">
                        ↑
                      </button>
                      <button
                        className={s.btnSmall}
                        disabled={locked || i === SLOT_COUNT - 1}
                        onClick={() => act({ type: 'move_slot', from: i, to: i + 1 })}
                        aria-label="Move down"
                      >
                        ↓
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })}
        {locked && view.playQuestions && (
          <p className={`${s.muted} ${s.small}`}>Options are shown to players in the shuffled order drawn at publish.</p>
        )}
      </div>

      <TiebreakSetup view={view} act={act} />

      <div className={s.card}>
        <div className={s.row}>
          <h2 className={s.h2} style={{ margin: 0 }}>Question pool ({view.questionPool.length})</h2>
          <div className={s.spacer} />
          <button className={s.btn} disabled={locked} onClick={() => setEditing('new')}>
            New question
          </button>
        </div>
        {editing === 'new' && (
          <QuestionEditor
            initial={BLANK}
            onCancel={() => setEditing(null)}
            onSave={async (q) => {
              if (await act({ type: 'upsert_question', question: q })) setEditing(null);
            }}
          />
        )}
        <div style={{ marginTop: 10 }}>
          {view.questionPool.map((q) => {
            const slot = slotOf.get(q.id);
            const open = editing === q.id;
            return (
              <div key={q.id} className={s.qItem}>
                <div className={s.qHead} onClick={() => setEditing(open ? null : q.id)}>
                  <span className={slot != null ? s.badgeOk : s.badge}>{slot != null ? `Q${slot + 1}` : 'pool'}</span>
                  <span className={q.tag === 'knowable' ? s.badgeGold : s.badge}>{q.tag}</span>
                  <span className={s.qText}>{q.text}</span>
                  <span className={`${s.muted} ${s.small}`}>
                    {OPTION_LETTERS[q.correctIndex]}: {q.options[q.correctIndex]}
                  </span>
                </div>
                {open && (
                  <QuestionEditor
                    initial={q}
                    locked={locked}
                    onCancel={() => setEditing(null)}
                    onSave={async (x) => {
                      if (await act({ type: 'upsert_question', question: x })) setEditing(null);
                    }}
                    onDelete={async () => {
                      if (window.confirm('Delete this question from the session?')) {
                        if (await act({ type: 'delete_question', questionId: q.id })) setEditing(null);
                      }
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function QuestionEditor({
  initial,
  locked,
  onSave,
  onCancel,
  onDelete,
}: {
  initial: Question | QuestionInput;
  locked?: boolean;
  onSave: (q: QuestionInput) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [q, setQ] = useState<QuestionInput>(() => ({
    id: initial.id,
    text: initial.text,
    options: [...initial.options] as [string, string, string, string],
    correctIndex: initial.correctIndex,
    tag: initial.tag,
    themes: [...initial.themes],
    funFact: initial.funFact,
  }));
  const [themes, setThemes] = useState(initial.themes.join(', '));
  const opts = q.options.map((o) => o.trim());
  const valid = q.text.trim() && opts.every(Boolean) && new Set(opts.map((o) => o.toLowerCase())).size === 4;

  return (
    <div className={s.qEditor}>
      <label className={s.label}>
        Question ({q.text.length}/120)
        <input className={s.inputWide} disabled={locked} value={q.text} onChange={(e) => setQ({ ...q, text: e.target.value })} />
      </label>
      <div className={s.optGrid}>
        {q.options.map((o, i) => (
          <label key={i} className={s.check}>
            <input
              type="radio"
              name={`correct-${initial.id ?? 'new'}`}
              disabled={locked}
              checked={q.correctIndex === i}
              onChange={() => setQ({ ...q, correctIndex: i as OptionIndex })}
              title="Correct answer"
            />
            <span className={s.muted}>{OPTION_LETTERS[i]}</span>
            <input
              className={s.input}
              style={{ flex: 1 }}
              disabled={locked}
              value={o}
              onChange={(e) => {
                const next = [...q.options] as [string, string, string, string];
                next[i] = e.target.value;
                setQ({ ...q, options: next });
              }}
            />
          </label>
        ))}
      </div>
      <p className={`${s.muted} ${s.small}`} style={{ margin: 0 }}>Tick the correct answer. Options are shuffled for play when you publish.</p>
      <div className={s.row}>
        <label className={s.label}>
          Tag
          <select className={s.select} disabled={locked} value={q.tag} onChange={(e) => setQ({ ...q, tag: e.target.value as QuestionTag })}>
            <option value="unknowable">Unknowable (a guess)</option>
            <option value="knowable">Knowable (someone may know)</option>
          </select>
        </label>
        <label className={s.label} style={{ flex: 1 }}>
          Themes (comma separated)
          <input className={s.inputWide} disabled={locked} value={themes} onChange={(e) => setThemes(e.target.value)} />
        </label>
      </div>
      <label className={s.label}>
        Fun fact for the reveal
        <input
          className={s.inputWide}
          disabled={locked}
          value={q.funFact ?? ''}
          onChange={(e) => setQ({ ...q, funFact: e.target.value || null })}
        />
      </label>
      <div className={s.row}>
        {!locked && (
          <button
            className={s.btnPrimary}
            disabled={!valid}
            onClick={() =>
              onSave({
                ...q,
                text: q.text.trim(),
                options: opts as [string, string, string, string],
                funFact: q.funFact?.trim() || null,
                themes: themes
                  .split(/[,|;]/)
                  .map((x) => x.trim().toLowerCase())
                  .filter(Boolean),
              })
            }
          >
            Save question
          </button>
        )}
        <button className={s.btnGhost} onClick={onCancel}>
          {locked ? 'Close' : 'Cancel'}
        </button>
        <div className={s.spacer} />
        {onDelete && !locked && (
          <button className={s.btnDanger} onClick={onDelete}>
            Delete
          </button>
        )}
      </div>
      {!valid && !locked && <p className={`${s.warnings} ${s.small}`}>Needs question text and four different options.</p>}
    </div>
  );
}
