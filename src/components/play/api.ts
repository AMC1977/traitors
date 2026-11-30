import type { ApiError } from '@/lib/types';

/** ok, a server error body, or `network` (no response). */
export type PostResult<T> = { ok: true; data: T } | { ok: false; error: ApiError | null; status?: number };

export async function postJson<T>(url: string, body: unknown, headers?: Record<string, string>): Promise<PostResult<T>> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(headers ?? {}) },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    const data: unknown = await res.json().catch(() => null);
    if (res.ok && data) return { ok: true, data: data as T };
    if (data && typeof data === 'object' && typeof (data as ApiError).error === 'string') return { ok: false, error: data as ApiError, status: res.status };
    return { ok: false, error: { error: 'server_error', message: `HTTP ${res.status}` }, status: res.status };
  } catch {
    return { ok: false, error: null };
  }
}

export async function getJson<T>(url: string, headers?: Record<string, string>): Promise<PostResult<T>> {
  try {
    const res = await fetch(url, { headers, cache: 'no-store' });
    const data: unknown = await res.json().catch(() => null);
    if (res.ok && data) return { ok: true, data: data as T };
    if (data && typeof data === 'object' && typeof (data as ApiError).error === 'string') return { ok: false, error: data as ApiError, status: res.status };
    return { ok: false, error: { error: 'server_error', message: `HTTP ${res.status}` }, status: res.status };
  } catch {
    return { ok: false, error: null };
  }
}

/** Short player-facing message for a failed action. */
export function actionErrorMessage(error: ApiError | null, status?: number): string {
  if (status === 429) return 'Too many tries. Wait a minute.';
  if (!error) return 'Not sent. Check your signal and try again.';
  switch (error.error) {
    case 'too_late':
      return 'Too late. Time is up.';
    case 'wrong_phase':
      return 'That has closed. The game has moved on.';
    case 'not_allowed':
      return 'You cannot do that right now.';
    case 'moved':
      return 'This game is open on another device.';
    case 'unauthorized':
      return 'This link is not valid any more.';
    case 'conflict':
      return 'Busy. Try again.';
    default:
      return 'Something went wrong. Try again.';
  }
}

/** Claim retry delays: 0.5, 1, 2, 4 s, then every 5 s. */
export function claimRetryDelayMs(attempt: number): number {
  const steps = [500, 1000, 2000, 4000];
  return attempt < steps.length ? steps[attempt] : 5000;
}

/** Whether a failed claim is worth retrying (network, conflict, 5xx, 429). */
export function claimShouldRetry(error: ApiError | null, status?: number): boolean {
  if (!error) return true;
  if (error.error === 'conflict' || error.error === 'server_error' || error.error === 'config') return true;
  return status != null && (status >= 500 || status === 429);
}
