import { createHash, timingSafeEqual } from 'node:crypto';
import type { Store } from '@/lib/types';
import { ApiFailure } from './http';

/** Join codes are matched case-insensitively. */
export function normalizeJoinCode(code: string): string {
  return decodeURIComponent(code).trim().toUpperCase();
}

export async function sessionIdForJoinCode(store: Store, code: string): Promise<string> {
  const norm = normalizeJoinCode(code);
  if (!/^[A-Z]{5}$/.test(norm)) throw new ApiFailure('not_found', 'No game with that code.');
  const id = await store.findSessionIdByJoinCode(norm);
  if (!id) throw new ApiFailure('not_found', 'No game with that code.');
  return id;
}

export function secretsEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb);
}
