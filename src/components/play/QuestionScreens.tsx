'use client';

import { useState } from 'react';
import type { OptionIndex, PlayerScreen, PlayerView } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import type { Act } from './PlayerApp';
import { useHold } from './useHold';
import { SpreadLine } from './Spread';
import styles from './play.module.css';

type QuestionData = Extract<PlayerScreen, { type: 'question' }>;
type ResultData = Extract<PlayerScreen, { type: 'questionResult' }>;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Hidden from screen readers: read aloud, it would give the traitor away. */
function Tick() {
  return (
    <svg className={styles.tick} viewBox="0 0 20 20" aria-hidden="true" data-tick>
      <path d="M3 10.5 8 15.5 17.5 4.5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** QUESTION_DISCUSS / QUESTION_ANSWER. One component for every role. */
export function QuestionScreen({ q, act }: { q: QuestionData; act: Act }) {
  const { held, handlers } = useHold();
  const [pending, setPending] = useState<OptionIndex | null>(null);
  // Answers are open from the moment the question appears.
  const answering = q.canAnswer && !q.readOnly;
  const selected = q.readOnly ? null : (pending ?? q.myAnswer);
  const showTick = q.aidCorrectIndex !== undefined && (q.aidMode !== 'hold' || held);

  const choose = async (o: OptionIndex) => {
    if (!answering || o === selected) return;
    setPending(o);
    await act({ type: 'answer', questionIndex: q.number - 1, option: o });
    setPending(null);
  };

  let status: string;
  if (q.readOnly) status = 'You are watching. No answer from you on this one.';
  else if (!q.canAnswer) status = selected != null ? `Your answer: ${OPTION_LETTERS[selected]}.` : 'Answers are closed.';
  else if (pending != null) status = 'Sending…';
  else if (selected != null) status = `Your answer: ${OPTION_LETTERS[selected]}. You can change it until time runs out.`;
  else if (q.stage === 'discuss') status = 'Talk it over. Tap an answer when you are ready: it is secret.';
  else status = 'Last chance. Tap your answer.';

  return (
    <>
      <p className={styles.kicker}>
        Question {q.number} of 11 · Round {q.round} · {q.value} points
      </p>
      <p className={styles.question} {...handlers}>
        {q.text}
      </p>
      <div className={styles.options}>
        {q.options.map((text, i) => {
          const o = i as OptionIndex;
          const cls = [styles.option];
          if (!answering) cls.push(styles.optLocked);
          if (selected === o) cls.push(styles.optSelected);
          return (
            <button key={i} className={cls.join(' ')} disabled={!answering} onClick={() => void choose(o)} aria-pressed={selected === o}>
              <span className={styles.letter}>{OPTION_LETTERS[i]}</span>
              <span>{text}</span>
              {showTick && q.aidCorrectIndex === o && <Tick />}
            </button>
          );
        })}
      </div>
      {q.juryAnswer && (
        <p className={`${styles.muted} ${styles.small}`} style={{ textAlign: 'center', margin: 0 }}>
          Jury answer: this counts for your own jury score, not the team.
        </p>
      )}
      <p className={styles.status} aria-live="polite">
        {status}
      </p>
    </>
  );
}

/** QUESTION_REVEAL. */
export function QuestionResultScreen({ r, house = null }: { r: ResultData; house?: PlayerView['house'] }) {
  // A juror who answered gets myCorrect although the screen is read-only (MODIFICATIONS 3).
  const juryAnswered = r.readOnly && r.myAnswer != null && r.myCorrect != null;
  const showMine = !r.readOnly || juryAnswered;
  let mine: string | null = null;
  if (showMine) {
    if (r.myAnswer == null) mine = 'You did not answer in time.';
    else if (r.myCorrect) mine = `You got it right with ${OPTION_LETTERS[r.myAnswer]}.`;
    else mine = `Not this time. You chose ${OPTION_LETTERS[r.myAnswer]}.`;
  }
  return (
    <>
      <p className={styles.kicker}>
        Question {r.number} of 11 · Round {r.round}
      </p>
      <p className={styles.question}>{r.text}</p>
      <div className={styles.options}>
        {r.options.map((text, i) => {
          const cls = [styles.option];
          if (i === r.correctIndex) cls.push(styles.optCorrect);
          else {
            cls.push(styles.optLocked);
            if (showMine && r.myAnswer === i) cls.push(styles.optWrong);
          }
          return (
            <div key={i} className={cls.join(' ')}>
              <span className={styles.letter}>{OPTION_LETTERS[i]}</span>
              <span>{text}</span>
              {showMine && r.myAnswer === i && <span className={styles.optMark}>You</span>}
            </div>
          );
        })}
      </div>
      {mine && <p className={styles.big} style={{ fontSize: 24, textAlign: 'center' }}>{mine}</p>}
      {juryAnswered && (
        <p className={`${styles.muted} ${styles.small}`} style={{ textAlign: 'center', margin: 0 }}>
          {r.myCorrect ? 'A point for your jury score.' : 'Your jury score stays the same.'}
        </p>
      )}
      <div className={`${styles.card} ${styles.cardAccent}`} style={{ textAlign: 'center' }}>
        {house ? (
          <p className={styles.text}>
            The table: <strong>{r.teamCorrect} of {r.teamLiving}</strong> right
          </p>
        ) : (
          <p className={styles.text}>
            Your team: <strong>{r.teamCorrect} of {r.teamLiving}</strong> right
          </p>
        )}
        {r.teamSpread && (
          <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0' }}>
            <SpreadLine spread={r.teamSpread} correctIndex={r.correctIndex} />
          </div>
        )}
        <p className={styles.text}>
          +{plural(r.gainedDisplay, 'point', 'points')} · pot <strong>{r.potDisplay}</strong>
          {house ? ` of ${house.potTarget}` : ''}
        </p>
      </div>
      {r.funFact && <p className={styles.muted}>{r.funFact}</p>}
    </>
  );
}
