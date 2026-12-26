import type {
  CheckResult,
  EngineCtx,
  GameState,
  Ms,
  OptionIndex,
  Player,
  Question,
  QuestionInput,
  QuestionSet,
  RulesTemplate,
  Settings,
  Team,
} from '@/lib/types';
import { dropFromVotes } from './votes';
import { CHRISTMAS, SLOT_COUNT, SLOT_ROUNDS } from '@/lib/types';
import { DEFAULT_SETTINGS, HOUSE_MAX_PLAYERS, HOUSE_TEAM, houseTraitorCount, TEAM_DEFAULTS } from './defaults';
import { ZERO } from './fraction';
import { parseQuestionRows } from './questionsParse';
import { isBeatStep, restartStepTimer } from './phases';
import { recomputeAfterLeaver } from './splitsteal';
import { bankQuestion, overlapsSession } from './tiebreak';
import { shuffle } from './rng';
import { MAX_YEAR_QUESTIONS, questionKind } from './questionKinds';
import type { QuestionKind } from './questionKinds';
import { addLog, bail, isHouse, nonRemoved, normName, playerById, teamById, validName } from './util';

// ---------------------------------------------------------------------------
// Counts
// ---------------------------------------------------------------------------

export function defaultTeamCount(players: number): 2 | 3 {
  return players >= 12 ? 3 : 2;
}

export function defaultTraitorCount(players: number): 2 | 3 | 4 {
  if (players >= 16) return 4;
  if (players >= 12) return 3;
  return 2;
}

/** Players that count for setup sizes: non-removed and not watchers. */
export function rosterPlayers(s: GameState): Player[] {
  return s.players.filter((p) => p.status !== 'removed' && p.status !== 'watcher');
}

export function effectiveTeamCount(s: GameState): number {
  if (isHouse(s)) return 1;
  return s.settings.teamCount ?? defaultTeamCount(rosterPlayers(s).length);
}

export function effectiveTraitorCount(s: GameState): number {
  if (isHouse(s)) return houseTraitorCount(s.players.filter((p) => p.status === 'active').length);
  return s.settings.traitorCount ?? defaultTraitorCount(rosterPlayers(s).length);
}

function notInHouse(s: GameState, what: string): void {
  if (isHouse(s)) bail('not_allowed', `${what} is not part of a house party`);
}

/** Per-team traitor cap: min(2, ceil(size/2) - 1). */
export function traitorCap(size: number): number {
  return Math.max(0, Math.min(2, Math.ceil(size / 2) - 1));
}

export function teamSize(s: GameState, teamId: string): number {
  return rosterPlayers(s).filter((p) => p.teamId === teamId).length;
}

export function teamTraitors(s: GameState, teamId: string): number {
  return rosterPlayers(s).filter((p) => p.teamId === teamId && p.role === 'traitor').length;
}

