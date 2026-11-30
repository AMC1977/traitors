'use client';

import type { ApiError, ErrorCode, HostAction, HostActionResponse, HostView } from '@/lib/types';

export class HostApiError extends Error {
  code: ErrorCode;
  status: number;
  constructor(code: ErrorCode, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function isApiError(x: unknown): x is ApiError {
  return typeof x === 'object' && x !== null && 'error' in x && 'message' in x;
}

/** JSON fetch against our own API. Throws HostApiError on any failure. */
export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init?.method ?? 'GET',
      headers: init?.body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    throw new HostApiError('server_error', 'Could not reach the server. Check the connection.', 0);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    if (isApiError(body)) throw new HostApiError(body.error, body.message, res.status);
    throw new HostApiError('server_error', `Request failed (${res.status}).`, res.status);
  }
  return body as T;
}

/** Step actions carry the phase seq/beat the console was showing, so a double press is harmless. */
export interface StepGuard {
  expectSeq?: number;
  expectBeat?: number;
}

export async function postHostAction(
  sessionId: string,
  action: HostAction,
  guard?: StepGuard,
): Promise<{ view: HostView; stale: boolean }> {
  const res = await api<HostActionResponse & { stale?: boolean }>(`/api/host/sessions/${encodeURIComponent(sessionId)}/action`, {
    method: 'POST',
    body: { action, ...(guard ?? {}) },
  });
  return { view: res.view, stale: !!res.stale };
}

export function errorText(e: unknown): string {
  if (e instanceof HostApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong.';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function fmtSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function fmtTime(ms: number | null): string {
  if (ms == null) return '';
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function fmtDateTime(ms: number | null): string {
  if (ms == null) return '';
  return new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const STATUS_LABEL: Record<string, string> = {
  setup: 'Setting up',
  published: 'Briefings published',
  lobby: 'Lobby open',
  in_game: 'In play',
  ended: 'Ended',
};
