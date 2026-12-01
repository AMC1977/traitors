import { ERROR_HTTP_STATUS, type ApiError, type ErrorCode } from '@/lib/types';
import { isConfigError } from '@/lib/store/errors';

/** An error to be returned as an ApiError response. */
export class ApiFailure extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    /** Overrides ERROR_HTTP_STATUS[code] (e.g. 413, 429). */
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiFailure';
  }
}

/** Largest JSON body accepted by any route. */
export const MAX_BODY_BYTES = 64 * 1024;

const NO_STORE = 'no-store, max-age=0';

export function json<T>(data: T, status = 200, headers?: HeadersInit): Response {
  const h = new Headers(headers);
  h.set('Content-Type', 'application/json; charset=utf-8');
  h.set('Cache-Control', NO_STORE);
  return new Response(JSON.stringify(data), { status, headers: h });
}

export function text(body: string, contentType: string, headers?: HeadersInit, status = 200): Response {
  const h = new Headers(headers);
  h.set('Content-Type', contentType);
  h.set('Cache-Control', NO_STORE);
  return new Response(body, { status, headers: h });
}

export function apiError(code: ErrorCode, message: string, headers?: HeadersInit, status?: number): Response {
  const body: ApiError = { error: code, message };
  return json(body, status ?? ERROR_HTTP_STATUS[code] ?? 500, headers);
}

function tooLarge(): ApiFailure {
  return new ApiFailure('bad_request', `The request is too large (max ${MAX_BODY_BYTES / 1024} KB).`, 413);
}

/** Parses a JSON object body or throws `bad_request`. */
export async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw tooLarge();
  let raw: string;
  try {
    raw = await readLimited(req);
  } catch (e) {
    if (e instanceof ApiFailure) throw e;
    throw new ApiFailure('bad_request', 'Could not read the request body.');
  }
  if (!raw.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiFailure('bad_request', 'The request body is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ApiFailure('bad_request', 'The request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

/** Reads the body as text, stopping as soon as it passes MAX_BODY_BYTES. */
async function readLimited(req: Request): Promise<string> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function requireString(body: Record<string, unknown>, key: string, opts?: { max?: number; allowEmpty?: boolean }): string {
  const v = body[key];
  if (typeof v !== 'string') throw new ApiFailure('bad_request', `"${key}" must be a string.`);
  const trimmed = v.trim();
  if (!opts?.allowEmpty && !trimmed) throw new ApiFailure('validation', `"${key}" must not be empty.`);
  if (opts?.max && trimmed.length > opts.max) throw new ApiFailure('validation', `"${key}" is too long (max ${opts.max}).`);
  return trimmed;
}

/** Parses `?since=` as a non-negative integer, else null. */
export function parseSince(req: Request): number | null {
  const s = new URL(req.url).searchParams.get('since');
  if (s === null || s === '') return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** Wraps a route handler: maps thrown errors to ApiError responses. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiFailure) return apiError(e.code, e.message, undefined, e.status);
    if (isConfigError(e)) return apiError('config', (e as Error).message);
    console.error('[api] unexpected error', e instanceof Error ? e.message : e);
    return apiError('server_error', 'Something went wrong on the server. Try again.');
  }
}
