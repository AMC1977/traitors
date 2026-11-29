/** Per-instance brute-force brake for /api/host/login. */
export const loginLimitConfig = {
  /** Fixed delay before answering a wrong passcode. */
  delayMs: 800,
  /** Failures allowed per IP within the window before every attempt is refused.
   * Generous because a whole party shares one Wi-Fi IP. */
  maxFailures: 30,
  windowMs: 60_000,
};

const failures = new Map<string, number[]>();

export function clientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  const first = xff?.split(',')[0]?.trim();
  return first || req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function recent(ip: string, now: number): number[] {
  const list = (failures.get(ip) ?? []).filter((t) => now - t < loginLimitConfig.windowMs);
  if (list.length) failures.set(ip, list);
  else failures.delete(ip);
  return list;
}

export function isLockedOut(ip: string, now: number = Date.now()): boolean {
  return recent(ip, now).length >= loginLimitConfig.maxFailures;
}

export function recordFailure(ip: string, now: number = Date.now()): void {
  const list = recent(ip, now);
  list.push(now);
  failures.set(ip, list);
  // Keep memory bounded on a long-lived instance.
  if (failures.size > 10_000) failures.delete(failures.keys().next().value as string);
}

export function resetLoginLimits(): void {
  failures.clear();
}

export function failureDelay(): Promise<void> {
  return new Promise((r) => setTimeout(r, loginLimitConfig.delayMs));
}
