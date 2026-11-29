/** Parse a typed tie-break guess: "1,200", "1 200", "3.5", "-4". null if not a finite number within ±1e12. */
export function parseGuess(raw: string): number | null {
  const s = raw.trim().replace(/[\s,_  ']/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || Math.abs(n) > 1e12) return null;
  return n;
}

/** "1,200" style, up to 3 decimal places. */
export function formatNumber(n: number): string {
  return n.toLocaleString('en-GB', { maximumFractionDigits: 3 });
}
