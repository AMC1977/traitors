/**
 * House party mode (SPEC 9, TECH_SPEC 17): one table of 5 to 8 with a playing host.
 * Roles and questions are drawn at START; the finale is judged against a pot target.
 */
import type {
  CheckResult,
  EngineCtx,
  EngineResult,
  FinaleBeat,
  FinalResults,
  GameState,
  HouseQuestionSource,
  HouseResult,
  Ms,
  PlayerFinalResult,
  Question,
  QuestionSet,
  Rng,
  TeamFinale,
} from '@/lib/types';
import { CHRISTMAS, FAMILY_SAFE, SLOT_COUNT, SLOT_ROUNDS } from '@/lib/types';
import { STARTER_QUESTIONS } from '@/lib/questions/starter';
import { DEMO_QUESTIONS } from '@/lib/questions/demo';
import { computeDetective } from './finale';
import { computeAwards } from './awards';
import { cmp, display, div, ZERO } from './fraction';
import { HOUSE_MAX_PLAYERS, HOUSE_MIN_PLAYERS, houseTraitorCount } from './defaults';
import { hash32, randInt, shuffle } from './rng';
import { addPlayer, questionProblem } from './setup';
import { MAX_YEAR_QUESTIONS, questionKind, yearRuleBroken } from './questionKinds';
import { addLog, bail, bump, clone, EngineError, fail, isHouse, normName, ok, playerById, validName } from './util';

export const SEALED_PREFIX = 'sealed_';
export const SEALED_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const SEALED_CODE_LENGTH = 6;
/** Theme on a sealed-set question whose author has not picked the correct answer yet. */
export const ANSWER_MISSING = 'answer-missing';

export function sealedSetId(code: string): string {
  return SEALED_PREFIX + code.trim().toUpperCase();
}

export function normSealedCode(code: unknown): string | null {
  if (typeof code !== 'string') return null;
  const c = code.trim().toUpperCase();
  return new RegExp(`^[${SEALED_CODE_ALPHABET}]{${SEALED_CODE_LENGTH}}$`).test(c) ? c : null;
}

export const HOST_PIN_LENGTH = 4;

export function newHostPin(rng: Rng): string {
  let pin = '';
  for (let i = 0; i < HOST_PIN_LENGTH; i++) pin += String(randInt(rng, 10));
  return pin;
}

export function validHostPin(pin: unknown): pin is string {
  return typeof pin === 'string' && new RegExp(`^[0-9]{${HOST_PIN_LENGTH}}$`).test(pin);
}

/** set_host_pin: a chosen 4-digit PIN, or a fresh random one. */
export function setHostPin(s: GameState, pin: string | null | undefined, ctx: EngineCtx): void {
  if (!isHouse(s)) bail('not_allowed', 'A party PIN is for house parties');
  if (s.status === 'ended') bail('wrong_status', 'The game is over');
  if (pin != null && !validHostPin(pin)) bail('validation', `The party PIN is ${HOST_PIN_LENGTH} digits`);
  s.hostPin = pin ?? newHostPin(ctx.rng);
  addLog(s, ctx.now, 'set_host_pin', ctx.actor, { chosen: pin != null });
}

export function houseSource(s: GameState): HouseQuestionSource {
  return s.houseSource ?? { kind: 'blind', sealed: null };
}

// ---------------------------------------------------------------------------
// Sealed sets
// ---------------------------------------------------------------------------

/** Problems that stop a sealed set being played (exactly 11 valid questions in play order). */
export function sealedProblems(questions: (Pick<Question, 'text' | 'options' | 'correctIndex' | 'tag'> & { themes?: string[] })[]): string[] {
  const problems: string[] = [];
  if (questions.length !== SLOT_COUNT) problems.push(`A sealed set needs exactly ${SLOT_COUNT} questions (it has ${questions.length}).`);
  questions.forEach((q, i) => {
    const p = questionProblem(q) ?? (q.themes?.includes(ANSWER_MISSING) ? 'The correct answer has not been picked' : null);
    if (p) problems.push(`Question ${i + 1}: ${p}.`);
  });
  return problems;
}

function sourceSummary(set: QuestionSet, code: string): NonNullable<HouseQuestionSource['sealed']> {
  return { code, name: set.name, count: set.questions.length, problems: sealedProblems(set.questions) };
}