/** True when every team's (non-removed) traitors are within the cap. */
export function capsHold(s: GameState): boolean {
  return s.teams.every((t) => teamTraitors(s, t.id) <= traitorCap(teamSize(s, t.id)));
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export function makeTeam(index: number, ctx: EngineCtx, house = false): Team {
  const d = house ? HOUSE_TEAM : TEAM_DEFAULTS[index] ?? { name: `Team ${index + 1}`, colour: '#888888' };
  return { id: ctx.newId('t'), name: d.name, colour: d.colour, startingSize: null, pot: { ...ZERO } };
}

/** Keep the first `count` teams (creating defaults as needed). */
export function ensureTeamCount(s: GameState, count: number, ctx: EngineCtx): void {
  const teams = s.teams.slice(0, count);
  while (teams.length < count) teams.push(makeTeam(teams.length, ctx, isHouse(s)));
  s.teams = teams;
}

/** Shuffle roster players with rng and deal them round-robin into the teams. */
export function rebalance(s: GameState, ctx: EngineCtx): void {
  const order = shuffle(rosterPlayers(s), ctx.rng);
  order.forEach((p, i) => {
    p.teamId = s.teams[i % s.teams.length].id;
  });
}

function smallestTeamId(s: GameState): string {
  let best = s.teams[0];
  let bestSize = Infinity;
  for (const t of s.teams) {
    const size = teamSize(s, t.id);
    if (size < bestSize) {
      best = t;
      bestSize = size;
    }
  }
  return best.id;
}

// ---------------------------------------------------------------------------
// Roster actions
// ---------------------------------------------------------------------------

function requireStatus(s: GameState, allowed: GameState['status'][], what: string): void {
  if (!allowed.includes(s.status)) bail('wrong_status', `${what} is not allowed now`);
}

function checkUniqueName(s: GameState, name: string, exceptId: string | null): void {
  if (!validName(name)) bail('validation', 'Names must be 1 to 24 characters');
  const n = normName(name);
  if (s.players.some((p) => p.id !== exceptId && p.status !== 'removed' && normName(p.name) === n)) {
    bail('validation', `There is already a player called ${name.trim()}`);
  }
}

export function newPlayer(id: string, name: string, teamId: string): Player {
  return {
    id,
    name: name.trim(),
    teamId,
    role: null,
    status: 'active',
    token: null,
    briefingOpenedAt: null,
    joinedAt: null,
    lastSeenAt: null,
    activeDeviceId: null,
    roleConfirmedAt: null,
    roleRevealedAt: null,
    banishedAtTable: null,
    banishedAt: null,
    removedAt: null,
    addedLate: false,
    replacementTraitor: false,
    isBot: false,
  };
}

export function setRoster(s: GameState, names: string[], ctx: EngineCtx): void {
  requireStatus(s, ['setup'], 'Replacing the roster');
  if (!Array.isArray(names)) bail('bad_request', 'names must be a list');
  const clean = names.map((n) => String(n).trim()).filter((n) => n.length > 0);
  const max = isHouse(s) ? HOUSE_MAX_PLAYERS : 24;
  if (clean.length > max) bail('validation', `At most ${max} players`);
  const seen = new Set<string>();
  for (const n of clean) {
    if (!validName(n)) bail('validation', `"${n}" is too long (24 characters at most)`);
    const k = normName(n);
    if (seen.has(k)) bail('validation', `${n} appears twice`);
    seen.add(k);
  }
  // Keep ids for names that already exist (case-insensitive).
  const existing = new Map(s.players.map((p) => [normName(p.name), p] as const));
  s.players = clean.map((n) => {
    const old = existing.get(normName(n));
    if (old) {
      old.name = n;
      return old;
    }
    return newPlayer(ctx.newId('p'), n, '');
  });
  ensureTeamCount(s, effectiveTeamCount(s), ctx);
  rebalance(s, ctx);
  // House players claim their name from the QR join, so each needs a token from the start.
  if (isHouse(s)) for (const p of s.players) p.token = p.token ?? ctx.newToken();
  addLog(s, ctx.now, 'set_roster', ctx.actor, { count: clean.length });
}

export function addPlayer(s: GameState, name: string, teamId: string | undefined, ctx: EngineCtx): Player {
  requireStatus(s, ['setup', 'published', 'lobby', 'in_game'], 'Adding a player');
  checkUniqueName(s, name, null);
  if (isHouse(s)) {
    if (s.status === 'ended') bail('wrong_status', 'The game is over');
    if (rosterPlayers(s).length >= HOUSE_MAX_PLAYERS) bail('validation', `The table is full (${HOUSE_MAX_PLAYERS} players at most)`);
    if (s.teams.length === 0) ensureTeamCount(s, 1, ctx);
    const p = newPlayer(ctx.newId('p'), name, s.teams[0].id);
    p.token = ctx.newToken();
    if (s.status === 'in_game') {
      // Late arrival: faithful until the first eyes down opens, then a watcher (SPEC 9).
      p.role = 'faithful';
      p.addedLate = true;
      if (s.phase?.phase !== 'ROLES') p.status = 'watcher';
    }
    s.players.push(p);
    addLog(s, ctx.now, 'add_player', ctx.actor, { playerId: p.id, name: p.name, late: p.addedLate, status: p.status });
    return p;
  }
  if (rosterPlayers(s).length >= 24) bail('validation', 'At most 24 players');
  if (s.teams.length === 0) ensureTeamCount(s, effectiveTeamCount(s), ctx);
  if (teamId != null && !teamById(s, teamId)) bail('not_found', 'No such team');
  const p = newPlayer(ctx.newId('p'), name, teamId ?? smallestTeamId(s));
  if (s.status !== 'setup') {
    p.role = 'faithful';
    p.addedLate = true;
    p.token = ctx.newToken();
    if (s.status === 'in_game' && s.q1OpenedAt != null) p.status = 'watcher';
  }
  s.players.push(p);
  addLog(s, ctx.now, 'add_player', ctx.actor, { playerId: p.id, name: p.name, late: p.addedLate, status: p.status });
  return p;
}

export function renamePlayer(s: GameState, playerId: string, name: string, ctx: EngineCtx): void {
  requireStatus(s, ['setup', 'published', 'lobby', 'in_game'], 'Renaming');
  const p = playerById(s, playerId);
  if (!p) bail('not_found', 'No such player');
  checkUniqueName(s, name, p.id);
  const old = p.name;
  p.name = name.trim();
  addLog(s, ctx.now, 'rename', ctx.actor, { playerId, from: old, to: p.name });
}

export function removePlayer(s: GameState, playerId: string, ctx: EngineCtx): void {
  requireStatus(s, ['setup', 'published', 'lobby', 'in_game'], 'Removing a player');
  const p = playerById(s, playerId);
  if (!p) bail('not_found', 'No such player');
  // Before roles are drawn the player simply goes (house: until START, so the traitor count follows the table).
  if (s.status === 'setup' || (isHouse(s) && s.status === 'lobby')) {
    s.players = s.players.filter((x) => x.id !== playerId);
    s.joinRequests = s.joinRequests.filter((j) => j.playerId !== playerId);
  } else {
    if (p.status === 'removed') bail('validation', 'Already removed');
    const wasActive = p.status === 'active';
    p.status = 'removed';
    p.removedAt = ctx.now;
    // A removed traitor is never revealed (undo a finale reveal of someone who then left).
    if (wasActive && p.roleRevealedAt != null) p.roleRevealedAt = null;
    s.juryPicks = s.juryPicks
      .filter((j) => j.juryPlayerId !== playerId)
      .map((j) => (j.suspectIds.includes(playerId) ? { ...j, suspectIds: j.suspectIds.filter((x) => x !== playerId) } : j));
    for (const j of s.joinRequests) {
      if (j.playerId === playerId && j.status === 'pending') {
        j.status = 'rejected';
        j.decidedAt = ctx.now;
      }
    }
  }
  if (s.status === 'in_game') dropFromVotes(s, playerId);
  if (s.status === 'in_game' && s.finalResults != null) recomputeAfterLeaver(s);
  addLog(s, ctx.now, 'remove_player', ctx.actor, { playerId, name: p.name });
}

export function setTeamCount(s: GameState, teamCount: 2 | 3 | null, ctx: EngineCtx): void {
  notInHouse(s, 'Changing the team count');
  requireStatus(s, ['setup'], 'Changing the team count');
  if (teamCount !== null && teamCount !== 2 && teamCount !== 3) bail('validation', 'Team count must be 2 or 3');
  s.settings.teamCount = teamCount;
  ensureTeamCount(s, effectiveTeamCount(s), ctx);
  rebalance(s, ctx);
  addLog(s, ctx.now, 'set_team_count', ctx.actor, { teamCount });
}

export function updateTeam(s: GameState, teamId: string, name: string | undefined, colour: string | undefined, ctx: EngineCtx): void {
  notInHouse(s, 'Editing teams');
  requireStatus(s, ['setup', 'published', 'lobby', 'in_game'], 'Editing a team');
  const t = teamById(s, teamId);
  if (!t) bail('not_found', 'No such team');
  if (name !== undefined) {
    if (!validName(name)) bail('validation', 'Team names must be 1 to 24 characters');
    if (s.teams.some((x) => x.id !== teamId && normName(x.name) === normName(name))) bail('validation', 'Team names must differ');
    t.name = name.trim();
  }
  if (colour !== undefined) {
    if (typeof colour !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(colour)) bail('validation', 'Colour must look like #e5484d');
    t.colour = colour;
  }
  addLog(s, ctx.now, 'update_team', ctx.actor, { teamId, name: t.name, colour: t.colour });
}

export function shuffleTeams(s: GameState, ctx: EngineCtx): void {
  notInHouse(s, 'Shuffling teams');
  requireStatus(s, ['setup'], 'Shuffling teams');
  // Roles from an earlier publish may no longer fit the limits; the next publish checks them.
  ensureTeamCount(s, effectiveTeamCount(s), ctx);
  rebalance(s, ctx);
  addLog(s, ctx.now, 'shuffle_teams', ctx.actor, {});
}

export function movePlayer(s: GameState, playerId: string, teamId: string, ctx: EngineCtx): void {
  notInHouse(s, 'Moving players between teams');
  requireStatus(s, ['setup', 'published', 'lobby'], 'Moving a player');
  const p = playerById(s, playerId);
  if (!p) bail('not_found', 'No such player');
  if (!teamById(s, teamId)) bail('not_found', 'No such team');
  if (p.teamId === teamId) return;
  const from = p.teamId;
  p.teamId = teamId;
  if (s.status !== 'setup') {
    const okCaps = [from, teamId].every((tid) => teamTraitors(s, tid) <= traitorCap(teamSize(s, tid)));
    if (!okCaps) {
      p.teamId = from;
      bail('validation', 'That move would break the traitor limits');
    }
  }
  addLog(s, ctx.now, 'move_player', ctx.actor, { playerId, from, to: teamId });
}

// ---------------------------------------------------------------------------
// Settings and rules
// ---------------------------------------------------------------------------

const TIMER_LIMITS: Partial<Record<keyof Settings, [number, number]>> = {
  briefingSeconds: [5, 1800],
  rolesSeconds: [5, 600],
  nextUpSeconds: [1, 60],
  discussSeconds: [5, 600],
  answerSeconds: [5, 300],
  revealSeconds: [3, 300],
  tableDiscussSeconds: [10, 1800],
  finalDiscussSeconds: [10, 1800],
  voteSeconds: [5, 300],
  revoteSeconds: [5, 300],
  finalDecisionSeconds: [5, 300],
  revealBeatSeconds: [1, 60],
  finaleBeatSeconds: [1, 60],
  tiebreakSeconds: [5, 300],
  splitStealTalkSeconds: [10, 600],
  splitStealChooseSeconds: [5, 120],
  lobbyBudgetSeconds: [0, 3600],
  eyesDownSeconds: [5, 300],
  potTarget: [50, 100000],
  round3DiscussSeconds: [5, 600],
  roleCheckSeconds: [3, 60],
  voteGraceSeconds: [5, 120],
  successorSeconds: [5, 120],
  traitorCatchBonus: [0, 10000],
  targetRunMinutes: [5, 240],
};
const BOOL_KEYS: (keyof Settings)[] = ['autoRun', 'manualReveals', 'soundOn', 'familySafeOnly', 'christmasQuestions'];
/** Coach target for a team party with eyes down (about 35 minutes nominal for 8 players). */
const EYES_DOWN_TARGET_MINUTES = 36;
/** Optional settings that are not in DEFAULT_SETTINGS (house party). */
const EXTRA_KEYS: (keyof Settings)[] = ['mode', 'potTarget', 'eyesDownSeconds', 'familySafeOnly', 'christmasQuestions'];
const SETUP_ONLY: (keyof Settings)[] = ['teamCount', 'traitorCount', 'baseQuestionValue', 'round3Multiplier'];

export function updateSettings(s: GameState, patch: Partial<Settings>, ctx: EngineCtx): void {
  requireStatus(s, ['setup', 'published', 'lobby', 'in_game'], 'Changing settings');
  if (patch == null || typeof patch !== 'object') bail('bad_request', 'patch must be an object');
  const next: Settings = { ...s.settings };
  const rec = next as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    const k = key as keyof Settings;
    if (!(k in DEFAULT_SETTINGS) && !EXTRA_KEYS.includes(k)) bail('validation', `Unknown setting ${key}`);
    if (k === 'briefingMode') {
      if (value !== 'advance' && value !== 'eyes_down') bail('validation', 'briefingMode must be advance or eyes_down');
      if (value !== (s.settings.briefingMode ?? 'advance')) {
        if (isHouse(s)) bail('not_allowed', 'A house party always uses eyes down');
        if (s.status !== 'setup' || s.publish != null) bail('wrong_status', 'How traitors learn the answers is fixed once the briefings have been published');
        // Three eyes-down steps add about 2 1/4 minutes: move the coach's target with them,
        // unless the host has set their own.
        if (!('targetRunMinutes' in patch)) {
          if (value === 'eyes_down' && next.targetRunMinutes === DEFAULT_SETTINGS.targetRunMinutes) next.targetRunMinutes = EYES_DOWN_TARGET_MINUTES;
          if (value === 'advance' && next.targetRunMinutes === EYES_DOWN_TARGET_MINUTES) next.targetRunMinutes = DEFAULT_SETTINGS.targetRunMinutes;
        }
      }
      rec[k] = value;
      continue;
    }
    if (k === 'mode') {
      if ((value ?? 'teams') !== (s.settings.mode ?? 'teams')) bail('not_allowed', 'The party type is fixed when the session is created');
      continue;
    }
    if (k === 'potTarget' && isHouse(s) && s.status !== 'setup' && s.status !== 'lobby' && value !== s.settings.potTarget) {
      bail('wrong_status', 'The pot target is fixed once the game starts');
    }
    if (SETUP_ONLY.includes(k) && s.status !== 'setup' && value !== s.settings[k]) {
      bail('wrong_status', `${key} can only change before publishing`);
    }
    if (k === 'traitorTick') {
      if (value !== 'always' && value !== 'hold' && value !== 'off') bail('validation', 'traitorTick must be always, hold or off');
    } else if (k === 'tieMode') {
      if (value !== 'split_steal' && value !== 'number') bail('validation', 'tieMode must be split_steal or number');
      if (value !== (s.settings.tieMode ?? 'split_steal')) assertTieModeChangeable(s);
    } else if (k === 'teamCount') {
      if (value !== null && value !== 2 && value !== 3) bail('validation', 'Team count must be 2, 3 or default');
    } else if (k === 'traitorCount') {
      if (value !== null && value !== 2 && value !== 3 && value !== 4) bail('validation', 'Traitor count must be 2 to 4 or default');
    } else if (k === 'baseQuestionValue') {
      if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 100000) bail('validation', 'Question value must be a positive whole number');
    } else if (k === 'round3Multiplier') {
      if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 10) bail('validation', 'Multiplier must be 1 to 10');
    } else if (BOOL_KEYS.includes(k)) {
      if (typeof value !== 'boolean') bail('validation', `${key} must be true or false`);
    } else {
      const lim = TIMER_LIMITS[k];
      if (!lim) bail('validation', `Unknown setting ${key}`);
      if (typeof value !== 'number' || !Number.isInteger(value) || value < lim[0] || value > lim[1]) {
        bail('validation', `${key} must be a whole number from ${lim[0]} to ${lim[1]}`);
      }
    }
    rec[k] = value;
  }
  const teamCountChanged = next.teamCount !== s.settings.teamCount;
  const autoRunOn = next.autoRun && !s.settings.autoRun;
  const manualRevealsOff = !next.manualReveals && s.settings.manualReveals;
  s.settings = next;
  const ph = s.phase;
  if (s.status === 'in_game' && ph && ph.phase !== 'ENDED') {
    // Automatic running back on while a timer had run out: the step ends now (no catch-up from the old endsAt).
    if (autoRunOn && ph.waitingForHost) {
      ph.endsAt = ctx.now;
      ph.waitingForHost = false;
    }
    // Manual reveals off during an untimed beat: that beat gets a fresh timer from now.
    if (manualRevealsOff && ph.endsAt == null && isBeatStep(ph.phase)) restartStepTimer(s, ctx.now);
  }
  if (teamCountChanged && s.status === 'setup') {
    ensureTeamCount(s, effectiveTeamCount(s), ctx);
    rebalance(s, ctx);
  }
  addLog(s, ctx.now, 'update_settings', ctx.actor, { keys: Object.keys(patch).join(',') });
}

