import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { ConfigError } from '@/lib/store/errors';
import { ApiFailure } from './http';

export const HOST_COOKIE = 'traitors_host';
const HOST_COOKIE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEV_PASSCODE = 'traitors';

/** The host passcode: HOST_PASSCODE, or 'traitors' outside production. Throws ConfigError in production when unset. */
export function hostPasscode(): string {
  const p = process.env.HOST_PASSCODE;
  if (p) return p;
  if (process.env.NODE_ENV !== 'production') return DEV_PASSCODE;
  throw new ConfigError('HOST_PASSCODE is not set. Set it in the deployment environment to use the console.');
}

function sha256(s: string): Buffer {
  return createHash('sha256').update(s, 'utf8').digest();
}

export function passcodeMatches(given: string): boolean {
  return timingSafeEqual(sha256(given), sha256(hostPasscode()));
}

function sign(exp: number): string {
  return createHmac('sha256', hostPasscode()).update(`host:${exp}`, 'utf8').digest('base64url');
}

export function makeHostCookieValue(now: number = Date.now()): string {
  const exp = now + HOST_COOKIE_TTL_MS;
  return `${exp}.${sign(exp)}`;
}

function secureFlag(): string {
  return process.env.NODE_ENV === 'production' ? '; Secure' : '';
}

export function hostCookieHeader(now: number = Date.now()): string {
  const maxAge = Math.floor(HOST_COOKIE_TTL_MS / 1000);
  return `${HOST_COOKIE}=${makeHostCookieValue(now)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureFlag()}`;
}

export function clearHostCookieHeader(): string {
  return `${HOST_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag()}`;
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      const v = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(v);
      } catch {
        return v;
      }
    }
  }
  return null;
}

export function verifyHostCookieValue(value: string | null, now: number = Date.now()): boolean {
  if (!value) return false;
  const dot = value.indexOf('.');
  if (dot <= 0) return false;
  const expStr = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  if (!/^\d+$/.test(expStr)) return false;
  const exp = Number(expStr);
  if (!(exp > now)) return false;
  const expected = Buffer.from(sign(exp), 'utf8');
  const got = Buffer.from(sig, 'utf8');
  if (expected.length !== got.length) return false;
  return timingSafeEqual(expected, got);
}

export function isHost(req: Request): boolean {
  return verifyHostCookieValue(readCookie(req, HOST_COOKIE));
}

/** Throws `unauthorized` unless the request carries a valid host cookie (or `config` if the passcode is missing). */
export function requireHost(req: Request): void {
  if (!isHost(req)) throw new ApiFailure('unauthorized', 'Log in to the console first.');
}

export function playerToken(req: Request): string | null {
  const t = req.headers.get('x-player-token');
  return t && t.trim() ? t.trim() : null;
}

export function deviceIdHeader(req: Request): string | null {
  const d = req.headers.get('x-device-id');
  return d && d.trim() ? d.trim() : null;
}
