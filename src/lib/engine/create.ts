import type { EngineCtx, GameState, Question } from '@/lib/types';
import { SLOT_COUNT } from '@/lib/types';
import { STARTER_QUESTIONS } from '@/lib/questions/starter';
import type { GameMode } from '@/lib/types';
import { BOT_NAMES, defaultSettings, HOUSE_MAX_PLAYERS, HOUSE_MIN_PLAYERS, HOUSE_NAME_MAX, JOIN_CODE_ALPHABET } from './defaults';
import { openLobby, publish } from './publish';
import { newHostPin } from './house';
import { randInt } from './rng';
import { autoFillSlots, effectiveTeamCount, ensureTeamCount, newPlayer, rebalance } from './setup';
import { addLog, clone, EngineError } from './util';

export function newJoinCode(ctx: EngineCtx): string {
  let code = '';
  for (let i = 0; i < 5; i++) code += JOIN_CODE_ALPHABET[randInt(ctx.rng, JOIN_CODE_ALPHABET.length)];
  return code;
}

export function createSession(input: { name: string; questions?: Question[]; mode?: GameMode }, ctx: EngineCtx): GameState {
  const mode: GameMode = input.mode === 'house' ? 'house' : 'teams';
  const name =
    mode === 'house'
      ? (input.name ?? '').trim().slice(0, HOUSE_NAME_MAX) || 'House party'
      : (input.name ?? '').trim().slice(0, 60) || 'Party';
  const s: GameState = {
    schemaVersion: 1,
    id: ctx.newId('s'),
    name,
    version: 1,
    rev: 1,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    joinCode: newJoinCode(ctx),
    screenToken: ctx.newToken(),
    isRehearsal: false,
    status: 'setup',
    settings: defaultSettings(mode),
    rulesTemplate: null,
    players: [],
    teams: [],
    questionPool: mode === 'house' ? [] : clone(input.questions ?? []),
    slots: Array.from({ length: SLOT_COUNT }, () => null),
    playQuestions: null,
    publish: null,
    publicTraitorCount: null,
    phase: null,
    lobbyOpenedAt: null,
    startedAt: null,
    q1OpenedAt: null,
    endedAt: null,
    answers: [],
    votes: [],
    finalDecisions: [],
    juryPicks: [],
    questionResults: [],
    tables: [],
    finalResults: null,
    joinRequests: [],
    screenLastSeenAt: null,
    undo: null,
    coachDismissed: [],
    log: [],
    logSeq: 0,
    botSeed: Math.floor(ctx.rng() * 2 ** 31),
    tiebreakQuestion: null,
    tiebreak: null,
    ...(mode === 'house' ? { houseSource: { kind: 'blind' as const, sealed: null }, hostPin: newHostPin(ctx.rng) } : {}),
  };
  ensureTeamCount(s, effectiveTeamCount(s), ctx);
  addLog(s, ctx.now, 'create', ctx.actor, { name, mode });
  return s;
}

/** House rehearsal: 5-8 bots (default 7), the first is the host, demo questions, lobby open. */
export function createHouseRehearsal(input: { players?: number }, ctx: EngineCtx): GameState {
  const n = input?.players ?? 7;
  if (!Number.isInteger(n) || n < HOUSE_MIN_PLAYERS || n > HOUSE_MAX_PLAYERS) {
    throw new EngineError('validation', `A house rehearsal needs ${HOUSE_MIN_PLAYERS} to ${HOUSE_MAX_PLAYERS} players`);
  }
  const s = createSession({ name: 'Rehearsal (house party)', mode: 'house' }, ctx);
  s.isRehearsal = true;
  s.houseSource = { kind: 'demo', sealed: null };
  s.players = BOT_NAMES.slice(0, n).map((name, i) => {
    const p = newPlayer(ctx.newId('p'), name, s.teams[0].id);
    p.isBot = true;
    p.autoPlay = true;
    p.joinedAt = ctx.now;
    p.token = ctx.newToken();
    if (i === 0) p.isHost = true;
    return p;
  });
  openLobby(s, ctx);
  return s;
}

/** Rehearsal with bots from a given question pool (used by createRehearsal and tests). */
export function buildRehearsal(input: { players?: number }, questions: Question[], ctx: EngineCtx): GameState {
  const n = input.players ?? 8;
  if (!Number.isInteger(n) || n < 8 || n > 24) throw new EngineError('validation', 'A rehearsal needs 8 to 24 players');
  const s = createSession({ name: 'Rehearsal', questions }, ctx);
  s.isRehearsal = true;
  s.players = BOT_NAMES.slice(0, n).map((name) => {
    const p = newPlayer(ctx.newId('p'), name, '');
    p.isBot = true;
    p.autoPlay = true;
    p.joinedAt = ctx.now;
    return p;
  });
  ensureTeamCount(s, effectiveTeamCount(s), ctx);
  rebalance(s, ctx);
  autoFillSlots(s, ctx);
  publish(s, ctx);
  openLobby(s, ctx);
  return s;
}

export function createRehearsal(input: { players?: number }, ctx: EngineCtx): GameState {
  return buildRehearsal(input ?? {}, STARTER_QUESTIONS, ctx);
}

/** Copy of a session's setup (roster, teams, questions, settings, rules) as a fresh setup session. */
export function duplicateSession(src: GameState, input: { name?: string }, ctx: EngineCtx): GameState {
  const house = src.settings.mode === 'house';
  const s = createSession({ name: input?.name?.trim() || `${src.name} (copy)`, questions: house ? [] : src.questionPool, mode: src.settings.mode }, ctx);
  s.settings = clone(src.settings);
  if (house) {
    // A house copy keeps its settings and source choice (never the drawn questions or the host).
    const src0 = src.houseSource;
    s.houseSource = src0?.kind === 'sealed' ? clone(src0) : { kind: 'blind', sealed: null };
    if (src0?.kind === 'sealed') {
      s.questionPool = clone(src.questionPool);
      s.slots = src.slots.slice();
    }
    s.players = src.players
      .filter((p) => p.status !== 'removed' && !p.addedLate && !p.isBot)
      .map((p) => {
        const q = newPlayer(ctx.newId('p'), p.name, s.teams[0].id);
        q.token = ctx.newToken();
        return q;
      });
    addLog(s, ctx.now, 'duplicate', ctx.actor, { from: src.id });
    return s;
  }
  s.rulesTemplate = src.rulesTemplate ? clone(src.rulesTemplate) : null;
  s.slots = src.slots.slice();
  s.tiebreakQuestion = src.tiebreakQuestion ? clone(src.tiebreakQuestion) : null;
  const teamMap = new Map<string, string>();
  s.teams = src.teams.map((t) => {
    const id = ctx.newId('t');
    teamMap.set(t.id, id);
    return { id, name: t.name, colour: t.colour, startingSize: null, pot: { num: 0, den: 1 } };
  });
  if (s.teams.length === 0) ensureTeamCount(s, effectiveTeamCount(s), ctx);
  s.players = src.players
    .filter((p) => p.status !== 'removed' && !p.addedLate)
    .map((p) => newPlayer(ctx.newId('p'), p.name, teamMap.get(p.teamId) ?? s.teams[0].id));
  s.isRehearsal = false;
  addLog(s, ctx.now, 'duplicate', ctx.actor, { from: src.id });
  return s;
}

