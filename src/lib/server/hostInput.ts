import type { HostAction } from '@/lib/types';
import { ApiFailure } from './http';

/** Longest string accepted anywhere in a host action, unless listed below. */
const DEFAULT_MAX = 200;
/** Per-field limits (by key) the engine does not already enforce. */
const MAX_BY_KEY: Record<string, number> = {
  items: 1000, // rules template items (array of strings)
  title: 100, // rules section titles
  text: 60_000, // import_questions paste text / question text (engine checks question text)
  funFact: 300,
  name: 60,
  names: 60,
  colour: 32,
};

function walk(value: unknown, key: string, depth: number): void {
  if (depth > 8) throw new ApiFailure('bad_request', 'The action is nested too deeply.');
  if (typeof value === 'string') {
    const max = MAX_BY_KEY[key] ?? DEFAULT_MAX;
    if (value.length > max) throw new ApiFailure('validation', `"${key}" is too long (max ${max} characters).`);
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 600) throw new ApiFailure('validation', `"${key}" has too many entries.`);
    for (const v of value) walk(v, key, depth + 1);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) walk(v, k, depth + 1);
  }
}

/** Rejects oversized strings and absurd shapes in a host action before it reaches the engine. */
export function checkHostActionSizes(action: HostAction): void {
  walk(action, 'action', 0);
}

/** Actions that act on "the current step": guarded by `expectSeq`/`expectBeat`. */
export const STEP_ACTIONS = new Set(['start', 'next', 'end_now', 'close_answers', 'pause', 'resume', 'add_time', 'undo']);