export function setRulesTemplate(s: GameState, template: RulesTemplate | null, ctx: EngineCtx): void {
  requireStatus(s, ['setup', 'published', 'lobby', 'in_game'], 'Editing the rules');
  if (template !== null) {
    if (typeof template !== 'object' || !Array.isArray(template.sections) || template.sections.length > 20) {
      bail('validation', 'Rules must be a list of sections');
    }
    for (const sec of template.sections) {
      if (typeof sec?.title !== 'string' || !Array.isArray(sec.items) || sec.items.some((i) => typeof i !== 'string')) {
        bail('validation', 'Each rules section needs a title and a list of items');
      }
    }
    template = { sections: template.sections.map((sec) => ({ title: sec.title, items: sec.items.slice() })) };
  }
  s.rulesTemplate = template;
  addLog(s, ctx.now, 'set_rules_template', ctx.actor, { isDefault: template === null });
}

// ---------------------------------------------------------------------------
// Questions (setup only)
// ---------------------------------------------------------------------------

export function questionProblem(q: Pick<Question, 'text' | 'options' | 'correctIndex' | 'tag'>): string | null {
  if (typeof q.text !== 'string' || q.text.trim() === '') return 'Question text is empty';
  if (!Array.isArray(q.options) || q.options.length !== 4) return 'A question needs exactly four options';
  if (q.options.some((o) => typeof o !== 'string' || o.trim() === '')) return 'An option is empty';
  if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== 4) return 'Options must all differ';
  if (![0, 1, 2, 3].includes(q.correctIndex)) return 'The correct answer must be A, B, C or D';
  if (q.tag !== 'knowable' && q.tag !== 'unknowable') return 'Tag must be knowable or unknowable';
  return null;
}

