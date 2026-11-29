import type { ApiError } from '@/lib/types';

/** ok, a server error body, or `network` (no response). */
export type PostResult<T> = { ok: true; data: T } | { ok: false; error: ApiError | null };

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
    if (data && typeof data === 'object' && typeof (data as ApiError).error === 'string') return { ok: false, error: data as ApiError };
    return { ok: false, error: { error: 'server_error', message: `HTTP ${res.status}` } };
  } catch {
    return { ok: false, error: null };
  }
}

export async function getJson<T>(url: string, headers?: Record<string, string>): Promise<PostResult<T>> {
  try {
    const res = await fetch(url, { headers, cache: 'no-store' });
    const data: unknown = await res.json().catch(() => null);
    if (res.ok && data) return { ok: true, data: data as T };
    if (data && typeof data === 'object' && typeof (data as ApiError).error === 'string') return { ok: false, error: data as ApiError };
    return { ok: false, error: { error: 'server_error', message: `HTTP ${res.status}` } };
  } catch {
    return { ok: false, error: null };
  }
}

/** Short player-facing message for a failed action. */
export function actionErrorMessage(error: ApiError | null): string {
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
