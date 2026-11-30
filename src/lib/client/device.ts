/** Device id and player token storage (TECH_SPEC 7.5). Browser only; every access is guarded. */

const DEVICE_KEY = 'traitors.deviceId';
const TOKEN_KEY = 'traitors.token';
const SEQ_KEY = 'traitors.seq';

let lastSeq = 0;

let memoryDeviceId: string | null = null;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // fall through (insecure context)
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stable per-browser device id, created once. */
export function getDeviceId(): string {
  const s = storage();
  try {
    const existing = s?.getItem(DEVICE_KEY);
    if (existing) return existing;
  } catch {
    // ignore
  }
  if (memoryDeviceId) return memoryDeviceId;
  const id = randomId();
  memoryDeviceId = id;
  try {
    s?.setItem(DEVICE_KEY, id);
  } catch {
    // private mode: keep in memory
  }
  return id;
}

export function getStoredToken(): string | null {
  try {
    return storage()?.getItem(TOKEN_KEY) ?? null;
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    storage()?.setItem(TOKEN_KEY, token);
  } catch {
    // ignore
  }
}

export function clearStoredToken(): void {
  try {
    storage()?.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

/** Headers for authenticated player requests. */
export function playerHeaders(token: string, deviceId: string): Record<string, string> {
  return { 'x-player-token': token, 'x-device-id': deviceId };
}

/**
 * Strictly increasing action sequence number for this device (persisted in
 * localStorage so it survives reloads; falls back to the clock when storage fails).
 */
export function nextActionSeq(): number {
  let next: number;
  try {
    const s = storage();
    if (!s) throw new Error('no storage');
    const stored = Number(s.getItem(SEQ_KEY) ?? '0');
    next = Math.max(Number.isFinite(stored) ? stored : 0, lastSeq) + 1;
    s.setItem(SEQ_KEY, String(next));
  } catch {
    next = Math.max(Date.now(), lastSeq + 1);
  }
  lastSeq = next;
  return next;
}
