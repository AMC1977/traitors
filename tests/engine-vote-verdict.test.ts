import { describe, expect, it } from 'vitest';
import { Game } from './engine-helpers';

function toVotesBeat(manualReveals: boolean): Game {
  const g = Game.start(8);
  if (manualReveals) g.host({ type: 'update_settings', patch: { manualReveals: true } });
  const [a1, a2, a3, a4] = g.team(0);
  g.toPhase('TABLE_VOTE');
  for (const v of [a1, a3, a4]) g.vote(v, a2);
  g.vote(a2, a1);
  g.next();
  g.until((x) => x.phase === 'TABLE_REVEAL');
  g.until((x) => x.s.phase!.tableBeats![x.s.phase!.beatIndex!].kind === 'VOTES' || x.phase !== 'TABLE_REVEAL', 50);
  return g;
}

describe('vote totals are followed by the verdict', () => {
  for (const manual of [false, true]) {
    it(`the verdict appears 2 s after the totals without a button press (manual reveals ${manual ? 'on' : 'off'})`, () => {
      const g = toVotesBeat(manual);
      expect(g.phase).toBe('TABLE_REVEAL');
      const ph = g.s.phase!;
      expect(ph.tableBeats![ph.beatIndex!].kind).toBe('VOTES');
      expect(ph.durationMs).toBe(2000);
      g.wait(2000);
      const after = g.s.phase!;
      expect(after.tableBeats![after.beatIndex!].kind).toBe('NAME');
    });
  }
});