function toQuestion(input: QuestionInput, id: string): Question {
  return {
    id,
    text: String(input.text).trim(),
    options: input.options.map((o) => String(o).trim()) as [string, string, string, string],
    correctIndex: input.correctIndex as OptionIndex,
    tag: input.tag,
    themes: Array.isArray(input.themes) ? input.themes.map((t) => String(t).trim().toLowerCase()).filter(Boolean) : [],
    funFact: input.funFact == null || String(input.funFact).trim() === '' ? null : String(input.funFact).trim(),
  };
}

function addQuestionsToPool(s: GameState, qs: (Question | QuestionInput)[], mode: 'replace' | 'append', ctx: EngineCtx): number {
  if (mode !== 'replace' && mode !== 'append') bail('validation', 'mode must be replace or append');
  const pool: Question[] = mode === 'replace' ? [] : s.questionPool.slice();
  const ids = new Set(pool.map((q) => q.id));
  for (const q of qs) {
    const problem = questionProblem(q);
    if (problem) bail('validation', `${problem}: "${String(q.text).slice(0, 40)}"`);
    let id = typeof q.id === 'string' && q.id !== '' ? q.id : ctx.newId('q');
    if (ids.has(id)) id = ctx.newId('q');
    ids.add(id);
    pool.push(toQuestion(q, id));
  }
  s.questionPool = pool;
  s.slots = s.slots.map((id) => (id != null && ids.has(id) ? id : null));
  return qs.length;
}

