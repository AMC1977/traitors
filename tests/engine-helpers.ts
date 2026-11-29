import type { EngineCtx, GameState, HostAction, Ms, OptionIndex, Phase, PlayerAction, Question } from '@/lib/types';
import { applyHostAction, applyPlayerAction, createSession, tick } from '@/lib/engine';
import { buildRehearsal } from '@/lib/engine/create';
import { mulberry32 } from '@/lib/engine/rng';

export const T0 = 1_700_000_000_000;

export function makeCtx(seed = 1, now: Ms = T0): EngineCtx & { setNow: (n: Ms) => void } {
  let id = 0;
  let tok = 0;
  const rng = mulberry32(seed);
  const ctx = {
    now,
    rng,
    actor: 'host' as const,
    newId: (p: string) => `${p}_${(++id).toString(36).padStart(10, '0')}`,
    newToken: () => `tok${(++tok).toString().padStart(21, '0')}`,
    setNow(n: Ms) {
      ctx.now = n;
    },
  };
  return ctx;
}

export function fixtureQuestions(n = 14): Question[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `q_fix_${i}`,
    text: `Fixture question ${i + 1}?`,
    options: [`Alpha ${i}`, `Bravo ${i}`, `Charlie ${i}`, `Delta ${i}`],
    correctIndex: (i % 4) as OptionIndex,
    tag: i % 3 === 0 ? 'knowable' : 'unknowable',
    themes: [],
    funFact: `Fact ${i + 1}.`,
  }));
}

export const NAMES = [
  'Ann', 'Ben', 'Cat', 'Dan', 'Eli', 'Fay', 'Gus', 'Hal', 'Ida', 'Jo', 'Kit', 'Lou',
  'Max', 'Ned', 'Oli', 'Pam', 'Quin', 'Ray', 'Sue', 'Tom', 'Uma', 'Vic', 'Wes', 'Zoe',
];

export function host(state: GameState, action: HostAction, ctx: EngineCtx): GameState {
  const r = applyHostAction(state, action, ctx);
  if (!r.ok) throw new Error(`${action.type}: ${r.error} ${r.message}`);
  return r.state;
}

export function play(state: GameState, playerId: string, action: PlayerAction, ctx: EngineCtx): GameState {
  const r = applyPlayerAction(state, playerId, null, action, ctx);
  if (!r.ok) throw new Error(`${action.type}: ${r.error} ${r.message}`);
  return r.state;
}

/** A published session with n human players (no bots), lobby not opened. */
export function publishedSession(n: number, ctx: EngineCtx): GameState {
  let s = createSession({ name: 'Test party', questions: fixtureQuestions() }, ctx);
  s = host(s, { type: 'set_roster', names: NAMES.slice(0, n) }, ctx);
  s = host(s, { type: 'auto_fill_slots' }, ctx);
  s = host(s, { type: 'publish' }, ctx);
  return s;
}

/** Lobby open, every player joined, started (BRIEFING). Human players; drive with host/play + tick. */
export function startedGame(n: number, ctx: EngineCtx): GameState {
  let s = publishedSession(n, ctx);
  s = host(s, { type: 'open_lobby' }, ctx);
  s = { ...s, players: s.players.map((p) => ({ ...p, joinedAt: ctx.now })) };
  s = host(s, { type: 'start' }, ctx);
  return s;
}

export function rehearsal(seed: number, players = 8): { state: GameState; ctx: ReturnType<typeof makeCtx> } {
  const ctx = makeCtx(seed);
  const state = buildRehearsal({ players }, fixtureQuestions(), ctx);
  return { state, ctx };
}

export function phaseOf(s: GameState): Phase | null {
  return s.phase ? s.phase.phase : null;
}

/** Tick second by second until pred holds (or limit). Returns state and time. */
export function tickUntil(
  state: GameState,
  now: Ms,
  pred: (s: GameState) => boolean,
  seed = 7,
  limitSeconds = 4000,
): { state: GameState; now: Ms } {
  const rng = mulberry32(seed);
  let s = state;
  for (let i = 0; i < limitSeconds && !pred(s); i++) {
    now += 1000;
    s = tick(s, now, rng);
  }
  if (!pred(s)) throw new Error(`tickUntil: condition not met by ${phaseOf(s)}`);
  return { state: s, now };
}

/** Jump straight to the end of the current timed step (without bots acting, for human games). */
export function expire(state: GameState): { state: GameState; now: Ms } {
  const end = state.phase!.endsAt!;
  return { state: tick(state, end), now: end };
}
