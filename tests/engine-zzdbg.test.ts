import { it } from 'vitest';
import { tick } from '@/lib/engine';
import { mulberry32 } from '@/lib/engine/rng';
import { host, rehearsal, T0 } from './engine-helpers';
it('dbg', () => {
  const runs: number[] = [];
  for (let seed = 1; seed <= 80; seed++) {
    const { state: s0, ctx } = rehearsal(seed);
    let now = T0 + 60_000; ctx.setNow(now);
    let s = host(s0, { type: 'start' }, ctx);
    const rng = mulberry32(seed * 101);
    while (s.status !== 'ended') { now += 1000; s = tick(s, now, rng); }
    runs.push(180 + (s.endedAt! - s.startedAt!) / 1000);
  }
  console.log(Math.min(...runs), Math.max(...runs));
});
