import type { AnswerSpread, OptionIndex } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import styles from './play.module.css';

/**
 * The letter that must be correct, inferred from a spread and the correct
 * count: only when exactly one letter has that count (and it is not zero).
 */
export function inferCorrect(spread: AnswerSpread, correct: number): OptionIndex | null {
  if (correct <= 0) return null;
  const hits = OPTION_LETTERS.map((l, i) => (spread[l] === correct ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? (hits[0] as OptionIndex) : null;
}

/** Anonymous team spread, e.g. "B ×3 · D ×1 ✓ · no answer ×1". Letters with no votes are left out. */
export function SpreadLine({ spread, correctIndex }: { spread: AnswerSpread; correctIndex: OptionIndex | null }) {
  const items = OPTION_LETTERS.map((l, i) => ({ l, i, n: spread[l] })).filter((x) => x.n > 0);
  const label = [
    ...items.map((x) => `${x.l} ${x.n}${x.i === correctIndex ? ' correct' : ''}`),
    ...(spread.none > 0 ? [`no answer ${spread.none}`] : []),
  ].join(', ');
  return (
    <div className={styles.spread} aria-label={`Your team answered: ${label || 'nothing'}`}>
      {items.map((x) => (
        <span key={x.l} className={`${styles.spreadItem} ${x.i === correctIndex ? styles.spreadCorrect : ''}`}>
          {x.l} ×{x.n}
          {x.i === correctIndex ? ' ✓' : ''}
        </span>
      ))}
      {spread.none > 0 && <span className={`${styles.spreadItem} ${styles.spreadNone}`}>no answer ×{spread.none}</span>}
      {items.length === 0 && spread.none === 0 && <span className={styles.muted}>No answers</span>}
    </div>
  );
}
