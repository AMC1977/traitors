'use client';

import { useEffect, useState } from 'react';
import type { BriefingQuestion, Role } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import type { Act } from './PlayerApp';
import { useHold } from './useHold';
import styles from './play.module.css';

/**
 * ROLES. The card looks the same for everyone; the role and how to win are
 * rendered only while the card is held down.
 */
export function RoleScreen({
  role,
  howToWin,
  confirmed,
  replacementBriefing,
  act,
}: {
  role: Role;
  howToWin: string;
  confirmed: boolean;
  replacementBriefing: BriefingQuestion[] | null;
  act: Act;
}) {
  const { held, handlers } = useHold();
  const [seen, setSeen] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (held) setSeen(true);
  }, [held]);

  return (
    <>
      <p className={styles.kicker} style={{ textAlign: 'center' }}>
        Your role
      </p>
      <div
        className={`${styles.hold} ${held ? styles.holdActive : ''}`}
        role="button"
        tabIndex={0}
        aria-label="Hold to see your role"
        {...handlers}
      >
        {held ? (
          <>
            <p className={styles.big}>{role === 'traitor' ? 'You are a traitor' : 'You are faithful'}</p>
            <p className={styles.text}>{howToWin}</p>
            {replacementBriefing && (
              <>
                <p className={styles.muted}>You replace a missing traitor. The answers:</p>
                <ol className={styles.answerKey}>
                  {replacementBriefing.map((q) => (
                    <li key={q.number} style={{ marginBottom: 6 }}>
                      <strong>
                        {q.number}. {OPTION_LETTERS[q.correctIndex]}: {q.options[q.correctIndex]}
                      </strong>
                      <br />
                      <span className={styles.muted}>{q.text}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </>
        ) : (
          <>
            <p className={styles.big}>Hold to see your role</p>
            <p className={styles.muted}>Keep your finger down. Tell nobody.</p>
          </>
        )}
      </div>
      {confirmed ? (
        <p className={styles.status}>Got it. Wait for everyone else.</p>
      ) : (
        <button
          className={styles.primary}
          disabled={!seen || sending}
          onClick={async () => {
            setSending(true);
            await act({ type: 'confirm_role' });
            setSending(false);
          }}
        >
          Got it
        </button>
      )}
    </>
  );
}
