'use client';

import { useEffect } from 'react';
import { RulesView } from '@/components/rules/RulesView';
import { useRules } from '@/components/rules/useRules';
import styles from './play.module.css';

/**
 * Rules on top of the current screen. Purely client state: the screen below
 * stays mounted, polling and timers keep running.
 */
export function RulesOverlay({ code, onClose }: { code: string; onClose: () => void }) {
  const state = useRules(code);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Rules">
      <div className={styles.overlayBar}>
        <strong>Rules</strong>
        <button className={styles.close} onClick={onClose}>
          Close
        </button>
      </div>
      <div className={styles.overlayBody}>
        {state.status === 'loading' && <p className={styles.muted}>Loading the rules…</p>}
        {state.status === 'error' && <p className={styles.muted}>The rules could not be loaded. Close this and try again.</p>}
        {state.status === 'ready' && <RulesView rules={state.rules.rules} />}
      </div>
    </div>
  );
}
