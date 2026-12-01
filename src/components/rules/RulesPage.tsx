'use client';

import { useEffect } from 'react';
import type { GameMode } from '@/lib/types';
import { RulesView } from './RulesView';
import { useRules } from './useRules';
import styles from './rules.module.css';

/** Full rules page. Rendered client-side from /api/rules or /api/rules/[code]. */
export function RulesPage({ code, mode = null }: { code: string | null; mode?: GameMode | null }) {
  const state = useRules(code, true, mode);
  const ready = state.status === 'ready' ? state.rules : null;
  const house = ready ? ready.mode === 'house' : !code && mode === 'house';
  let title = 'How to play The Traitors Quiz';
  let sub = 'The same rules for every player. Two minutes to read.';
  if (house) {
    title = ready?.sessionName || 'House party rules';
    sub = ready?.sessionName ? 'House party rules for The Traitors Quiz' : 'The Traitors Quiz for one table of 5 to 8. Two minutes to read.';
  } else if (ready?.sessionName) {
    sub = `Rules for ${ready.sessionName}`;
  }
  const houseName = house ? ready?.sessionName ?? null : null;
  useEffect(() => {
    if (houseName) document.title = `${houseName} | Rules`;
  }, [houseName]);
  return (
    <main className={styles.page}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.sub}>{sub}</p>
      {state.status === 'loading' && <p className={styles.note}>Loading the rules…</p>}
      {state.status === 'error' && <p className={styles.note}>The rules could not be loaded. Check your signal and refresh the page.</p>}
      {state.status === 'ready' && <RulesView rules={state.rules.rules} />}
    </main>
  );
}
