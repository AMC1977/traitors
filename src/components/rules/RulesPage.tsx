'use client';

import { RulesView } from './RulesView';
import { useRules } from './useRules';
import styles from './rules.module.css';

/** Full rules page. Rendered client-side from /api/rules or /api/rules/[code]. */
export function RulesPage({ code }: { code: string | null }) {
  const state = useRules(code);
  return (
    <main className={styles.page}>
      <h1 className={styles.title}>How to play The Traitors Quiz</h1>
      {state.status === 'ready' && state.rules.sessionName ? (
        <p className={styles.sub}>Rules for {state.rules.sessionName}</p>
      ) : (
        <p className={styles.sub}>The same rules for every player. Two minutes to read.</p>
      )}
      {state.status === 'loading' && <p className={styles.note}>Loading the rules…</p>}
      {state.status === 'error' && <p className={styles.note}>The rules could not be loaded. Check your signal and refresh the page.</p>}
      {state.status === 'ready' && <RulesView rules={state.rules.rules} />}
    </main>
  );
}
