'use client';

import type { PlayerScreen } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import { useHold } from './useHold';
import { Centre } from './Simple';
import styles from './play.module.css';

type EyesDownData = Extract<PlayerScreen, { type: 'eyesDown' }>;

/**
 * EYES_DOWN (house). One component for every role: the questions, their options and a
 * "hold to study" control. Marks (traitors only) change option colours only while the
 * control is held, so faithful and traitor phones look the same until then, and a held
 * faithful phone simply shows nothing marked.
 */
export function EyesDownScreen({ e }: { e: EyesDownData }) {
  const { held, handlers } = useHold();
  const marks = held ? e.marks : undefined;
  const count = e.questions.length;
  return (
    <>
      <div>
        <p className={styles.kicker}>
          Eyes down · Round {e.round} · {e.value} points each
        </p>
        <p className={styles.muted}>
          Study the {count === 1 ? 'question' : `${count} questions`} coming up. Keep your eyes on your own phone.
        </p>
      </div>
      <ol className={styles.edList}>
        {e.questions.map((q, k) => (
          <li key={q.number} className={styles.edQuestion}>
            <p className={styles.edText}>
              <span className={styles.edNumber}>Q{q.number}</span> {q.text}
            </p>
            <div className={styles.edOptions}>
              {q.options.map((text, i) => (
                <div key={i} className={`${styles.edOption} ${marks && marks[k] === i ? styles.optCorrect : ''}`}>
                  <span className={styles.letter}>{OPTION_LETTERS[i]}</span>
                  <span>{text}</span>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <div className={styles.edHoldBar}>
        <div
          className={`${styles.edHold} ${held ? styles.holdActive : ''}`}
          role="button"
          tabIndex={0}
          aria-label="Hold to study"
          aria-pressed={held}
          {...handlers}
        >
          {held ? 'Studying…' : 'Hold to study'}
        </div>
      </div>
    </>
  );
}

/** EYES_DOWN for banished players and watchers. */
export function EyesDownWaitScreen({ round }: { round: number }) {
  return <Centre kicker={`Eyes down · Round ${round}`} title="Eyes down" lines={['The others are studying the next round.', 'Sit tight. The questions start soon.']} />;
}
