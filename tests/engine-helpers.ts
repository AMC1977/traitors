import type { EngineCtx, GameState, HostAction, Ms, OptionIndex, Phase, PlayerAction, Question } from '@/lib/types';
import { applyHostAction, applyPlayerAction, createSession, tick } from '@/lib/engine';
import { enterPhase } from '@/lib/engine/phases';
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

/** Drives a human (non-bot) game with host `next` and player actions at ctx.now. */
export class Game {
  s: GameState;
  ctx: ReturnType<typeof makeCtx>;
  /**
   * Every round table banishes somebody, so tests about later parts of the game that need all the
   * players alive go straight past them: next() jumps from a table's card to the step after it.
   */
  skipTables = false;
  constructor(s: GameState, ctx: ReturnType<typeof makeCtx>) {
    this.s = s;
    this.ctx = ctx;
  }
  static start(n = 8, seed = 1): Game {
    const ctx = makeCtx(seed);
    return new Game(startedGame(n, ctx), ctx);
  }
  get phase(): Phase {
    return this.s.phase!.phase;
  }
  pid(name: string): string {
    const p = this.s.players.find((x) => x.name === name);
    if (!p) throw new Error(`no player ${name}`);
    return p.id;
  }
  name(id: string): string {
    return this.s.players.find((x) => x.id === id)!.name;
  }
  team(i: number): string[] {
    const t = this.s.teams[i];
    return this.s.players.filter((p) => p.teamId === t.id && p.status === 'active').map((p) => p.name);
  }
  wait(ms: number): void {
    this.ctx.setNow(this.ctx.now + ms);
    this.s = tick(this.s, this.ctx.now);
  }
  host(action: HostAction): GameState {
    this.s = host(this.s, action, this.ctx);
    return this.s;
  }
  next(): void {
    this.ctx.setNow(this.ctx.now + 1);
    this.host({ type: 'next' });
    const nu = this.s.phase?.nextUp;
    if (!this.skipTables || nu?.kind !== 'table') return;
    const s = structuredClone(this.s);
    s.tables = s.tables.filter((r) => r.table !== nu.table);
    const round = nu.table === 1 ? 2 : 3;
    enterPhase(s, nu.table < 3 ? { phase: 'NEXT_UP', nextUp: { kind: 'round', round } } : { phase: 'NEXT_UP', nextUp: { kind: 'finale' } }, this.ctx.now, 'host', null);
    this.s = s;
  }
  /** Press next until pred holds. */
  until(pred: (g: Game) => boolean, limit = 300): void {
    for (let i = 0; i < limit && !pred(this); i++) this.next();
    if (!pred(this)) throw new Error(`until: not reached, at ${this.phase}`);
  }
  toPhase(phase: Phase, q?: number): void {
    this.until((g) => g.phase === phase && (q === undefined || g.s.phase!.questionIndex === q));
  }
  act(name: string, action: PlayerAction): GameState {
    this.s = play(this.s, this.pid(name), action, this.ctx);
    return this.s;
  }
  tryAct(name: string, action: PlayerAction) {
    return applyPlayerAction(this.s, this.pid(name), null, action, this.ctx);
  }
  correct(i: number): OptionIndex {
    return this.s.playQuestions![i].correctIndex;
  }
  wrong(i: number): OptionIndex {
    return ((this.correct(i) + 1) % 4) as OptionIndex;
  }
  answer(name: string, right: boolean): void {
    const i = this.s.phase!.questionIndex!;
    this.act(name, { type: 'answer', questionIndex: i, option: right ? this.correct(i) : this.wrong(i) });
  }
  vote(name: string, target: string): void {
    const ph = this.s.phase!;
    const revote = ph.phase === 'TABLE_REVOTE' || (ph.phase === 'VOTE_GRACE' && ph.voteStage === 'revote');
    this.act(name, {
      type: 'vote',
      table: ph.table!,
      stage: revote ? 'revote' : 'main',
      target: this.pid(target),
    });
  }
  /** The whole team votes for target; target votes for somebody else. */
  banish(i: number, target: string): void {
    const team = this.team(i);
    for (const n of team) this.vote(n, n === target ? team.find((x) => x !== target)! : target);
  }
  teamTable(t: number, i: number) {
    return this.s.tables.find((r) => r.table === t)!.teams.find((x) => x.teamId === this.s.teams[i].id)!;
  }
}
