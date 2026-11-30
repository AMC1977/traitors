/** Parse a typed tie-break guess: "1,200", "1 200", "3.5", "-4". null if not a finite number within ±1e12. */
export function parseGuess(raw: string): number | null {
  const s = raw.trim().replace(/[\s,_  ']/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || Math.abs(n) > 1e12) return null;
  return n;
}

/** True for a bare integer that reads like a year (1000 to 2999, no unit). */
export function looksLikeYear(n: number, unit?: string | null): boolean {
  return !unit?.trim() && Number.isInteger(n) && n >= 1000 && n <= 2999;
}

/**
 * "1,200" style (en-GB grouping, up to 3 decimals), except year-like numbers
 * ("1843", not "1,843") when there is no unit. Pass yearRule false for distances.
 */
export function formatNumber(n: number, unit?: string | null, yearRule = true): string {
  if (yearRule && looksLikeYear(n, unit)) return String(n);
  return n.toLocaleString('en-GB', { maximumFractionDigits: 3 });
}
