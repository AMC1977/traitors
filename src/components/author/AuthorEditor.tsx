'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthorQuestionInput, AuthorSaveRequest, AuthorSaveResponse, AuthorSetResponse, OptionIndex, QuestionTag } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import s from './author.module.css';

// ---------------------------------------------------------------------------
// Limits and shape

const COUNT = 11;
const NAME_MAX = 40;
const TEXT_MAX = 120;
const OPTION_MAX = 40;
const FACT_MAX = 200;
const DRAFT_PREFIX = 'traitors-author-draft:';

interface DraftQuestion {
  text: string;
  options: [string, string, string, string];
  /** null until the author picks one. */
  correctIndex: OptionIndex | null;
  tag: QuestionTag;
  funFact: string;
}

interface Draft {
  name: string;
  questions: DraftQuestion[];
}

interface StoredDraft {
  at: number;
  draft: Draft;
}

function blankQuestion(): DraftQuestion {
  return { text: '', options: ['', '', '', ''], correctIndex: null, tag: 'unknowable', funFact: '' };
}

function blankDraft(): Draft {
  return { name: '', questions: Array.from({ length: COUNT }, blankQuestion) };
}

/** Pads or trims to exactly 11 questions and repairs anything malformed. */
function normalise(d: Partial<Draft> | null | undefined): Draft {
  const qs = Array.isArray(d?.questions) ? d!.questions : [];
  return {
    name: typeof d?.name === 'string' ? d.name.slice(0, NAME_MAX) : '',
    questions: Array.from({ length: COUNT }, (_, i) => {
      const q = qs[i] as Partial<DraftQuestion> | undefined;
      if (!q) return blankQuestion();
      const opts = Array.isArray(q.options) ? q.options : [];
      const ci = q.correctIndex;
      return {
        text: typeof q.text === 'string' ? q.text.slice(0, TEXT_MAX) : '',
        options: [0, 1, 2, 3].map((k) => (typeof opts[k] === 'string' ? String(opts[k]).slice(0, OPTION_MAX) : '')) as DraftQuestion['options'],
        correctIndex: ci === 0 || ci === 1 || ci === 2 || ci === 3 ? ci : null,
        tag: q.tag === 'knowable' ? 'knowable' : 'unknowable',
        funFact: typeof q.funFact === 'string' ? q.funFact.slice(0, FACT_MAX) : '',
      };
    }),
  };
}

function fromServer(r: AuthorSetResponse): Draft {
  return normalise({
    name: r.name,
    questions: r.questions.map((q: AuthorQuestionInput) => ({
      text: q.text,
      options: q.options,
      correctIndex: q.correctIndex,
      tag: q.tag,
      funFact: q.funFact ?? '',
    })),
  });
}

function toRequest(d: Draft): AuthorSaveRequest {
  return {
    name: d.name.trim(),
    questions: d.questions.map((q) => ({
      text: q.text.trim(),
      options: q.options.map((o) => o.trim()) as AuthorQuestionInput['options'],
      // The type needs a letter; an unpicked answer is flagged on the page before saving.
      correctIndex: q.correctIndex ?? 0,
      tag: q.tag,
      funFact: q.funFact.trim() ? q.funFact.trim() : null,
    })),
  };
}

function roundOf(i: number): 1 | 2 | 3 {
  return i < 4 ? 1 : i < 8 ? 2 : 3;
}

const ROUNDS: { round: 1 | 2 | 3; from: number; to: number; note: string }[] = [
  { round: 1, from: 0, to: 3, note: 'Questions 1 to 4, 100 points each' },
  { round: 2, from: 4, to: 7, note: 'Questions 5 to 8, 100 points each' },
  { round: 3, from: 8, to: 10, note: 'Questions 9 to 11, double points. Put your hardest here.' },
];

/** What this page can see is unfinished, before the server has its say. */
function localProblems(q: DraftQuestion): string[] {
  const out: string[] = [];
  const started = q.text.trim() || q.options.some((o) => o.trim());
  if (!started) return out;
  if (!q.text.trim()) out.push('Write the question.');
  const filled = q.options.map((o) => o.trim());
  if (filled.some((o) => !o)) out.push('Fill in all four options.');
  const lower = filled.filter(Boolean).map((o) => o.toLowerCase());
  if (new Set(lower).size !== lower.length) out.push('Two options are the same.');
  if (q.correctIndex == null) out.push('Choose the correct answer.');
  return out;
}

// ---------------------------------------------------------------------------
// Storage and network helpers (localStorage can throw in private modes)

function readStored(key: string): StoredDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraft;
    if (!parsed || typeof parsed.at !== 'number') return null;
    return { at: parsed.at, draft: normalise(parsed.draft) };
  } catch {
    return null;
  }
}

