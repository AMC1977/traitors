/**
 * Replay: a finished game's players in an entirely new game (SPEC "Replay").
 * New session, new roles, new questions; the old game keeps its results and only gains
 * the links that lead its phones, console and big screen to the new one.
 */
import type { EngineCtx, EngineResult, GameState, Ms, ReplayLink } from '@/lib/types';
import { SLOT_COUNT } from '@/lib/types';
import { STARTER_QUESTIONS } from '@/lib/questions/starter';
import { createSession } from './create';
import { openLobby, publish } from './publish';
import { autoFillSlots, effectiveTeamCount, ensureTeamCount, newPlayer, publishCheck, questionProblem, rebalance } from './setup';
import { addLog, bail, bump, clone, EngineError, isHouse, ok, fail } from './util';

export interface ReplayBuild {
  state: GameState;
  /** Old player id -> new player id. */
  playerMap: Record<string, string>;
}

/** Why a session cannot be replayed, or null. */
export function replayProblem(s: GameState): string | null {
  if (s.isRehearsal) return 'A rehearsal cannot be replayed. Start a new rehearsal instead.';
  if (s.status !== 'ended') return 'The game has to finish first.';
  return null;
}

/**
 * Builds the new game. Everyone still in the old one plays (banished players and late
 * arrivals included; removed players are not). Roles are never copied: a house party draws
 * them at START, a team party when it is published here (or at START with eyes down).
 * House: the lobby is open, same host and PIN, blind draw. Teams: published when the roster
 * allows it, otherwise left in setup for the games master.
 */
export function buildReplay(src: GameState, ctx: EngineCtx, o: { usage?: Record<string, Ms> } = {}): ReplayBuild {
  const problem = replayProblem(src);
  if (problem) bail('wrong_status', problem);
  const house = isHouse(src);
  const s = createSession({ name: src.name, mode: src.settings.mode, questions: house ? [] : freshPool(src) }, ctx);
  s.settings = clone(src.settings);
  s.rulesTemplate = src.rulesTemplate ? clone(src.rulesTemplate) : null;
  const playerMap: Record<string, string> = {};
  const teamMap = new Map<string, string>();
  if (!house) {
    s.teams = src.teams.map((t) => {
      const id = ctx.newId('t');
      teamMap.set(t.id, id);
      return { id, name: t.name, colour: t.colour, startingSize: null, pot: { num: 0, den: 1 } };
    });
  }
  s.players = src.players
    .filter((p) => p.status !== 'removed' && !p.isBot)
    .map((p) => {
      const q = newPlayer(ctx.newId('p'), p.name, house ? s.teams[0].id : teamMap.get(p.teamId) ?? s.teams[0].id);
      playerMap[p.id] = q.id;
      // Links are made now, so phones can follow even if a team party still needs publishing.
      q.token = ctx.newToken();
      if (house && p.isHost) q.isHost = true;
      return q;
    });
  addLog(s, ctx.now, 'replay', ctx.actor, { from: src.id });
  if (house) {
    // Everyone has seen a sealed set's answers by now, so a replay always draws from the bank.
    s.houseSource = { kind: 'blind', sealed: null };
    s.hostPin = src.hostPin ?? s.hostPin;
    openLobby(s, ctx);
    return { state: s, playerMap };
  }
  autoFillSlots(s, ctx, { usage: o.usage ?? {} });
  const sizes = () => s.teams.map((t) => s.players.filter((p) => p.teamId === t.id).length);
  if (!publishCheck(s).ok || Math.max(...sizes()) - Math.min(...sizes()) > 1) {
    // Late arrivals or leavers have upset the teams: deal them again.
    ensureTeamCount(s, effectiveTeamCount(s), ctx);
    rebalance(s, ctx);
  }
  if (publishCheck(s).ok) publish(s, ctx);
  return { state: s, playerMap };
}

/** The old game's own questions minus the 11 just played, topped up from the starter bank. */
function freshPool(src: GameState) {
  const played = new Set((src.playQuestions ?? []).map((q) => q.questionId));
  const playedText = new Set((src.playQuestions ?? []).map((q) => q.text.trim().toLowerCase()));
  const unplayed = (q: { id: string; text: string }) => !played.has(q.id) && !playedText.has(q.text.trim().toLowerCase());
  const pool = src.questionPool.filter(unplayed);
  if (pool.filter((q) => questionProblem(q) == null).length >= SLOT_COUNT) return pool;
  const have = new Set(pool.map((q) => q.id));
  return [...pool, ...STARTER_QUESTIONS.filter((q) => unplayed(q) && !have.has(q.id))];
}

/** The links the finished game keeps, from the new session as stored. */
export function replayLink(built: ReplayBuild, saved: GameState, at: Ms): ReplayLink {
  const tokens: Record<string, string> = {};
  for (const [oldId, newId] of Object.entries(built.playerMap)) {
    const t = saved.players.find((p) => p.id === newId)?.token;
    if (t) tokens[oldId] = t;
  }
  return { sessionId: saved.id, screenToken: saved.screenToken, tokens, at };
}

/** Records the new game on the finished one. */
export function markReplayed(state: GameState, link: ReplayLink, ctx: EngineCtx): EngineResult {
  try {
    const problem = replayProblem(state);
    if (problem) bail('wrong_status', problem);
    const s = clone(state);
    s.replay = clone(link);
    addLog(s, ctx.now, 'replayed', ctx.actor, { to: link.sessionId });
    bump(s, ctx.now);
    return ok(s);
  } catch (e) {
    if (e instanceof EngineError) return fail(e.code, e.message);
    throw e;
  }
}
