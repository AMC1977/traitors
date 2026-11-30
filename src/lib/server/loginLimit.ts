import { SlidingWindow } from './rateLimit';

export { clientIp } from './rateLimit';

/** Per-instance brute-force brake for /api/host/login. */
export const loginLimitConfig = {
  /** Fixed delay before answering a wrong passcode. */
  delayMs: 800,
};

/** Generous because a whole party shares one Wi-Fi IP. */
const failures = new SlidingWindow(30, 60_000);

export function isLockedOut(ip: string, now: number = Date.now()): boolean {
  return failures.isOver(ip, now);
}

export function recordFailure(ip: string, now: number = Date.now()): void {
  failures.record(ip, now);
}

export function resetLoginLimits(): void {
  failures.reset();
}

export function failureDelay(): Promise<void> {
  return new Promise((r) => setTimeout(r, loginLimitConfig.delayMs));
}