function requireSetup(s: GameState): void {
  // A playing house host never edits questions; they come from a blind draw or a sealed set.
  if (isHouse(s)) bail('not_allowed', 'A house party takes its questions from a blind draw or a sealed set');
  if (s.status !== 'setup') bail('wrong_status', 'Questions are locked once the briefings are published. Unpublish to edit.');
}

export function loadQuestionSet(
  s: GameState,
  setId: string,
  mode: 'replace' | 'append',
  ctx: EngineCtx,
  sets: Record<string, QuestionSet> | undefined,
  starter: QuestionSet | null,
): void {
  requireSetup(s);
  const set = setId === 'starter' ? starter : sets?.[setId];
  if (!set) bail('not_found', 'No such question set');
  const n = addQuestionsToPool(s, set.questions, mode, ctx);
  addLog(s, ctx.now, 'load_question_set', ctx.actor, { setId, mode, count: n });
}

export function importQuestions(s: GameState, text: string, mode: 'replace' | 'append', ctx: EngineCtx): void {
  requireSetup(s);
  if (typeof text !== 'string') bail('bad_request', 'text must be a string');
  const { questions, errors } = parseQuestionRows(text);
  if (errors.length > 0) {
    const first = errors.slice(0, 3).map((e) => `line ${e.line}: ${e.message}`).join('; ');
    bail('validation', `${errors.length} line${errors.length === 1 ? '' : 's'} could not be read (${first})`);
  }
  if (questions.length === 0) bail('validation', 'No questions found');
  const n = addQuestionsToPool(s, questions, mode, ctx);
  addLog(s, ctx.now, 'import_questions', ctx.actor, { mode, count: n });
}

