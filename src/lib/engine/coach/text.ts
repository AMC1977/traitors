/** Pure string helpers shared by the coach (no game state). */

export function joinNames(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/** "15 seconds", or with hyphen "20-second". */
export function secondsText(ms: number, adjective = false): string {
  const s = Math.round(ms / 1000);
  if (adjective) return `${s}-second`;
  return `${s} second${s === 1 ? '' : 's'}`;
}

/** "1:05", "0:09". */
export function clock(ms: number | null): string {
  if (ms == null) return '';
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** "1,843" style, U.K. grouping; up to two decimals. */
export function formatNumber(n: number | null): string {
  if (n == null) return '';
  if (Number.isInteger(n) && Math.abs(n) < 10000) return String(n);
  return n.toLocaleString('en-GB', { maximumFractionDigits: 2 });
}
