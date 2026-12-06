'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { AnswerSpread, HostAction, HostView, Phase } from '@/lib/types';
import s from './host.module.css';

/** Dispatch a host action. Resolves true on success (the new view is installed). */
export type Act = (action: HostAction) => Promise<boolean>;

export interface TabProps {
  view: HostView;
  act: Act;
}

/** Text input that commits on Enter or blur when the value changed. */
export function InlineEdit({
  value,
  onCommit,
  disabled,
  placeholder,
  className,
  maxLength,
}: {
  value: string;
  onCommit: (v: string) => void | Promise<unknown>;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  maxLength?: number;
}) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  function commit() {
    const v = draft.trim();
    if (v && v !== value) void onCommit(v);
    else setDraft(value);
  }
  return (
    <input
      className={className ?? s.input}
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      maxLength={maxLength}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        commit();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setDraft(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

/** Number input that commits on blur/Enter. */
export function NumberField({
  value,
  onCommit,
  min,
  max,
  disabled,
  step,
}: {
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  step?: number;
}) {
  const [draft, setDraft] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(String(value));
  }, [value]);
  function commit() {
    let n = Number(draft);
    if (!Number.isFinite(n) || draft.trim() === '') {
      setDraft(String(value));
      return;
    }
    if (min != null) n = Math.max(min, n);
    if (max != null) n = Math.min(max, n);
    setDraft(String(n));
    if (n !== value) onCommit(n);
  }
  return (
    <input
      className={s.inputNum}
      type="number"
      value={draft}
      min={min}
      max={max}
      step={step ?? 1}
      disabled={disabled}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        commit();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function TeamDot({ colour }: { colour: string }) {
  return <span className={s.dot} style={{ background: colour }} />;
}

export function teamLookup(view: HostView) {
  const m = new Map(view.teams.map((t) => [t.id, t]));
  return (id: string) => m.get(id);
}

export function nameLookup(view: HostView) {
  const m = new Map(view.players.map((p) => [p.id, p.name]));
  return (id: string) => (id === 'nobody' ? 'Nobody' : m.get(id) ?? 'Unknown');
}

/**
 * Players recruited as traitors during play (MODIFICATIONS 2), from the event log's 'recruit'
 * entries. HostPlayer does not carry recruitedAt; the log holds the last 200 entries, which covers
 * a whole game in practice. Empty for a redacted (house) view.
 */
export function recruitedIds(view: HostView): Set<string> {
  const out = new Set<string>();
  if (view.redacted) return out;
  for (const l of view.log) {
    const id = l.action === 'recruit' ? l.detail.playerId : null;
    if (typeof id === 'string') out.add(id);
  }
  // A recruit is a traitor now; drop anything the log says that the roster does not back up.
  for (const id of out) if (view.players.find((p) => p.id === id)?.role !== 'traitor') out.delete(id);
  return out;
}

export const PHASE_LABEL: Record<Phase, string> = {
  LOBBY: 'Lobby',
  BRIEFING: 'Briefing',
  ROLES: 'Role check',
  NEXT_UP: 'Next up',
  EYES_DOWN: 'Eyes down',
  QUESTION_DISCUSS: 'Question: discuss',
  QUESTION_ANSWER: 'Question: answers open',
  QUESTION_REVEAL: 'Question: reveal',
  TABLE_DISCUSS: 'Round table: discussion',
  TABLE_VOTE: 'Round table: vote',
  TABLE_REVOTE: 'Round table: revote',
  TABLE_REVEAL: 'Round table: reveal',
  FINAL_DECISION: 'Final decision',
  FINAL_DECISION_REVEAL: 'Final decision: reveal',
  FINALE: 'Finale',
  SPLITSTEAL_TALK: 'Split or steal: talk',
  SPLITSTEAL_CHOOSE: 'Split or steal: choose',
  SPLITSTEAL_REVEAL: 'Split or steal: reveal',
  TIEBREAK_QUESTION: 'Tie-break: guesses',
  TIEBREAK_REVEAL: 'Tie-break: reveal',
  ENDED: 'Game over',
};

/** Pointer-held "show roles" control. Children render with `shown`. */
export function useHold(): [boolean, React.HTMLAttributes<HTMLButtonElement>] {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!held) return;
    const off = () => setHeld(false);
    window.addEventListener('pointerup', off);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('pointerup', off);
      window.removeEventListener('blur', off);
    };
  }, [held]);
  return [
    held,
    {
      onPointerDown: (e) => {
        e.preventDefault();
        setHeld(true);
      },
      onPointerUp: () => setHeld(false),
      onPointerCancel: () => setHeld(false),
      onPointerLeave: () => setHeld(false),
      onKeyDown: (e) => {
        if (e.key === ' ' || e.key === 'Enter') setHeld(true);
      },
      onKeyUp: () => setHeld(false),
      onContextMenu: (e) => e.preventDefault(),
    },
  ];
}