export function upsertQuestion(s: GameState, input: QuestionInput, ctx: EngineCtx): void {
  requireSetup(s);
  if (input == null || typeof input !== 'object') bail('bad_request', 'question missing');
  const problem = questionProblem(input);
  if (problem) bail('validation', problem);
  const idx = input.id ? s.questionPool.findIndex((q) => q.id === input.id) : -1;
  if (idx >= 0) {
    s.questionPool[idx] = toQuestion(input, s.questionPool[idx].id);
    addLog(s, ctx.now, 'edit_question', ctx.actor, { questionId: s.questionPool[idx].id });
  } else {
    const q = toQuestion(input, ctx.newId('q'));
    s.questionPool.push(q);
    addLog(s, ctx.now, 'add_question', ctx.actor, { questionId: q.id });
  }
}

export function deleteQuestion(s: GameState, questionId: string, ctx: EngineCtx): void {
  requireSetup(s);
  if (!s.questionPool.some((q) => q.id === questionId)) bail('not_found', 'No such question');
  s.questionPool = s.questionPool.filter((q) => q.id !== questionId);
  s.slots = s.slots.map((id) => (id === questionId ? null : id));
  addLog(s, ctx.now, 'delete_question', ctx.actor, { questionId });
}

function checkSlot(n: unknown): number {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= SLOT_COUNT) bail('validation', 'Slot must be 0 to 10');
  return n;
}

