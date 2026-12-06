import type { EngineCtx, GameState, OptionIndex, PlayQuestion, Player, Rng } from '@/lib/types';
import { SLOT_ROUNDS } from '@/lib/types';
import { hash32, randInt, shuffle } from './rng';
import { bankQuestion, overlapsSession, pickBankQuestion } from './tiebreak';
import {
  capsHold,
  drawFeasible,
  effectiveTraitorCount,
  publishCheck,
  rosterPlayers,
  slottedQuestions,
  teamSize,
  teamTraitors,
  traitorCap,
} from './setup';
import { addLog, bail, isHouse, nonRemoved, playerById, rolesAtStart } from './util';

/**
 * Rejection sampling: choose k distinct roster players uniformly; accept if every
 * team stays within its cap. Returns the chosen ids, or null when no valid draw
 * was found in 10 000 attempts.
 */
export function drawTraitorIds(s: GameState, k: number, rng: Rng): string[] | null {
  const roster = rosterPlayers(s);
  if (!drawFeasible(s, k)) return null;
  const caps = new Map(s.teams.map((t) => [t.id, traitorCap(teamSize(s, t.id))] as const));
  for (let attempt = 0; attempt < 10_000; attempt++) {
    const chosen: Player[] = [];
    const pool = roster.slice();
    for (let i = 0; i < k; i++) {
      const j = randInt(rng, pool.length);
      chosen.push(pool[j]);
      pool.splice(j, 1);
    }
    const counts = new Map<string, number>();
    for (const p of chosen) counts.set(p.teamId, (counts.get(p.teamId) ?? 0) + 1);
    if ([...counts].every(([tid, n]) => n <= (caps.get(tid) ?? 0))) return chosen.map((p) => p.id);
  }
  return null;
}

export function applyDraw(s: GameState, ctx: EngineCtx): void {
  const k = effectiveTraitorCount(s);
  const ids = drawTraitorIds(s, k, ctx.rng);
  if (!ids) bail('validation', `${k} traitors cannot be drawn within the limits for these teams`);
  const set = new Set(ids);
  for (const p of s.players) {
    p.role = set.has(p.id) ? 'traitor' : 'faithful';
    p.roleConfirmedAt = null;
    p.replacementTraitor = false;
  }
}

export function contentHash(text: string, options: readonly string[], correctText: string): string {
  const key = [text.trim(), ...options.map((o) => o.trim()).sort(), '=' + correctText.trim()].join('\u0001');
  return hash32(key).toString(16).padStart(8, '0') + hash32('x' + key).toString(16).padStart(8, '0');
}

export function buildPlayQuestions(s: GameState, rng: Rng): PlayQuestion[] {
  const qs = slottedQuestions(s);
  const prev = new Map((s.playQuestions ?? []).map((pq) => [pq.contentHash, pq] as const));
  return qs.map((q, index) => {
    if (!q) bail('validation', `Slot ${index + 1} is empty`);
    const round = SLOT_ROUNDS[index];
    const value = round === 3 ? s.settings.baseQuestionValue * s.settings.round3Multiplier : s.settings.baseQuestionValue;
    const correctText = q.options[q.correctIndex];
    const hash = contentHash(q.text, q.options, correctText);
    const old = prev.get(hash);
    let options: [string, string, string, string];
    let correctIndex: OptionIndex;
    if (old) {
      options = [...old.options] as [string, string, string, string];
      correctIndex = old.correctIndex;
    } else {
      const order = shuffle([0, 1, 2, 3], rng);
      options = order.map((i) => q.options[i]) as [string, string, string, string];
      correctIndex = order.indexOf(q.correctIndex) as OptionIndex;
    }
    return {
      index,
      round,
      questionId: q.id,
      text: q.text,
      options,
      correctIndex,
      tag: q.tag,
      funFact: q.funFact,
      value,
      contentHash: hash,
    };
  });
}

function playKey(pqs: PlayQuestion[] | null): string {
  return JSON.stringify((pqs ?? []).map((q) => [q.index, q.text, q.options, q.correctIndex, q.value, q.funFact]));
}

