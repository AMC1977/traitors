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
        <p className={styles.big}>Hold to see your role</p>
        <p className={styles.muted}>Keep your finger down. Tell nobody.</p>
        {held && (
          <RoleReveal
            role={role}
            line={howToWin}
            answers={replacementBriefing}
            answersLine="You replace a missing traitor. The answers:"
          />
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

/**
 * One word filling the screen while the finger is down. The word is stretched to the full width and
 * a fixed share of the height, so it reads at arm's length on any phone. Same dark background for
 * both roles.
 */
function RoleReveal({ role, line, answers = null, answersLine }: { role: Role; line: string; answers?: BriefingQuestion[] | null; answersLine?: string }) {
  const word = role === 'traitor' ? 'TRAITOR' : 'FAITHFUL';
  return (
    <div className={styles.roleFull} data-role-reveal>
      <svg className={styles.roleWord} viewBox="0 0 300 72" preserveAspectRatio="none" role="img" aria-label={word}>
        <text x="0" y="71.5" textLength="300" lengthAdjust="spacingAndGlyphs" fill={role === 'traitor' ? 'var(--bad)' : 'var(--good)'}>
          {word}
        </text>
      </svg>
      <p className={styles.roleLine}>{line}</p>
      {answers && answers.length > 0 && (
        <>
          <p className={`${styles.muted} ${styles.small}`} style={{ margin: 0 }}>{answersLine}</p>
          <AnswerKey questions={answers} />
        </>
      )}
    </div>
  );
}

/** Questions with the correct option marked, for a traitor with no other way to learn them. */
function AnswerKey({ questions }: { questions: BriefingQuestion[] }) {
  return (
    <ol className={styles.answerKey}>
      {questions.map((q) => (
        <li key={q.number}>
          <strong>
            {q.number}. {OPTION_LETTERS[q.correctIndex]}: {q.options[q.correctIndex]}
          </strong>
          <span className={styles.answerKeyText}>{q.text}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * ROLE_CHECK, after round tables 1 and 2: the same "hold to check your role" card for every living
 * player. Anything role-specific (a successor's news included) renders only while it is held.
 */
export function RoleCheckScreen({ check }: { check: RoleCheck | null }) {
  const { held, handlers } = useHold();
  if (!check) {
    return (
      <div className={styles.center}>
        <p className={styles.kicker}>Role check</p>
        <h1 className={styles.big}>Everyone is checking their role</h1>
        <p className={styles.muted}>The game carries on in a moment.</p>
      </div>
    );
  }
  return (
    <>
      <p className={styles.kicker} style={{ textAlign: 'center' }}>
        Role check
      </p>
      <div
        className={`${styles.hold} ${held ? styles.holdActive : ''}`}
        role="button"
        tabIndex={0}
        aria-label="Hold to check your role"
        {...handlers}
      >
        <p className={styles.big}>Hold to check your role</p>
        <p className={styles.muted}>Keep your finger down. Tell nobody.</p>
        {held && <RoleReveal role={check.role} line={check.howToWin} answers={check.briefing} answersLine="The questions still to come, with the answers:" />}
      </div>
      <p className={styles.status}>Everyone checks, every time. Roles can change.</p>
    </>
  );
}
