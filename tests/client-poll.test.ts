import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyPollBody,
  computeOnline,
  Poller,
  retryDelayMs,
  withSince,
  type FetchFn,
  type PollSnapshot,
} from '@/lib/client/pollCore';

interface V {
  rev: number;
  serverNow: number;
  label: string;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('retryDelayMs', () => {
  it('polls every interval on success, then 1 s, then 2 s (cap)', () => {
    expect(retryDelayMs(0)).toBe(1000);
    expect(retryDelayMs(0, 1500)).toBe(1500);
    expect(retryDelayMs(1)).toBe(1000);
    expect(retryDelayMs(2)).toBe(2000);
    expect(retryDelayMs(9)).toBe(2000);
  });
});

describe('computeOnline', () => {
  it('goes offline after 2 consecutive failures', () => {
    expect(computeOnline(1, 0, 100)).toBe(true);
    expect(computeOnline(2, 0, 100)).toBe(false);
  });
  it('goes offline after 4 s without success', () => {
    expect(computeOnline(0, 0, 4000)).toBe(true);
    expect(computeOnline(0, 0, 4001)).toBe(false);
  });
});

describe('withSince / classifyPollBody', () => {
  it('appends since', () => {
    expect(withSince('/api/play/view', null)).toBe('/api/play/view');
    expect(withSince('/api/play/view', 7)).toBe('/api/play/view?since=7');
    expect(withSince('/x?a=1', 7)).toBe('/x?a=1&since=7');
  });
  it('classifies bodies', () => {
    expect(classifyPollBody({ unchanged: true, rev: 3, serverNow: 9 })).toEqual({ kind: 'unchanged', rev: 3, serverNow: 9 });
    expect(classifyPollBody({ movedToAnotherDevice: true, serverNow: 9 })).toEqual({ kind: 'moved', serverNow: 9 });
    expect(classifyPollBody({ rev: 3, serverNow: 9, kind: 'player' })?.kind).toBe('view');
    expect(classifyPollBody({ error: 'x' })).toBeNull();
    expect(classifyPollBody(null)).toBeNull();
  });
});

describe('Poller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(responder: (url: string, n: number) => Promise<Response>) {
    const calls: { url: string; at: number; headers: unknown }[] = [];
    const snaps: PollSnapshot<V>[] = [];
    const fetchFn: FetchFn = (url, init) => {
      calls.push({ url, at: Date.now(), headers: init.headers });
      return responder(url, calls.length);
    };
    const poller = new Poller<V>({
      url: '/api/play/view',
      headers: { 'x-player-token': 't' },
      onChange: (s) => snaps.push(s),
      fetchFn,
    });
    return { poller, calls, snaps, last: () => snaps[snaps.length - 1] };
  }

  it('polls at once, then every second with since=rev, keeping data on unchanged', async () => {
    const { poller, calls, last } = setup(async (_u, n) =>
      n === 1 ? jsonResponse({ rev: 5, serverNow: Date.now(), label: 'a' }) : jsonResponse({ unchanged: true, rev: 5, serverNow: Date.now() }),
    );
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/play/view');
    expect(calls[0].headers).toEqual({ 'x-player-token': 't' });
    expect(last().data?.label).toBe('a');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toBe('/api/play/view?since=5');
    expect(last().data?.label).toBe('a');
    expect(last().online).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(calls).toHaveLength(5);
    poller.stop();
  });

  it('backs off 1 s then 2 s and reports offline after 2 failures, recovering on success', async () => {
    let fail = true;
    const { poller, calls, last } = setup(async () => {
      if (fail) throw new TypeError('network');
      return jsonResponse({ rev: 1, serverNow: Date.now(), label: 'ok' });
    });
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect(last().online).toBe(true);
    await vi.advanceTimersByTimeAsync(1000); // retry after 1 s
    expect(calls).toHaveLength(2);
    expect(last().online).toBe(false);
    await vi.advanceTimersByTimeAsync(1999);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1); // then 2 s
    expect(calls).toHaveLength(3);
    const gaps = calls.slice(1).map((c, i) => c.at - calls[i].at);
    expect(gaps).toEqual([1000, 2000]);
    fail = false;
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toHaveLength(4);
    expect(last().online).toBe(true);
    expect(last().data?.label).toBe('ok');
    poller.stop();
  });

  it('pollNow polls immediately (visibility / online events)', async () => {
    const { poller, calls } = setup(async () => jsonResponse({ rev: 1, serverNow: Date.now(), label: 'x' }));
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(300);
    poller.pollNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(2);
    expect(calls[1].at - calls[0].at).toBe(300);
    // the regular schedule restarts from the immediate poll
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(3);
    poller.stop();
  });

  it('keeps one request in flight at a time', async () => {
    let resolve: ((r: Response) => void) | null = null;
    const { poller, calls } = setup(
      () =>
        new Promise<Response>((r) => {
          resolve = r;
        }),
    );
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    poller.pollNow();
    poller.pollNow();
    expect(calls).toHaveLength(1);
    resolve!(jsonResponse({ rev: 1, serverNow: Date.now(), label: 'x' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(2); // the queued immediate poll
    poller.stop();
  });

  it('reports offline when a request hangs for 4 s', async () => {
    const { poller, last } = setup(() => new Promise<Response>(() => {}));
    poller.start();
    await vi.advanceTimersByTimeAsync(3000);
    expect(last()?.online ?? true).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(last().online).toBe(false);
    poller.stop();
  });

  it('stops on moved and resumes after resume()', async () => {
    let moved = true;
    const { poller, calls, last } = setup(async () =>
      moved ? jsonResponse({ movedToAnotherDevice: true, serverNow: Date.now() }) : jsonResponse({ rev: 2, serverNow: Date.now(), label: 'back' }),
    );
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(last().moved).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
    moved = false;
    poller.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(last().moved).toBe(false);
    expect(last().data?.label).toBe('back');
    poller.stop();
  });

  it('replace installs a POST view and uses its rev for since', async () => {
    const { poller, calls, last } = setup(async () => jsonResponse({ unchanged: true, rev: 9, serverNow: Date.now() }));
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    poller.replace({ rev: 9, serverNow: Date.now(), label: 'posted' });
    expect(last().data?.label).toBe('posted');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[calls.length - 1].url).toBe('/api/play/view?since=9');
    poller.stop();
  });

  it('records API errors without going offline', async () => {
    const { poller, last } = setup(async () => jsonResponse({ error: 'unauthorized', message: 'no' }, 401));
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(last().error?.error).toBe('unauthorized');
    expect(last().online).toBe(true);
    poller.stop();
  });

  it('estimates the server offset', async () => {
    const { poller, last } = setup(async () => jsonResponse({ rev: 1, serverNow: Date.now() + 5000, label: 'x' }));
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(last().serverOffsetMs).toBe(5000);
    poller.stop();
  });

  it('ignores a polled view older than the one shown', async () => {
    let n = 0;
    const { poller, last } = setup(async () => jsonResponse({ rev: 3, serverNow: Date.now(), label: `poll${++n}` }));
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    poller.replace({ rev: 7, serverNow: Date.now(), label: 'posted' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(last().data?.label).toBe('posted');
    poller.stop();
  });
});
