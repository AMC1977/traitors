import { SlidingWindow } from './rateLimit';

/** POST /api/join/[code]: per IP 10/minute, per session 60/minute (per instance). */
export const joinPerIp = new SlidingWindow(10, 60_000);
export const joinPerSession = new SlidingWindow(60, 60_000);

export function resetJoinLimits(): void {
  joinPerIp.reset();
  joinPerSession.reset();
}

/**
 * A short, non-identifying device label for the host's approval card, e.g.
 * "iPhone · Safari". The raw User-Agent is never stored.
 */
export function deviceLabel(ua: string | null): string {
  if (!ua) return 'Unknown device';
  const u = ua;
  let device = 'Device';
  if (/iPhone/i.test(u)) device = 'iPhone';
  else if (/iPad/i.test(u)) device = 'iPad';
  else if (/Android/i.test(u)) device = 'Android';
  else if (/Windows/i.test(u)) device = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(u)) device = 'Mac';
  else if (/CrOS/i.test(u)) device = 'Chromebook';
  else if (/Linux/i.test(u)) device = 'Linux';

  let browser = 'Browser';
  if (/SamsungBrowser/i.test(u)) browser = 'Samsung Internet';
  else if (/Edg(e|A|iOS)?\//i.test(u)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(u)) browser = 'Opera';
  else if (/Firefox\/|FxiOS/i.test(u)) browser = 'Firefox';
  else if (/CriOS|Chrome\//i.test(u)) browser = 'Chrome';
  else if (/Safari\//i.test(u)) browser = 'Safari';
  return `${device} · ${browser}`;
}
