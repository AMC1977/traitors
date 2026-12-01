import { describe, expect, it } from 'vitest';
import type { PlayerAction } from '@/lib/types';
import { ActionQueue, slotKey } from '@/lib/client/actionQueue';
import { nextActionSeq } from '@/lib/client/device';
import { claimRetryDelayMs, claimShouldRetry, actionErrorMessage } from '@/components/play/api';
import { formatNumber, looksLikeYear } from '@/components/play/guess';

function deferred() {
  let resolve!: (ok: boolean) => void;
  const promise = new Promise<boolean>((r) => (resolve = r));
  return { promise, resolve };
}

describe('slotKey', () => {
  it('separates questions and vote stages', () => {
    expect(slotKey({ type: 'answer', questionIndex: 2, option: 1 })).toBe('answer:2');
    expect(slotKey({ type: 'vote', table: 1, stage: 'revote', target: 'x' })).toBe('vote:1:revote');
    expect(slotKey({ type: 'split_steal_choice', choice: 'steal' })).toBe('split_steal_choice');
  });
});

describe('ActionQueue (latest tap wins)', () => {
  it('sends one request per slot at a time, then only the newest queued choice, with increasing seq', async () => {
    const sent: (PlayerAction & { seq: number })[] = [];
    const pending: ReturnType<typeof deferred>[] = [];
    let seq = 0;
    const q = new ActionQueue(
      (a) => {
        sent.push(a);
        const d = deferred();
        pending.push(d);
        return d.promise;
      },
      () => ++seq,
    );
    const a = (option: 0 | 1 | 2 | 3): PlayerAction => ({ type: 'answer', questionIndex: 0, option });
    const r1 = q.submit(a(0));
    const r2 = q.submit(a(1));
    const r3 = q.submit(a(2));
    const other = q.submit({ type: 'jury_picks', suspectIds: ['p_1'] });
    expect(sent.map((s) => s.type)).toEqual(['answer', 'jury_picks']); // other slot not blocked
    pending[0].resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(sent).toHaveLength(3);
    expect(sent[2]).toMatchObject({ type: 'answer', option: 2 }); // option 1 skipped
    expect(sent[2].seq).toBeGreaterThan(sent[1].seq);
    pending[1].resolve(true);
    expect(await other).toBe(true);
    pending[2].resolve(false);
    expect(await Promise.all([r1, r2, r3])).toEqual([false, false, false]); // all settle with the last result
  });

  it('a new submit after draining sends again', async () => {
    const sent: number[] = [];
    const q = new ActionQueue(async (x) => {
      sent.push(x.seq);
      return true;
    }, nextActionSeq);
    await q.submit({ type: 'confirm_role' });
    await q.submit({ type: 'confirm_role' });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBeGreaterThan(sent[0]);
  });
});

describe('nextActionSeq', () => {
  it('is strictly increasing without storage', () => {
    const xs = Array.from({ length: 5 }, () => nextActionSeq());
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThan(xs[i - 1]);
  });
});

describe('claim retry', () => {
  it('backs off 0.5, 1, 2, 4 s then every 5 s', () => {
    expect([0, 1, 2, 3, 4, 9].map(claimRetryDelayMs)).toEqual([500, 1000, 2000, 4000, 5000, 5000]);
  });
  it('retries network, conflict and 5xx; not definite answers', () => {
    expect(claimShouldRetry(null)).toBe(true);
    expect(claimShouldRetry({ error: 'conflict', message: '' }, 503)).toBe(true);
    expect(claimShouldRetry({ error: 'server_error', message: '' }, 500)).toBe(true);
    expect(claimShouldRetry({ error: 'bad_request', message: '' }, 429)).toBe(true);
    expect(claimShouldRetry({ error: 'wrong_status', message: '' }, 409)).toBe(false);
  });
  it('explains rate limiting', () => {
    expect(actionErrorMessage({ error: 'bad_request', message: '' }, 429)).toBe('Too many tries. Wait a minute.');
  });
});

describe('formatNumber', () => {
  it('never groups year-like numbers without a unit', () => {
    expect(formatNumber(1843)).toBe('1843');
    expect(formatNumber(2999, '')).toBe('2999');
    expect(looksLikeYear(1843, 'metres')).toBe(false);
  });
  it('groups other numbers en-GB style', () => {
    expect(formatNumber(1843, 'metres')).toBe('1,843');
    expect(formatNumber(3000)).toBe('3,000');
    expect(formatNumber(999)).toBe('999');
    expect(formatNumber(1500.5)).toBe('1,500.5');
    expect(formatNumber(1843, null, false)).toBe('1,843');
  });
});
