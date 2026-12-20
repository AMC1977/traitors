'use client';

import { useEffect, useState } from 'react';
import type { BriefingQuestion, Role, RoleCheck } from '@/lib/types';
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
                <AnswerKey questions={replacementBriefing} />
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

/** The remaining questions with the correct option marked (replacement or recruited traitor). */
export function AnswerKey({ questions }: { questions: BriefingQuestion[] }) {
  return (
    <ol className={styles.answerKey}>
      {questions.map((q) => (
        <li key={q.number} style={{ marginBottom: 6 }}>
          <strong>
            {q.number}. {OPTION_LETTERS[q.correctIndex]}: {q.options[q.correctIndex]}
          </strong>
          <br />
          <span className={styles.muted}>{q.text}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Teams, the round cards after round tables 1 and 2: every living player gets the same
 * "hold to check your role" card. Anything role-specific (including a recruit's news and
 * answers) renders only while the card is held, so phones look identical otherwise.
 */
export function RoleCheckHold({ check }: { check: RoleCheck }) {
  const { held, handlers } = useHold();
  return (
    <div
      className={`${styles.hold} ${held ? styles.holdActive : ''}`}
      style={{ minHeight: 180, marginTop: 16, width: '100%' }}
      role="button"
      tabIndex={0}
      aria-label="Hold to check your role"
      {...handlers}
    >
      {held ? (
        <>
          {check.recruited && <p className={`${styles.big} ${styles.recruited}`}>You have been recruited</p>}
          <p className={styles.big}>{check.role === 'traitor' ? 'You are a traitor' : 'You are faithful'}</p>
          <p className={styles.text}>{check.howToWin}</p>
          {check.recruited && check.briefing && check.briefing.length > 0 && (
            <>
              <p className={styles.muted}>The questions still to come, with the answers:</p>
              <AnswerKey questions={check.briefing} />
            </>
          )}
        </>
      ) : (
        <>
          <p className={styles.big} style={{ fontSize: 24 }}>
            Hold to check your role
          </p>
          <p className={styles.muted}>Keep your finger down. Tell nobody.</p>
        </>
      )}
    </div>
  );
}