function writeStored(key: string, draft: Draft): void {
  try {
    window.localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify({ at: Date.now(), draft } satisfies StoredDraft));
  } catch {
    // Storage full or blocked: the draft simply is not kept.
  }
}

function removeStored(key: string): void {
  try {
    window.localStorage.removeItem(DRAFT_PREFIX + key);
  } catch {
    // ignore
  }
}

class ApiError extends Error {}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) }, cache: 'no-store' });
  } catch {
    throw new ApiError('Could not reach the server. Your work is kept on this device. Check your connection and try again.');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = body && typeof body === 'object' && 'message' in body && typeof (body as { message: unknown }).message === 'string' ? (body as { message: string }).message : null;
    throw new ApiError(msg ?? `Something went wrong (error ${res.status}). Please try again.`);
  }
  return body as T;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  return (
    <button
      type="button"
      className={s.copy}
      onClick={async () => {
        const ok = await copyText(text);
        setState(ok ? 'done' : 'failed');
        window.setTimeout(() => setState('idle'), 2000);
      }}
    >
      {state === 'done' ? 'Copied' : state === 'failed' ? 'Select and copy' : label}
    </button>
  );
}

// ---------------------------------------------------------------------------

export function AuthorEditor({ code: initialCode, editKey: initialKey }: { code?: string; editKey?: string }) {
  const [auth, setAuth] = useState<{ code: string; key: string } | null>(initialCode && initialKey ? { code: initialCode, key: initialKey } : null);
  const isEdit = !!initialCode;
  const storeKey = auth ? auth.code : 'new';

  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [serverDraft, setServerDraft] = useState<Draft | null>(null);
  const [savedJson, setSavedJson] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[] | null>(null);
  const [created, setCreated] = useState<{ code: string; editKey: string } | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [origin, setOrigin] = useState('');

  useEffect(() => setOrigin(window.location.origin), []);

  // Load: a local draft for a new set, or the server copy (and any newer local changes) for an edit.
  useEffect(() => {
    let cancelled = false;
    if (!isEdit) {
      const local = readStored('new');
      if (local) {
        setDraft(local.draft);
        setNotice('Your draft from this device has been restored.');
      }
      setLoaded(true);
      return;
    }
    if (!initialKey) {
      setLoadError('This edit link is missing its key. Use the full private link you were given when you first saved.');
      return;
    }
    api<AuthorSetResponse>(`/api/author/sets/${encodeURIComponent(initialCode!)}?key=${encodeURIComponent(initialKey)}`)
      .then((r) => {
        if (cancelled) return;
        const server = fromServer(r);
        const serverJson = JSON.stringify(toRequest(server));
        setServerDraft(server);
        setSavedJson(serverJson);
        setProblems(r.problems);
        setSavedAt(r.updatedAt);
        const local = readStored(r.code || initialCode!);
        if (local && local.at > r.updatedAt && JSON.stringify(toRequest(local.draft)) !== serverJson) {
          setDraft(local.draft);
          setNotice('Unsaved changes from this device have been restored.');
        } else {
          setDraft(server);
        }
        setLoaded(true);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : 'Could not load this set.');
      });
    return () => {
      cancelled = true;
    };
  }, [isEdit, initialCode, initialKey]);

  const requestJson = useMemo(() => JSON.stringify(toRequest(draft)), [draft]);
  const dirty = loaded && requestJson !== (savedJson ?? JSON.stringify(toRequest(blankDraft())));

  // Keep a draft on this device as they type.
  const firstWrite = useRef(true);
  useEffect(() => {
    if (!loaded) return;
    if (firstWrite.current) {
      firstWrite.current = false;
      return;
    }
    const t = window.setTimeout(() => {
      if (dirty) writeStored(storeKey, draft);
      else removeStored(storeKey);
    }, 300);
    return () => window.clearTimeout(t);
  }, [draft, dirty, loaded, storeKey]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const update = useCallback((i: number, patch: Partial<DraftQuestion>) => {
    setDraft((d) => ({ ...d, questions: d.questions.map((q, k) => (k === i ? { ...q, ...patch } : q)) }));
  }, []);

  const setOption = useCallback((i: number, k: number, value: string) => {
    setDraft((d) => ({
      ...d,
      questions: d.questions.map((q, j) => (j === i ? { ...q, options: q.options.map((o, m) => (m === k ? value : o)) as DraftQuestion['options'] } : q)),
    }));
  }, []);

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    const body = toRequest(draft);
    const bodyJson = JSON.stringify(body);
    try {
      if (auth) {
        const r = await api<AuthorSaveResponse>(`/api/author/sets/${encodeURIComponent(auth.code)}?key=${encodeURIComponent(auth.key)}`, {
          method: 'PUT',
          body: bodyJson,
        });
        setProblems(r.problems);
      } else {
        const r = await api<AuthorSaveResponse>('/api/author/sets', { method: 'POST', body: bodyJson });
        if (!r.editKey) throw new ApiError('The set was saved but no edit link came back. Please contact the host.');
        setAuth({ code: r.code, key: r.editKey });
        setCreated({ code: r.code, editKey: r.editKey });
        setProblems(r.problems);
        removeStored('new');
        try {
          // The address bar becomes the private edit link, so a refresh keeps working.
          window.history.replaceState(null, '', `/author/${encodeURIComponent(r.code)}?key=${encodeURIComponent(r.editKey)}`);
        } catch {
          // ignore
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      setSavedJson(bodyJson);
      setSavedAt(Date.now());
      setServerDraft(normalise({ ...draft }));
      setNotice(null);
    } catch (e: unknown) {
      setSaveError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const discardLocal = () => {
    if (serverDraft) setDraft(serverDraft);
    else setDraft(blankDraft());
    removeStored(storeKey);
    setNotice(null);
  };

  const knowable = draft.questions.filter((q) => q.tag === 'knowable').length;
  const complete = draft.questions.filter((q) => q.text.trim() && q.options.every((o) => o.trim()) && q.correctIndex != null).length;

  if (loadError) {
    return (
      <main className={s.page}>
        <div className={s.wrap}>
          <Header />
          <div className={s.error} role="alert">
            {loadError}
          </div>
          <p className={s.muted}>
            <a href="/author">Start a new set instead</a>
          </p>
        </div>
      </main>
    );
  }

  if (!loaded) {
    return (
      <main className={s.page}>
        <div className={s.wrap}>
          <Header />
          <p className={s.muted}>Loading your set…</p>
        </div>
      </main>
    );
  }

  const editLink = created && origin ? `${origin}/author/${created.code}?key=${created.editKey}` : null;

  return (
    <main className={s.page}>
      <div className={s.wrap}>
        <Header />

        {created && (
          <section className={s.created} aria-live="polite">
            <h2>Saved. Send this code to the host.</h2>
            <div className={s.codeRow}>
              <span className={s.bigCode}>{created.code}</span>
              <CopyButton text={created.code} label="Copy code" />
            </div>
            <p className={s.muted}>The host enters it when setting up the house party. They will see only the set&apos;s name and whether it is complete, never the questions.</p>
            <h3>Your private edit link</h3>
            <div className={s.linkRow}>
              <input className={s.linkInput} readOnly value={editLink ?? ''} onFocus={(e) => e.currentTarget.select()} aria-label="Private edit link" />
              {editLink && <CopyButton text={editLink} label="Copy link" />}
            </div>
            <p className={s.warn}>
              Keep this link private and save it somewhere safe: it is shown only once. Anyone with it can read and change your questions. It is also this page&apos;s address now, so you can bookmark it.
            </p>
          </section>
        )}

        {isEdit && auth && !created && (
          <div className={s.codeBanner}>
            Code for the host: <strong>{auth.code}</strong> <CopyButton text={auth.code} label="Copy code" />
          </div>
        )}

        {notice && (
          <div className={s.notice}>
            {notice}{' '}
            <button type="button" className={s.textButton} onClick={discardLocal}>
              {isEdit ? 'Discard them' : 'Start again'}
            </button>
          </div>
        )}

        <details className={s.tips}>
          <summary>Tips for good questions</summary>
          <ul>
            <li>Make about 8 of the 11 unknowable: nobody at the table could work them out, so a confident answer looks suspicious. The other 3 or so can be knowable, to give everyone a chance.</li>
            <li>All four options must be believable. One silly option gives the table a free elimination. Numbers close together work well.</li>
            <li>Avoid things a specialist at the table would know, unless that is the joke.</li>
            <li>Put the hardest unknowable questions in round 3, where points are double.</li>
            <li>A one-line fun fact for the reveal is a nice touch.</li>
          </ul>
        </details>

        <label className={s.field}>
          <span className={s.label}>Name of the set</span>
          <input
            className={s.input}
            value={draft.name}
            maxLength={NAME_MAX}
            placeholder="For example: Christmas at Gran's"
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value.slice(0, NAME_MAX) }))}
          />
          <span className={s.counter}>
            {draft.name.length}/{NAME_MAX}
          </span>
        </label>

        <div className={s.summary}>
          <span>
            {complete} of {COUNT} questions complete
          </span>
          <span className={knowable > 4 ? s.summaryWarn : undefined}>Knowable: {knowable} of 11 (aim for about 3)</span>
        </div>

        {ROUNDS.map((r) => (
          <section key={r.round} className={s.round}>
            <h2 className={s.roundTitle}>
              Round {r.round}
              <small>{r.note}</small>
            </h2>
            {draft.questions.slice(r.from, r.to + 1).map((q, k) => {
              const i = r.from + k;
              return <QuestionCard key={i} index={i} q={q} update={update} setOption={setOption} />;
            })}
          </section>
        ))}

        {problems && (
          <section className={problems.length ? s.problems : s.ready} aria-live="polite">
            {problems.length ? (
              <>
                <h3>Saved as a draft. Still to do:</h3>
                <ul>
                  {problems.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </>
            ) : (
              <h3>All 11 questions are complete. The set is ready for the host.</h3>
            )}
          </section>
        )}

        <div className={s.saveBar}>
          <div className={s.saveStatus}>
            {saveError ? (
              <span className={s.saveError} role="alert">
                {saveError}
              </span>
            ) : saving ? (
              'Saving…'
            ) : dirty ? (
              auth ? 'Unsaved changes (kept on this device)' : 'Not saved yet (a draft is kept on this device)'
            ) : savedAt ? (
              'All changes saved'
            ) : (
              'You can save an unfinished set and come back to it.'
            )}
          </div>
          <button type="button" className={s.save} onClick={save} disabled={saving || !dirty}>
            {saving ? 'Saving…' : auth ? 'Save changes' : 'Save and get a code'}
          </button>
        </div>
      </div>
    </main>
  );
}