/** set_house_source. `sets` carries the sealed set resolved by the route (keyed by sealedSetId). */
export function setHouseSource(
  s: GameState,
  action: { kind: 'blind' } | { kind: 'sealed'; code: string },
  ctx: EngineCtx,
  sets: Record<string, QuestionSet> | undefined,
): void {
  if (!isHouse(s)) bail('not_allowed', 'Question sources are for house parties');
  if (s.status !== 'setup' && s.status !== 'lobby') bail('wrong_status', 'The questions are fixed once the game starts');
  if (s.isRehearsal) bail('not_allowed', 'A rehearsal always uses the demo questions');
  if (action.kind === 'blind') {
    s.houseSource = { kind: 'blind', sealed: null };
    s.questionPool = [];
    s.slots = Array.from({ length: SLOT_COUNT }, () => null);
  } else if (action.kind === 'sealed') {
    const code = normSealedCode(action.code);
    if (!code) bail('validation', `A sealed-set code is ${SEALED_CODE_LENGTH} letters`);
    const set = sets?.[sealedSetId(code)];
    if (!set || !set.sealed) bail('not_found', 'No sealed set has that code');
    copySealed(s, set, code);
  } else {
    bail('validation', 'Unknown question source');
  }
  addLog(s, ctx.now, 'set_house_source', ctx.actor, { kind: houseSource(s).kind });
}

/** Copy a sealed set into the (redacted) pool, in play order. */
function copySealed(s: GameState, set: QuestionSet, code: string): void {
  const summary = sourceSummary(set, code);
  s.houseSource = { kind: 'sealed', sealed: summary };
  s.questionPool = clone(set.questions.slice(0, SLOT_COUNT));
  s.slots = Array.from({ length: SLOT_COUNT }, (_, i) => s.questionPool[i]?.id ?? null);
}

// ---------------------------------------------------------------------------
// Blind draw
// ---------------------------------------------------------------------------

const DEMO_IDS = new Set(DEMO_QUESTIONS.map((q) => q.id));

/**
 * 11 questions for a blind draw, in slot order: rounds 1 and 2 get 1 knowable + 3 unknowable
 * (random order), round 3 gets 3 unknowable. Least recently used first (never used before
 * anything used), ties at random. Family-safe only when asked, and without Christmas questions
 * when asked, unless fewer than 11 qualify.
 */
