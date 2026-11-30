/**
 * The client IP as set by the platform, never a client-supplied value.
 * - On Vercel (process.env.VERCEL), the platform always sets `x-real-ip` (and
 *   `x-vercel-forwarded-for`); a client-supplied `x-forwarded-for` is ignored.
 * - Elsewhere: `x-real-ip` from a trusted reverse proxy, else the LAST hop of
 *   `x-forwarded-for` (the one the nearest proxy appended). Next.js route handlers
 *   do not expose the socket address, so with no proxy headers at all every client
 *   shares the 'unknown' bucket; put a reverse proxy in front when self-hosting.
 */
export function clientIp(req: Request): string {
  const real = req.headers.get('x-real-ip')?.trim();
  if (real) return real;
  const headers = process.env.VERCEL ? ['x-vercel-forwarded-for'] : ['x-vercel-forwarded-for', 'x-forwarded-for'];
  for (const h of headers) {
    const v = req.headers.get(h);
    if (v) {
      const hops = v.split(',').map((x) => x.trim()).filter(Boolean);
      if (hops.length) return hops[hops.length - 1];
    }
  }
  return 'unknown';
}

/** Per-instance sliding-window counter (in memory; resets on cold start). */
export class SlidingWindow {
  private hits = new Map<string, number[]>();

  constructor(
    public limit: number,
    public windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  private recent(key: string, now: number): number[] {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  count(key: string, now: number = Date.now()): number {
    return this.recent(key, now).length;
  }

  isOver(key: string, now: number = Date.now()): boolean {
    return this.recent(key, now).length >= this.limit;
  }

  record(key: string, now: number = Date.now()): void {
    const list = this.recent(key, now);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > this.maxKeys) this.hits.delete(this.hits.keys().next().value as string);
  }

  /** Records a hit and returns true if it is within the limit. */
  take(key: string, now: number = Date.now()): boolean {
    if (this.isOver(key, now)) return false;
    this.record(key, now);
    return true;
  }

  reset(): void {
    this.hits.clear();
  }
}