function Header() {
  return (
    <header className={s.header}>
      <div className={s.kicker}>The Traitors: house party</div>
      <h1 className={s.title}>Write a sealed question set</h1>
      <p className={s.lede}>
        You write the 11 questions for someone else&apos;s house party. The host will never see them: they appear on the players&apos; phones during the game.
      </p>
    </header>
  );
}

function QuestionCard({
  index,
  q,
  update,
  setOption,
}: {
  index: number;
  q: DraftQuestion;
  update: (i: number, patch: Partial<DraftQuestion>) => void;
  setOption: (i: number, k: number, value: string) => void;
}) {
  const n = index + 1;
  const issues = localProblems(q);
  const group = `correct-${index}`;
  return (
    <div className={s.card}>
      <div className={s.cardHead}>
        <span className={s.qNum}>Question {n}</span>
        <span className={s.qPoints}>{roundOf(index) === 3 ? '200 points' : '100 points'}</span>
      </div>
      <label className={s.field}>
        <span className={s.srOnly}>Question {n} text</span>
        <textarea
          className={s.textarea}
          value={q.text}
          maxLength={TEXT_MAX}
          rows={2}
          placeholder="The question"
          onChange={(e) => update(index, { text: e.target.value.replace(/\n/g, ' ').slice(0, TEXT_MAX) })}
        />
        <span className={s.counter}>
          {q.text.length}/{TEXT_MAX}
        </span>
      </label>
      <fieldset className={s.options}>
        <legend className={s.legend}>Options (tick the correct one)</legend>
        {q.options.map((o, k) => (
          <div key={k} className={q.correctIndex === k ? s.optionRowCorrect : s.optionRow}>
            <input
              type="radio"
              name={group}
              className={s.radio}
              checked={q.correctIndex === k}
              onChange={() => update(index, { correctIndex: k as OptionIndex })}
              aria-label={`Option ${OPTION_LETTERS[k]} is correct`}
            />
            <span className={s.letter}>{OPTION_LETTERS[k]}</span>
            <input
              className={s.optionInput}
              value={o}
              maxLength={OPTION_MAX}
              placeholder={`Option ${OPTION_LETTERS[k]}`}
              aria-label={`Question ${n} option ${OPTION_LETTERS[k]}`}
              onChange={(e) => setOption(index, k, e.target.value.slice(0, OPTION_MAX))}
            />
            <span className={s.counterInline}>{OPTION_MAX - o.length}</span>
          </div>
        ))}
      </fieldset>
      <div className={s.tagRow} role="group" aria-label={`Question ${n}: knowable or unknowable`}>
        <button type="button" className={q.tag === 'unknowable' ? s.tagOn : s.tag} aria-pressed={q.tag === 'unknowable'} onClick={() => update(index, { tag: 'unknowable' })}>
          Unknowable
        </button>
        <button type="button" className={q.tag === 'knowable' ? s.tagOn : s.tag} aria-pressed={q.tag === 'knowable'} onClick={() => update(index, { tag: 'knowable' })}>
          Knowable
        </button>
        <span className={s.tagHint}>{q.tag === 'unknowable' ? 'Nobody could work it out' : 'Someone might know it'}</span>
      </div>
      <label className={s.field}>
        <span className={s.labelSmall}>Fun fact for the reveal (optional)</span>
        <input
          className={s.input}
          value={q.funFact}
          maxLength={FACT_MAX}
          placeholder="One line the room hears after the answer"
          onChange={(e) => update(index, { funFact: e.target.value.slice(0, FACT_MAX) })}
        />
      </label>
      {issues.length > 0 && <div className={s.cardIssues}>{issues.join(' ')}</div>}
    </div>
  );
}