export function setSlot(s: GameState, slot: number, questionId: string | null, ctx: EngineCtx): void {
  requireSetup(s);
  checkSlot(slot);
  if (questionId != null) {
    if (!s.questionPool.some((q) => q.id === questionId)) bail('not_found', 'No such question');
    s.slots = s.slots.map((id) => (id === questionId ? null : id));
  }
  s.slots[slot] = questionId;
  addLog(s, ctx.now, 'set_slot', ctx.actor, { slot, questionId });
}

export function moveSlot(s: GameState, from: number, to: number, ctx: EngineCtx): void {
  requireSetup(s);
  checkSlot(from);
  checkSlot(to);
  const slots = s.slots.slice();
  const [item] = slots.splice(from, 1);
  slots.splice(to, 0, item);
  s.slots = slots;
  addLog(s, ctx.now, 'move_slot', ctx.actor, { from, to });
}

/**
 * Fills the empty slots. With `usage` (question id to when it was last played, across
 * every session), questions never played come first, then the longest unplayed, so a
 * group playing game after game does not meet the same questions. `fresh` empties the
 * slots first.
 */
export function autoFillSlots(s: GameState, ctx: EngineCtx, o: { usage?: Record<string, Ms>; fresh?: boolean } = {}): void {
  requireSetup(s);
  if (o.fresh) s.slots = s.slots.map(() => null);
  const lastUsed = (q: Question): Ms => o.usage?.[q.id] ?? -1;
  // A private draw seeded from the session and the clock: it leaves ctx.rng untouched,
  // so filling slots never shifts the role draw or anything else that follows.
  let seed = 2166136261;
  for (const ch of `${s.id}:${ctx.now}`) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  const pick = (n: number): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return n > 0 ? ((seed >>> 8) % n) : 0;
  };
  if (s.questionPool.length === 0) bail('validation', 'There are no questions to choose from. Load a question set (the starter bank is fine) first.');
  const byId = new Map(s.questionPool.map((q) => [q.id, q] as const));
  const used = new Set(s.slots.filter((x): x is string => x != null && byId.has(x)));
  s.slots = s.slots.map((id) => (id != null && byId.has(id) ? id : null));
  // MODIFICATIONS 5: at most three year questions, never two in a row, and kinds spread out.
  const kindAt = (j: number): QuestionKind | null => {
    const id = s.slots[j];
    const q = id != null ? byId.get(id) : undefined;
    return q ? questionKind(q) : null;
  };
  const kindCount = (k: QuestionKind) => s.slots.filter((_, j) => kindAt(j) === k).length;
  let slot = 0;
  // Christmas questions off: skip them, and use one only when nothing else fits.
  const noXmas = s.settings.christmasQuestions === false;
  const take = (tag: 'knowable' | 'unknowable' | null, strict: boolean, xmas = !noXmas): string | null => {
    const fits = s.questionPool.filter(
      (x) => !used.has(x.id) && (tag == null || x.tag === tag) && questionProblem(x) == null && (xmas || !x.themes.includes(CHRISTMAS)),
    );
    const allowed = fits.filter((x) => {
      if (!strict || questionKind(x) !== 'year') return true;
      if (kindCount('year') >= MAX_YEAR_QUESTIONS) return false;
      return kindAt(slot - 1) !== 'year' && kindAt(slot + 1) !== 'year';
    });
    // Only the longest-unplayed questions compete (never played first).
    const oldest = allowed.reduce((m, x) => Math.min(m, lastUsed(x)), Infinity);
    const freshest = allowed.filter((x) => lastUsed(x) === oldest);
    // The least-used kind so far wins; the draw breaks ties, so two consoles (or two
    // "fresh set" taps) do not get the same eleven.
    const fewest = freshest.reduce((m, x) => Math.min(m, kindCount(questionKind(x))), Infinity);
    const finalists = freshest.filter((x) => kindCount(questionKind(x)) === fewest);
    // Without a history (rehearsals, a first build) the bank order decides, as before.
    const best = finalists[o.usage || o.fresh ? pick(finalists.length) : 0] as Question | undefined;
    if (!best) return null;
    used.add(best.id);
    return best.id;
  };
  for (let i = 0; i < SLOT_COUNT; i++) {
    slot = i;
    if (s.slots[i] != null) continue;
    const round = SLOT_ROUNDS[i];
    let want: 'knowable' | 'unknowable' = 'unknowable';
    if (round !== 3) {
      const roundSlots = s.slots.filter((_, j) => SLOT_ROUNDS[j] === round);
      const knowable = roundSlots.filter((id) => id != null && byId.get(id)?.tag === 'knowable').length;
      if (knowable < 1) want = 'knowable';
    }
    s.slots[i] =
      take(want, true) ?? take(null, true) ?? take(want, false) ?? take(null, false) ?? (noXmas ? take(want, false, true) ?? take(null, false, true) : null);
  }
  addLog(s, ctx.now, 'auto_fill_slots', ctx.actor, { filled: s.slots.filter((x) => x != null).length });
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

