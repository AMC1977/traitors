import type { Ms, OriginRecord } from '@/lib/types';
import { deviceLabel } from './joinLimit';
import { clientIp } from './rateLimit';

/** A geo header from the platform, decoded and trimmed, or null. */
function geo(req: Request, name: string): string | null {
  // Only the platform's own headers are trusted; elsewhere a client could send them.
  if (!process.env.VERCEL) return null;
  const raw = req.headers.get(name);
  if (!raw) return null;
  let v = raw;
  try {
    v = decodeURIComponent(raw);
  } catch {
    // keep the raw value
  }
  v = v.trim().slice(0, 80);
  return v === '' ? null : v;
}

/**
 * Where a request came from: the platform's client IP, a short device label and, on
 * Vercel, the rough location it attaches. For the console only. A browser sends no
 * hostname or MAC address, so neither can be recorded.
 */
export function requestOrigin(req: Request, now: Ms): OriginRecord {
  return {
    at: now,
    ip: clientIp(req).slice(0, 64),
    device: deviceLabel(req.headers.get('user-agent')),
    city: geo(req, 'x-vercel-ip-city'),
    region: geo(req, 'x-vercel-ip-country-region'),
    country: geo(req, 'x-vercel-ip-country'),
  };
}