export function publish(s: GameState, ctx: EngineCtx): void {
  if (s.status !== 'setup') bail('wrong_status', 'Publish is only possible during setup');
  const check = publishCheck(s);
  if (!check.ok) bail('validation', check.problems.join(' '));
  const first = s.publish == null;
  const rolesExist = s.players.some((p) => p.role != null);
  if (rolesAtStart(s)) {
    // Eyes down (MODIFICATIONS 4): roles are drawn on the night, at START.
    for (const p of s.players) p.role = null;
  } else if (!rolesExist) {
    applyDraw(s, ctx);
  } else {
    for (const p of s.players) if (p.role == null) p.role = 'faithful';
    if (!capsHold(s)) bail('validation', 'The traitor limits no longer hold for these teams: redraw needed');
  }
  const before = playKey(s.playQuestions);
  const pqs = buildPlayQuestions(s, ctx.rng);
  const changed = first || playKey(pqs) !== before;
  s.playQuestions = pqs;
  for (const p of s.players) if (p.token == null && p.status !== 'removed') p.token = ctx.newToken();
  if (first) {
    s.publish = { firstPublishedAt: ctx.now, lastPublishedAt: ctx.now, revision: 1, rolesDrawnAt: ctx.now, questionsChanged: false };
  } else {
    const prev = s.publish!;
    const revision = prev.revision + (changed ? 1 : 0);
    s.publish = {
      firstPublishedAt: prev.firstPublishedAt,
      lastPublishedAt: ctx.now,
      revision,
      rolesDrawnAt: rolesExist ? prev.rolesDrawnAt : ctx.now,
      questionsChanged: revision > 1,
    };
  }
  if (s.tiebreakQuestion == null) {
    s.tiebreakQuestion = pickBankQuestion(ctx.rng, s);
  } else if (overlapsSession(s, s.tiebreakQuestion) && bankQuestion(s.tiebreakQuestion.id)) {
    // A bank question whose answer now appears in one of the 11: choose another automatically.
    const old = s.tiebreakQuestion.id;
    s.tiebreakQuestion = pickBankQuestion(ctx.rng, s);
    addLog(s, ctx.now, 'tiebreak_repicked', ctx.actor, { from: old, to: s.tiebreakQuestion.id });
  }
  s.status = 'published';
  addLog(s, ctx.now, 'publish', ctx.actor, { revision: s.publish.revision, drew: !rolesExist });
}

export function unpublish(s: GameState, ctx: EngineCtx): void {
  if (s.status !== 'published') bail('wrong_status', 'Only published briefings can be withdrawn');
  s.status = 'setup';
  if (s.publish) s.publish.questionsChanged = false;
  addLog(s, ctx.now, 'unpublish', ctx.actor, {});
}

export function redrawRoles(s: GameState, ctx: EngineCtx): void {
  const rolesExist = s.players.some((p) => p.role != null);
  if (rolesAtStart(s)) bail('not_allowed', 'With eyes down, roles are drawn when the game starts');
  if (!(s.status === 'published' || (s.status === 'setup' && rolesExist))) {
    bail('wrong_status', 'Roles can be redrawn only after a first publish and before the lobby opens');
  }
  applyDraw(s, ctx);
  if (s.publish) s.publish.rolesDrawnAt = ctx.now;
  addLog(s, ctx.now, 'redraw_roles', ctx.actor, {});
}

export function appointReplacement(s: GameState, playerId: string | undefined, ctx: EngineCtx): Player {
  const inGameOk = s.status === 'in_game' && (s.phase?.phase === 'BRIEFING' || s.phase?.phase === 'ROLES');
  if (!(s.status === 'published' || s.status === 'lobby' || inGameOk)) {
    bail('wrong_status', 'A replacement traitor can be appointed only before round 1');
  }
  const current = nonRemoved(s).filter((p) => p.role === 'traitor').length;
  if (current >= effectiveTraitorCount(s) || current >= 4) bail('validation', 'There are already enough traitors');
  const eligible = (p: Player) =>
    p.status === 'active' && p.role === 'faithful' && teamTraitors(s, p.teamId) < traitorCap(teamSize(s, p.teamId));
  let chosen: Player | undefined;
  if (playerId != null) {
    chosen = playerById(s, playerId);
    if (!chosen) bail('not_found', 'No such player');
    if (!eligible(chosen)) bail('validation', `${chosen.name} cannot become a traitor within the limits`);
  } else {
    const pool = s.players.filter(eligible);
    if (pool.length === 0) bail('validation', 'Nobody can become a traitor within the limits');
    chosen = pool[randInt(ctx.rng, pool.length)];
  }
  chosen.role = 'traitor';
  chosen.replacementTraitor = true;
  chosen.roleConfirmedAt = null;
  if (s.status === 'in_game' && s.publicTraitorCount != null) {
    // The public count never exceeds the traitors actually in play (a replacement for a leaver keeps it).
    const inPlay = nonRemoved(s).filter((p) => p.role === 'traitor').length;
    s.publicTraitorCount = Math.max(s.publicTraitorCount, inPlay);
  }
  addLog(s, ctx.now, 'appoint_replacement_traitor', ctx.actor, { playerId: chosen.id });
  return chosen;
}

export function openLobby(s: GameState, ctx: EngineCtx): void {
  if (isHouse(s)) {
    // No briefings in a house party: the lobby opens straight from setup.
    if (s.status !== 'setup') bail('wrong_status', 'The lobby is already open');
    if (s.teams.length === 0) bail('validation', 'The session has no table');
  } else if (s.status !== 'published') bail('wrong_status', 'Publish the briefings before opening the lobby');
  s.status = 'lobby';
  s.lobbyOpenedAt = ctx.now;
  s.phase = {
    phase: 'LOBBY',
    seq: (s.phase?.seq ?? 0) + 1,
    enteredAt: ctx.now,
    startedAt: ctx.now,
    durationMs: null,
    endsAt: null,
    pausedAt: null,
    waitingForHost: false,
    questionIndex: null,
    table: null,
    nextUp: null,
    tableBeats: null,
    finaleBeats: null,
    beatIndex: null,
  };
  addLog(s, ctx.now, 'open_lobby', ctx.actor, {});
}