export function slottedQuestions(s: GameState): (Question | null)[] {
  const byId = new Map(s.questionPool.map((q) => [q.id, q] as const));
  return s.slots.map((id) => (id != null ? byId.get(id) ?? null : null));
}

export function drawFeasible(s: GameState, k: number): boolean {
  const capSum = s.teams.reduce((acc, t) => acc + traitorCap(teamSize(s, t.id)), 0);
  return capSum >= k && rosterPlayers(s).length >= k;
}

export function publishCheck(s: GameState): CheckResult {
  const problems: string[] = [];
  const warnings: string[] = [];
  const roster = rosterPlayers(s);
  if (roster.length < 8 || roster.length > 24) problems.push(`Need 8 to 24 players (now ${roster.length}).`);
  if (s.teams.length < 2 || s.teams.length > 3) problems.push('Need 2 or 3 teams.');
  const sizes = s.teams.map((t) => teamSize(s, t.id));
  s.teams.forEach((t, i) => {
    if (sizes[i] < 4) problems.push(`${t.name} has ${sizes[i]} players; every team needs at least 4.`);
  });
  if (sizes.length > 0 && Math.max(...sizes) - Math.min(...sizes) > 1) warnings.push('Team sizes differ by more than one.');
  const seen = new Set<string>();
  for (const p of roster) {
    if (!validName(p.name)) problems.push(`The name "${p.name}" must be 1 to 24 characters.`);
    const k = normName(p.name);
    if (seen.has(k)) problems.push(`Two players are called ${p.name}.`);
    seen.add(k);
  }
  const qs = slottedQuestions(s);
  const empty = qs.filter((q) => q == null).length;
  if (empty > 0) problems.push(`${empty} of 11 question slots ${empty === 1 ? 'is' : 'are'} empty.`);
  qs.forEach((q, i) => {
    if (q) {
      const p = questionProblem(q);
      if (p) problems.push(`Question ${i + 1}: ${p}.`);
    }
  });
  for (const round of [1, 2, 3] as const) {
    const rq = qs.filter((q, i) => q != null && SLOT_ROUNDS[i] === round) as Question[];
    if (rq.length === 0) continue;
    if (round !== 3 && !rq.some((q) => q.tag === 'knowable')) warnings.push(`Round ${round} has no knowable question.`);
    if (!rq.some((q) => q.tag === 'unknowable')) warnings.push(`Round ${round} has no unknowable question.`);
  }
  if (s.tiebreakQuestion && overlapsSession(s, s.tiebreakQuestion)) {
    warnings.push(
      bankQuestion(s.tiebreakQuestion.id)
        ? `The tie-break answer ${s.tiebreakQuestion.answer} appears in one of the 11 questions; another tie-break question will be chosen at publish.`
        : `The tie-break answer ${s.tiebreakQuestion.answer} appears in one of the 11 questions, which could give it away.`,
    );
  }
  const k = effectiveTraitorCount(s);
  if (s.teams.length >= 2 && roster.length >= 8 && !drawFeasible(s, k)) {
    problems.push(`${k} traitors cannot be drawn within the limits for these teams.`);
  }
  return { ok: problems.length === 0, problems, warnings };
}

export function startCheck(s: GameState): CheckResult {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (s.status !== 'lobby') problems.push('Open the lobby first.');
  if (s.publish == null) problems.push('Publish the briefings first.');
  const active = s.players.filter((p) => p.status === 'active');
  if (active.length < 8) problems.push(`Need at least 8 players (now ${active.length}).`);
  for (const t of s.teams) {
    const n = active.filter((p) => p.teamId === t.id).length;
    if (n < 4) problems.push(`${t.name} has ${n} players; every team needs at least 4.`);
  }
  const traitors = nonRemoved(s).filter((p) => p.role === 'traitor').length;
  if (traitors < 2 && !(s.settings.briefingMode === 'eyes_down')) warnings.push(`Only ${traitors} traitor${traitors === 1 ? '' : 's'} left. Consider appointing a replacement.`);
  return { ok: problems.length === 0, problems, warnings };
}

/** The tie mode can change in any status until the finale has been entered. */
export function assertTieModeChangeable(s: GameState): void {
  if (s.finalResults != null || s.status === 'ended') bail('wrong_status', 'The tie mode is fixed once the finale has started');
}