export function blindDraw(
  bank: readonly Question[],
  opts: { familySafeOnly: boolean; christmas?: boolean; usage: Record<string, Ms> },
  rng: Rng,
): Question[] {
  let pool = bank.filter((q) => !DEMO_IDS.has(q.id) && questionProblem(q) == null);
  if (opts.familySafeOnly) {
    const safe = pool.filter((q) => q.themes.includes(FAMILY_SAFE));
    if (safe.length >= SLOT_COUNT) pool = safe;
  }
  if (opts.christmas === false) {
    const plain = pool.filter((q) => !q.themes.includes(CHRISTMAS));
    if (plain.length >= SLOT_COUNT) pool = plain;
  }
  // Random tie-break first, then a stable sort by last use (never used = -1).
  const ordered = shuffle(pool, rng).sort((a, b) => (opts.usage[a.id] ?? -1) - (opts.usage[b.id] ?? -1));
  // MODIFICATIONS 5: at most three year questions in the draw.
  let years = 0;
  const capped = ordered.filter((q) => {
    if (questionKind(q) !== 'year') return true;
    years += 1;
    return years <= MAX_YEAR_QUESTIONS;
  });
  const knowable = capped.filter((q) => q.tag === 'knowable');
  const unknowable = capped.filter((q) => q.tag === 'unknowable');
  const k = knowable.slice(0, 2);
  const u = unknowable.slice(0, 9);
  // Top up from whatever is left when one tag runs short.
  const used = new Set([...k, ...u].map((q) => q.id));
  const rest = capped.filter((q) => !used.has(q.id));
  while (k.length < 2 && rest.length > 0) k.push(rest.shift()!);
  while (u.length < 9 && rest.length > 0) u.push(rest.shift()!);
  if (k.length < 2 || u.length < 9) bail('validation', 'The question bank is too small for a blind draw');
  // At most one year question per round, then shuffle within rounds until none sit side by side.
  const uYears = u.filter((q) => questionKind(q) === 'year');
  const uOther = u.filter((q) => questionKind(q) !== 'year');
  const roundU = [3, 3, 3].map((n) => {
    const picked: Question[] = [];
    if (uYears.length > 0) picked.push(uYears.shift()!);
    while (picked.length < n && uOther.length > 0) picked.push(uOther.shift()!);
    while (picked.length < n && uYears.length > 0) picked.push(uYears.shift()!);
    return picked;
  });
  let best: Question[] = [];
  for (let attempt = 0; attempt < 50; attempt++) {
    const order = [...shuffle([k[0], ...roundU[0]], rng), ...shuffle([k[1], ...roundU[1]], rng), ...shuffle(roundU[2], rng)];
    best = order;
    if (!yearRuleBroken(order)) break;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

export interface HouseStartOpts {
  questionUsage?: Record<string, Ms>;
  questionSets?: Record<string, QuestionSet>;
}

/** `dropUnjoined`: judge the table as "start anyway" would leave it (unclaimed names removed). */
export function houseStartCheck(s: GameState, dropUnjoined = false): CheckResult {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (s.status !== 'lobby') problems.push('Open the lobby first.');
  const active = s.players.filter((p) => p.status === 'active' && !(dropUnjoined && p.joinedAt == null && !p.isBot));
  if (active.length < HOUSE_MIN_PLAYERS || active.length > HOUSE_MAX_PLAYERS) {
    problems.push(`A house party needs ${HOUSE_MIN_PLAYERS} to ${HOUSE_MAX_PLAYERS} players (now ${active.length}).`);
  }
  const hosts = active.filter((p) => p.isHost);
  if (hosts.length === 0) problems.push('The host has not joined yet: on their phone, tap "I\'m the host" and enter the party PIN.');
  if (hosts.length > 1) problems.push('There is more than one host.');
  const src = houseSource(s);
  if (src.kind === 'sealed') {
    if (!src.sealed) problems.push('Load the sealed set again.');
    else for (const p of src.sealed.problems) problems.push(`Sealed set: ${p}`);
  }
  if (src.kind === 'demo' && !s.isRehearsal) problems.push('The demo questions are for rehearsals only.');
  return { ok: problems.length === 0, problems, warnings };
}

/** Uniform draw of k traitors among the active players (the host included). */
export function drawHouseTraitors(s: GameState, rng: Rng): string[] {
  const active = s.players.filter((p) => p.status === 'active');
  const k = houseTraitorCount(active.length);
  const pool = active.slice();
  const ids: string[] = [];
  for (let i = 0; i < k && pool.length > 0; i++) {
    const j = randInt(rng, pool.length);
    ids.push(pool[j].id);
    pool.splice(j, 1);
  }
  return ids;
}

/** Fill the pool and slots from the session's source (called at START). */
function fillQuestions(s: GameState, ctx: EngineCtx, opts: HouseStartOpts | undefined): void {
  const src = houseSource(s);
  if (src.kind === 'demo') {
    s.questionPool = clone(DEMO_QUESTIONS.slice(0, SLOT_COUNT));
  } else if (src.kind === 'sealed') {
    const code = src.sealed?.code ?? '';
    const latest = opts?.questionSets?.[sealedSetId(code)];
    if (latest?.sealed) copySealed(s, latest, code);
    const problems = sealedProblems(s.questionPool);
    if (problems.length > 0) bail('validation', `Sealed set: ${problems.join(' ')}`);
  } else {
    s.questionPool = clone(
      blindDraw(STARTER_QUESTIONS, {
          familySafeOnly: s.settings.familySafeOnly !== false,
          christmas: s.settings.christmasQuestions !== false,
          usage: opts?.questionUsage ?? {},
        }, ctx.rng),
    );
  }
  s.slots = Array.from({ length: SLOT_COUNT }, (_, i) => s.questionPool[i]?.id ?? null);
}

/**
 * START for a house party: check, drop unclaimed names (force), draw roles, fix the questions.
 * The caller then advances LOBBY -> ROLES. `buildPlayQuestions` is passed in to avoid an import cycle.
 */
export function prepareHouseStart(
  s: GameState,
  force: boolean,
  ctx: EngineCtx,
  opts: HouseStartOpts | undefined,
  buildPlayQuestions: (s: GameState, rng: Rng) => GameState['playQuestions'],
): void {
  const missing = s.players.filter((p) => p.status === 'active' && p.joinedAt == null && !p.isBot);
  if (missing.length > 0 && !force) {
    bail('confirm_required', `Not joined yet: ${missing.map((p) => p.name).join(', ')}. Start without them?`);
  }
  if (force && missing.length > 0) {
    const gone = new Set(missing.map((p) => p.id));
    s.players = s.players.filter((p) => !gone.has(p.id));
    s.joinRequests = s.joinRequests.filter((j) => !gone.has(j.playerId));
  }
  const check = houseStartCheck(s);
  if (!check.ok) bail('validation', check.problems.join(' '));
  const traitors = new Set(drawHouseTraitors(s, ctx.rng));
  for (const p of s.players) {
    p.role = traitors.has(p.id) ? 'traitor' : 'faithful';
    p.roleConfirmedAt = null;
    p.replacementTraitor = false;
  }
  fillQuestions(s, ctx, opts);
  s.playQuestions = buildPlayQuestions(s, ctx.rng);
  addLog(s, ctx.now, 'house_draw', ctx.actor, { traitors: traitors.size, source: houseSource(s).kind, removed: force ? missing.length : 0 });
}

// ---------------------------------------------------------------------------
// Joining (QR + name)
// ---------------------------------------------------------------------------

export interface HouseEnterOutcome {
  result: EngineResult;
  token?: string;
  needsApproval?: boolean;
  playerId?: string;
}

function claim(s: GameState, playerId: string, deviceId: string, now: Ms): string {
  const p = playerById(s, playerId)!;
  p.activeDeviceId = deviceId;
  p.joinedAt = p.joinedAt ?? now;
  p.lastSeenAt = now;
  const known = s.knownDeviceIds ?? [];
  if (!known.includes(deviceId)) s.knownDeviceIds = [...known, deviceId].slice(-200);
  return p.token!;
}

/**
 * A phone joins a house party by name. `asHost` means the route has verified the party PIN:
 * the device becomes the host (lobby, no host yet) or takes the host back.
 */
export function houseEnter(
  state: GameState,
  input: { name: string; deviceId: string; asHost: boolean },
  ctx: EngineCtx,
): HouseEnterOutcome {
  let token: string | undefined;
  let needsApproval = false;
  let playerId: string | undefined;
  try {
    if (!isHouse(state)) bail('not_allowed', 'This is not a house party');
    if (state.status !== 'lobby' && state.status !== 'in_game') {
      bail('wrong_status', state.status === 'ended' ? 'This party is over' : 'The host has not opened the lobby yet');
    }
    const { deviceId } = input;
    if (typeof deviceId !== 'string' || deviceId === '' || deviceId.length > 200) bail('bad_request', 'deviceId missing');
    const s = clone(state);
    const now = ctx.now;
    const host = s.players.find((p) => p.isHost && p.status !== 'removed');
    if (input.asHost) {
      if (host) {
        token = claim(s, host.id, deviceId, now);
        playerId = host.id;
        addLog(s, now, 'host_rejoin', `player:${host.id}`, { playerId: host.id });
      } else {
        if (s.status !== 'lobby') bail('wrong_status', 'The host must join before the game starts');
        if (!validName(input.name)) bail('validation', 'Names must be 1 to 24 characters');
        const existing = s.players.find((p) => p.status !== 'removed' && normName(p.name) === normName(input.name));
        const p = existing ?? addPlayer(s, input.name, undefined, ctx);
        if (existing && existing.joinedAt != null && existing.activeDeviceId !== deviceId) {
          bail('validation', `${existing.name} has already joined on another phone; pick a different name`);
        }
        p.isHost = true;
        token = claim(s, p.id, deviceId, now);
        playerId = p.id;
        addLog(s, now, 'host_join', `player:${p.id}`, { playerId: p.id });
      }
    } else {
      if (!validName(input.name)) bail('validation', 'Names must be 1 to 24 characters');
      const existing = s.players.find((p) => p.status !== 'removed' && normName(p.name) === normName(input.name));
      if (existing) {
        if (existing.isHost) bail('not_allowed', `${existing.name} is the host. To rejoin as the host, tap "I'm the host" and enter the party PIN.`);
        const unclaimed = existing.joinedAt == null && existing.activeDeviceId == null && s.status === 'lobby';
        if (unclaimed) {
          token = claim(s, existing.id, deviceId, now);
          playerId = existing.id;
          addLog(s, now, 'claim', `player:${existing.id}`, { playerId: existing.id });
        } else if (existing.activeDeviceId === deviceId) {
          // The same phone asking again (for example after clearing the page): no approval needed.
          token = existing.token!;
          playerId = existing.id;
        } else {
          needsApproval = true;
          playerId = existing.id;
          return { result: ok(state), needsApproval, playerId };
        }
      } else {
        const p = addPlayer(s, input.name, undefined, ctx);
        token = claim(s, p.id, deviceId, now);
        playerId = p.id;
      }
    }
    bump(s, now);
    return { result: ok(s), token, playerId };
  } catch (e) {
    if (e instanceof EngineError) return { result: fail(e.code, e.message) };
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Finale
// ---------------------------------------------------------------------------

/** Living players in reveal order: a fixed shuffle by botSeed so every screen agrees. */
export function houseRevealOrder(s: GameState): string[] {
  return s.players
    .filter((p) => p.status === 'active')
    .map((p) => ({ id: p.id, k: hash32(`${s.botSeed}:reveal:${p.id}`) }))
    .sort((a, b) => a.k - b.k || (a.id < b.id ? -1 : 1))
    .map((x) => x.id);
}

export function buildHouseFinaleBeats(s: GameState): FinaleBeat[] {
  const order = s.finalResults?.house?.revealOrder ?? houseRevealOrder(s);
  return [
    { kind: 'TARGET', teamId: null, units: 2 },
    ...order.map((id) => ({ kind: 'PLAYER_ROLE' as const, teamId: null, playerId: id, units: 1 })),
    { kind: 'WINNER', teamId: null, units: 1 },
    { kind: 'AWARDS', teamId: null, units: 1 },
    { kind: 'DETECTIVE', teamId: null, units: 1 },
  ];
}

export function potTarget(s: GameState): number {
  return s.settings.potTarget ?? 700;
}

/** SPEC 9 "The pot target and winning", computed at FINALE entry. */
export function computeHouseResults(s: GameState, at: Ms): FinalResults {
  const team = s.teams[0];
  const pot = team ? { ...team.pot } : { ...ZERO };
  const target = potTarget(s);
  const reached = cmp(pot, { num: target, den: 1 }) >= 0;
  const livingTraitors = s.players.filter((p) => p.status === 'active' && p.role === 'traitor');
  let outcome: HouseResult['outcome'];
  let winnerIds: string[];
  if (!reached) {
    outcome = 'short';
    winnerIds = [];
  } else if (livingTraitors.length > 0) {
    outcome = 'traitors';
    winnerIds = livingTraitors.map((p) => p.id);
  } else {
    outcome = 'faithful';
    winnerIds = s.players
      .filter((p) => p.role === 'faithful' && (p.status === 'active' || p.status === 'banished'))
      .map((p) => p.id);
  }
  const share = outcome === 'traitors' ? div(pot, livingTraitors.length) : pot;
  const winners = new Set(winnerIds);
  const players: PlayerFinalResult[] = s.players.map((p) =>
    winners.has(p.id)
      ? { playerId: p.id, holds: { ...share }, display: display(share), rank: 1, won: true }
      : { playerId: p.id, holds: { ...ZERO }, display: 0, rank: null, won: false },
  );
  const teams: TeamFinale[] = team
    ? [
        {
          teamId: team.id,
          livingTraitorIds: livingTraitors.map((p) => p.id),
          pot,
          traitorShare: livingTraitors.length > 0 ? div(pot, livingTraitors.length) : null,
        },
      ]
    : [];
  const house: HouseResult = {
    target,
    pot,
    potDisplay: display(pot),
    reached,
    outcome,
    winnerIds,
    revealOrder: houseRevealOrder(s),
  };
  return { computedAt: at, awards: computeAwards(s), house, teams, leaderboard: [], detective: computeDetective(s), players, decidedBy: null };
}
