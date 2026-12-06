'use client';

import { useState } from 'react';
import type { BriefingQuestion, OptionIndex, PlayerScreen, PlayerView } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import styles from './play.module.css';

type BriefingData = Extract<PlayerScreen, { type: 'briefing' }>;

/** Before the party (status published). Faithful and traitor versions differ by design. */
export function BriefingScreen({ view, b }: { view: PlayerView; b: BriefingData }) {
  const traitors = b.traitorCount;
  return (
    <div className={styles.brief}>
      <div className={styles.warning}>Read this alone and tell nobody what it says.</div>
      <div className={`${styles.card} ${styles.cardAccent}`}>
        <p className={styles.kicker}>{view.sessionName}</p>
        <h1 className={styles.big}>Hello {view.me.name}</h1>
        <p className={styles.text} style={{ marginTop: 8 }}>
          You are on{' '}
          <strong style={{ color: b.teamColour }}>{b.teamName}</strong>
          {b.teammates.length > 0 ? ` with ${b.teammates.join(', ')}.` : '.'}
        </p>
        {b.role === null ? (
          <p className={styles.text} style={{ marginTop: 16 }}>
            Your role is drawn when the game starts. Traitors see the answers during a short eyes down before each round.
          </p>
        ) : (
          <>
            <p className={styles.big} style={{ marginTop: 16 }}>
              {b.role === 'traitor' ? 'You are a traitor.' : 'You are faithful.'}
            </p>
            <p className={styles.text} style={{ marginTop: 8 }}>
              {b.role === 'traitor'
                ? 'Below are all 11 questions with the right answers. Learn them before the party. Your phone will give you no help during the game, and these answers disappear when the lobby opens.'
                : 'Score well, and find your traitor before the end.'}
            </p>
          </>
        )}
        <p className={styles.muted} style={{ marginTop: 8 }}>
          There {traitors === 1 ? 'is 1 traitor' : `are ${traitors} traitors`} in this game. {b.role === null ? 'Nobody will know who they are.' : 'Nobody knows who the others are.'}
        </p>
      </div>
      <a className={styles.link} href={`/rules/${encodeURIComponent(view.joinCode)}`}>
        Read the rules
      </a>
      <p className={styles.muted}>Keep this link. At the party it becomes your game screen.</p>
      {b.traitorBriefing && <TraitorQuestions questions={b.traitorBriefing.questions} changed={b.traitorBriefing.questionsChanged} />}
    </div>
  );
}

function TraitorQuestions({ questions, changed }: { questions: BriefingQuestion[]; changed: boolean }) {
  const [mode, setMode] = useState<'study' | 'test'>('study');
  const [picks, setPicks] = useState<Record<number, OptionIndex>>({});
  const answered = questions.filter((q) => picks[q.number] !== undefined);
  const right = answered.filter((q) => picks[q.number] === q.correctIndex).length;

  return (
    <>
      {changed && (
        <div className={styles.warning}>The questions have changed since the briefings were first sent. Learn them again.</div>
      )}
      <div className={styles.tabs} role="tablist">
        <button className={`${styles.tab} ${mode === 'study' ? styles.tabOn : ''}`} onClick={() => setMode('study')} role="tab" aria-selected={mode === 'study'}>
          The answers
        </button>
        <button
          className={`${styles.tab} ${mode === 'test' ? styles.tabOn : ''}`}
          onClick={() => {
            setMode('test');
            setPicks({});
          }}
          role="tab"
          aria-selected={mode === 'test'}
        >
          Test me
        </button>
      </div>
      {mode === 'test' && (
        <p className={styles.status}>
          {answered.length === 0
            ? 'Tap the answer you think is right for each question.'
            : `${right} of ${answered.length} right${answered.length === questions.length ? '. Tap Test me to start again.' : ' so far.'}`}
        </p>
      )}
      {questions.map((q) => (
        <div key={q.number} className={styles.bq}>
          <span className={styles.bqHead}>
            Question {q.number} · Round {q.round} · {q.value} points
          </span>
          <p className={styles.bqText}>{q.text}</p>
          {mode === 'study' ? (
            <>
              {q.options.map((o, i) => (
                <div key={i} className={`${styles.bqOpt} ${i === q.correctIndex ? styles.bqCorrect : ''}`}>
                  <strong>{OPTION_LETTERS[i]}</strong>
                  <span>{o}</span>
                  {i === q.correctIndex && <span style={{ marginLeft: 'auto' }}>✓</span>}
                </div>
              ))}
              <p className={styles.bqAnswer}>
                Answer: {OPTION_LETTERS[q.correctIndex]}, {q.options[q.correctIndex]}
              </p>
            </>
          ) : (
            <TestQuestion q={q} pick={picks[q.number]} onPick={(o) => setPicks((p) => (p[q.number] !== undefined ? p : { ...p, [q.number]: o }))} />
          )}
        </div>
      ))}
    </>
  );
}

function TestQuestion({ q, pick, onPick }: { q: BriefingQuestion; pick: OptionIndex | undefined; onPick: (o: OptionIndex) => void }) {
  const done = pick !== undefined;
  return (
    <div className={styles.options}>
      {q.options.map((o, i) => {
        const cls = [styles.option];
        if (done) {
          if (i === q.correctIndex) cls.push(styles.optCorrect);
          else if (i === pick) cls.push(styles.optWrong);
          else cls.push(styles.optLocked);
        }
        return (
          <button key={i} className={cls.join(' ')} disabled={done} onClick={() => onPick(i as OptionIndex)}>
            <span className={styles.letter}>{OPTION_LETTERS[i]}</span>
            <span>{o}</span>
            {done && i === pick && <span className={styles.optMark}>{i === q.correctIndex ? 'Right' : 'Wrong'}</span>}
          </button>
        );
      })}
    </div>
  );
}