export function HoldToShow({ held, bind, label }: { held: boolean; bind: React.HTMLAttributes<HTMLButtonElement>; label?: string }) {
  return (
    <button type="button" className={held ? s.holdBtnActive : s.holdBtn} {...bind}>
      {held ? 'Showing roles' : label ?? 'Hold to show roles'}
    </button>
  );
}

export function RoleText({ role }: { role: 'traitor' | 'faithful' | null }) {
  if (!role) return <span className={s.muted}>not drawn</span>;
  return <span className={role === 'traitor' ? s.roleTraitor : s.roleFaithful}>{role === 'traitor' ? 'Traitor' : 'Faithful'}</span>;
}

// ---------------------------------------------------------------------------
// Role visibility: open by default; "Hide roles" switches to hold-to-show.

const HIDE_KEY = 'traitors.console.hideRoles';

export const RolesHiddenContext = createContext(false);

/** The console-wide "Hide roles" preference, remembered in localStorage. */
export function useHideRolesPref(): [boolean, (v: boolean) => void] {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      setHidden(window.localStorage.getItem(HIDE_KEY) === '1');
    } catch {
      /* storage unavailable */
    }
  }, []);
  const set = useCallback((v: boolean) => {
    setHidden(v);
    try {
      window.localStorage.setItem(HIDE_KEY, v ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  }, []);
  return [hidden, set];
}

/** Whether roles are visible now, plus the hold control to render (null when roles are open). */
export function useRoleShown(): { shown: boolean; control: React.ReactNode } {
  const hidden = useContext(RolesHiddenContext);
  const [held, bind] = useHold();
  if (!hidden) return { shown: true, control: null };
  return { shown: held, control: <HoldToShow held={held} bind={bind} /> };
}

/** Anonymous A/B/C/D counts, correct option highlighted. */
export function SpreadRow({ spread, correctIndex }: { spread: AnswerSpread | null | undefined; correctIndex?: number | null }) {
  if (!spread) return null;
  const keys = ['A', 'B', 'C', 'D'] as const;
  return (
    <span className={s.spread}>
      {keys.map((k, i) => (
        <span key={k} className={i === correctIndex ? s.spreadCorrect : s.spreadCell} title={`${spread[k]} chose ${k}`}>
          {k} {spread[k]}
        </span>
      ))}
      {spread.none > 0 && (
        <span className={s.spreadCell} title={`${spread.none} did not answer`}>
          – {spread.none}
        </span>
      )}
    </span>
  );
}

export function fmtNum(n: number | null | undefined): string {
  if (n == null) return '';
  return n.toLocaleString('en-GB', { maximumFractionDigits: 3 });
}

/** Tie-break answers and guesses: year-like integers (1000 to 2999, no unit) print without a separator. */
export function fmtAnswer(n: number | null | undefined, unit?: string | null): string {
  if (n == null) return '';
  if (!unit?.trim() && Number.isInteger(n) && n >= 1000 && n <= 2999) return String(n);
  return fmtNum(n);
}
