import type {
  EngineCtx,
  EngineResult,
  GameState,
  HostAction,
  Ms,
  PlayerAction,
  QuestionSet,
} from '@/lib/types';
import { STARTER_SET } from '@/lib/questions/starter';
import { computeFix, nominalRunSeconds } from './coach/projection';
import { advance, closeAnswers, undoCutoffs } from './phases';
import { namings } from './successor';
import { applyOne } from './inputs';
import { bankQuestion, overlapsSession, pickBankQuestion } from './tiebreak';
import { applyDraw, appointReplacement, buildPlayQuestions, openLobby, publish, redrawRoles, unpublish } from './publish';
import { HOUSE_NAME_MAX } from './defaults';
import { prepareHouseStart, setHostPin, setHouseSource } from './house';
import type { HouseStartOpts } from './house';
import {
  addPlayer,
  autoFillSlots,
  deleteQuestion,
  importQuestions,
  loadQuestionSet,
  movePlayer,
  moveSlot,
  removePlayer,
  renamePlayer,
  setRoster,
  setRulesTemplate,
  setSlot,
  setTeamCount,
  shuffleTeams,
  startCheck,
  assertTieModeChangeable,
  updateSettings,
  updateTeam,
  upsertQuestion,
} from './setup';
import { runTick } from './tick';
import { PRESENCE_WRITE_MS, QUICK_REHEARSAL_SETTINGS } from './defaults';
import { addLog, bail, bump, clone, EngineError, fail, isHouse, listText, ok, playerById, rolesAtStart } from './util';

const MAX_PENDING_PER_PLAYER = 3;
const MAX_PENDING_PER_SESSION = 20;
const MAX_KNOWN_DEVICES = 200;

/** Remember a device id that has been active for some player (JoinRequest.seenBefore). */
function rememberDevice(s: GameState, deviceId: string): void {
  const known = s.knownDeviceIds ?? [];
  if (known.includes(deviceId)) return;
  s.knownDeviceIds = [...known, deviceId].slice(-MAX_KNOWN_DEVICES);
}

function guard(fn: () => GameState): EngineResult {
  try {
    return ok(fn());
  } catch (e) {
    if (e instanceof EngineError) return fail(e.code, e.message);
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Undo
// ---------------------------------------------------------------------------

/** Phases whose entry (or first beat) shows something new to the room; undo from them is refused. */
const REVEAL_PHASES = ['QUESTION_REVEAL', 'TABLE_REVEAL', 'FINAL_DECISION_REVEAL', 'FINALE', 'TIEBREAK_REVEAL', 'SPLITSTEAL_REVEAL'];

/** Whether undo is possible now, and if not, a reason the console can show. */
export function undoStatus(s: GameState): { ok: boolean; reason: string | null } {
  const ph = s.phase;
  if (s.status !== 'in_game' || !ph || ph.phase === 'ENDED') return { ok: false, reason: 'Undo is only available during the game.' };
  if (!s.undo) return { ok: false, reason: 'Nothing to undo: undo goes back one step only.' };
  if (isHouse(s) && ph.phase === 'ROLES') return { ok: false, reason: 'Roles have been drawn and shown, so the game cannot go back to the lobby.' };
  if (ph.phase === 'ROLE_CHECK') return { ok: false, reason: 'Players have already checked their roles in this step, so it cannot be undone.' };
  if (REVEAL_PHASES.includes(ph.phase)) {
    return { ok: false, reason: 'The room has already seen a reveal in this step, so it cannot be undone.' };
  }
  if (!canUndoInputs(s)) return { ok: false, reason: 'Answers, votes or choices have already arrived in this step.' };
  return { ok: true, reason: null };
}

export function canUndo(s: GameState): boolean {
  return undoStatus(s).ok;
}

/** True when no action in the current phase is missing from the undo snapshot. */
function canUndoInputs(s: GameState): boolean {
  const u = s.undo;
  const ph = s.phase;
  if (!u || !ph) return false;
  const since = ph.enteredAt;
  const snap = u.state;
  const { fromQ, fromT } = undoCutoffs(snap);
  const newAnswer = s.answers.some(
    (a) =>
      a.at >= since &&
      a.questionIndex >= fromQ &&
      !snap.answers.some((b) => b.playerId === a.playerId && b.questionIndex === a.questionIndex && b.at === a.at && b.option === a.option),
  );
  const newVote = s.votes.some(
    (v) => v.at >= since && v.table >= fromT && !snap.votes.some((w) => w.playerId === v.playerId && w.table === v.table && w.stage === v.stage),
  );
  const newDecision = s.finalDecisions.some((d) => d.at >= since && !snap.finalDecisions.some((e) => e.playerId === d.playerId));
  const newPick = s.juryPicks.some(
    (j) => j.updatedAt >= since && !snap.juryPicks.some((k) => k.juryPlayerId === j.juryPlayerId && k.updatedAt === j.updatedAt),
  );
  const newConfirm = s.players.some(
    (p) =>
      p.roleConfirmedAt != null &&
      p.roleConfirmedAt >= since &&
      snap.players.find((q) => q.id === p.id)?.roleConfirmedAt !== p.roleConfirmedAt,
  );
  const snapGuesses = snap.tiebreak?.guesses ?? [];
  const newGuess = (s.tiebreak?.guesses ?? []).some(
    (g) => g.at >= since && !snapGuesses.some((h) => h.playerId === g.playerId && h.at === g.at && h.value === g.value),
  );
  const snapPicks = snap.splitSteal?.picks ?? [];
  const newChoice = (s.splitSteal?.picks ?? []).some(
    (c) => c.at >= since && !snapPicks.some((d) => d.playerId === c.playerId && d.at === c.at && d.choice === c.choice),
  );
  const snapPredictions = snap.juryPredictions ?? [];
  const newPrediction = (s.juryPredictions ?? []).some(
    (p) => p.at >= since && !snapPredictions.some((q) => q.juryPlayerId === p.juryPlayerId && q.table === p.table && q.at === p.at && q.target === p.target),
  );
  const newSuccessor = ph.phase === 'TABLE_SUCCESSOR' && namings(s, ph.table!).some((tt) => tt.successor.chosenId != null);
  return !(newSuccessor || newAnswer || newVote || newDecision || newPick || newConfirm || newGuess || newChoice || newPrediction);
}

function restoreUndo(cur: GameState, now: Ms, ctx: EngineCtx): GameState {
  const u = cur.undo!;
  const r = clone(u.state) as GameState;
  r.log = cur.log;
  r.joinRequests = cur.joinRequests;
  r.coachDismissed = cur.coachDismissed;
  r.undo = null;
  r.settings = cur.settings;
  r.rulesTemplate = cur.rulesTemplate;
  r.screenLastSeenAt = cur.screenLastSeenAt;
  r.questionPool = cur.questionPool;
  r.playQuestions = cur.playQuestions;
  const { fromQ, fromT } = undoCutoffs(u.state);
  r.answers = cur.answers.filter((a) => a.questionIndex < fromQ).concat(r.answers);
  r.votes = cur.votes.filter((v) => v.table < fromT).concat(r.votes);
  r.rev = cur.rev;
  r.version = cur.version;
  r.logSeq = cur.logSeq;
  r.updatedAt = cur.updatedAt;
  for (const p of r.players) {
    const c = cur.players.find((x) => x.id === p.id);
    if (!c) continue;
    p.name = c.name;
    p.token = c.token;
    p.activeDeviceId = c.activeDeviceId;
    p.lastSeenAt = c.lastSeenAt;
    p.joinedAt = c.joinedAt;
    p.briefingOpenedAt = c.briefingOpenedAt;
    if (c.autoPlay !== undefined) p.autoPlay = c.autoPlay;
    if (c.status === 'removed') {
      p.status = 'removed';
      p.removedAt = c.removedAt;
    }
  }
  for (const c of cur.players) if (!r.players.some((p) => p.id === c.id)) r.players.push(c);
  // Players removed since the snapshot stay out of the jury.
  const removed = new Set(r.players.filter((p) => p.status === 'removed').map((p) => p.id));
  r.juryPicks = r.juryPicks
    .filter((j) => !removed.has(j.juryPlayerId))
    .map((j) => ({ ...j, suspectIds: j.suspectIds.filter((id) => !removed.has(id)) }));
  const ph = r.phase!;
  if (ph.endsAt == null) {
    ph.startedAt = now;
    ph.pausedAt = null;
    ph.waitingForHost = false;
  } else {
    ph.startedAt = now;
    ph.endsAt = now + Math.max(u.remainingMs, 10_000);
    ph.durationMs = ph.endsAt - ph.startedAt;
    ph.pausedAt = now;
    ph.waitingForHost = false;
  }
  addLog(r, now, 'undo', ctx.actor, { toPhase: ph.phase, seq: ph.seq });
  return r;
}

// ---------------------------------------------------------------------------
// Host actions
// ---------------------------------------------------------------------------

function requireTimed(s: GameState): void {
  if (s.status !== 'in_game' || !s.phase || s.phase.endsAt == null) bail('wrong_phase', 'There is no running timer');
}

/** Engine options a route may pass: question sets it resolved, and (house) the blind-draw history. */
export type HostActionOpts = { questionSets?: Record<string, QuestionSet> } & HouseStartOpts;

const TEAMS_ONLY = new Set([
  'publish', 'unpublish', 'redraw_roles', 'appoint_replacement_traitor', 'set_team_count', 'update_team', 'shuffle_teams',
  'move_player', 'load_question_set', 'import_questions', 'upsert_question', 'delete_question', 'set_slot', 'move_slot',
  'auto_fill_slots', 'set_tiebreak_question', 'pick_tiebreak_question', 'set_tie_mode',
]);

function start(s: GameState, force: boolean, ctx: EngineCtx, opts?: HostActionOpts): void {
  if (s.status !== 'lobby') bail('wrong_status', 'Open the lobby first');
  if (isHouse(s)) {
    prepareHouseStart(s, force, ctx, opts, buildPlayQuestions);
    addLog(s, ctx.now, 'start', ctx.actor, { force });
    advance(s, ctx.now, ctx.actor);
    return;
  }
  const check = startCheck(s);
  if (!check.ok) bail('validation', check.problems.join(' '));
  const missing = s.players.filter((p) => p.status === 'active' && p.joinedAt == null);
  if (missing.length > 0 && !force) {
    bail('confirm_required', `Not joined yet: ${listText(missing.map((p) => p.name))}. Start anyway? They stay in the game and can still join from their link.`);
  }
  if (rolesAtStart(s)) {
    // Eyes down (MODIFICATIONS 4): draw now, among the players who are here.
    applyDraw(s, ctx);
    if (s.publish) s.publish.rolesDrawnAt = ctx.now;
  }
  addLog(s, ctx.now, 'start', ctx.actor, { force, missing: missing.length });
  advance(s, ctx.now, ctx.actor);
}

function hostDispatch(
  s: GameState,
  action: HostAction,
  ctx: EngineCtx,
  opts?: HostActionOpts,
): GameState {
  const now = ctx.now;
  if (isHouse(s) && TEAMS_ONLY.has(action.type)) bail('not_allowed', 'That is not part of a house party');
  switch (action.type) {
    case 'rename_session': {
      const max = isHouse(s) ? HOUSE_NAME_MAX : 60;
      if (typeof action.name !== 'string' || action.name.trim().length < 1 || action.name.trim().length > max) {
        bail('validation', `${isHouse(s) ? 'Party' : 'Session'} names must be 1 to ${max} characters`);
      }
      if (isHouse(s) && s.status !== 'setup' && s.status !== 'lobby') bail('wrong_status', 'The party name is fixed once the game starts');
      s.name = action.name.trim();
      addLog(s, now, 'rename_session', ctx.actor, { name: s.name });
      return s;
    }
    case 'set_roster':
      setRoster(s, action.names, ctx);
      return s;
    case 'add_player':
      addPlayer(s, action.name, action.teamId, ctx);
      return s;
    case 'rename_player':
      renamePlayer(s, action.playerId, action.name, ctx);
      return s;
    case 'remove_player':
      removePlayer(s, action.playerId, ctx);
      return s;
    case 'set_team_count':
      setTeamCount(s, action.teamCount, ctx);
      return s;
    case 'update_team':
      updateTeam(s, action.teamId, action.name, action.colour, ctx);
      return s;
    case 'shuffle_teams':
      shuffleTeams(s, ctx);
      return s;
    case 'move_player':
      movePlayer(s, action.playerId, action.teamId, ctx);
      return s;
    case 'update_settings':
      updateSettings(s, action.patch, ctx);
      return s;
    case 'set_rules_template':
      setRulesTemplate(s, action.template, ctx);
      return s;
    case 'load_question_set':
      loadQuestionSet(s, action.setId, action.mode, ctx, opts?.questionSets, STARTER_SET);
      return s;
    case 'import_questions':
      importQuestions(s, action.text, action.mode, ctx);
      return s;
    case 'upsert_question':
      upsertQuestion(s, action.question, ctx);
      return s;
    case 'delete_question':
      deleteQuestion(s, action.questionId, ctx);
      return s;
    case 'set_slot':
      setSlot(s, action.slot, action.questionId, ctx);
      return s;
    case 'move_slot':
      moveSlot(s, action.from, action.to, ctx);
      return s;
    case 'auto_fill_slots':
      autoFillSlots(s, ctx, { usage: opts?.questionUsage, fresh: action.fresh === true });
      return s;
    case 'publish':
      publish(s, ctx);
      return s;
    case 'unpublish':
      unpublish(s, ctx);
      return s;
    case 'redraw_roles':
      redrawRoles(s, ctx);
      return s;
    case 'appoint_replacement_traitor':
      appointReplacement(s, action.playerId, ctx);
      return s;
    case 'open_lobby':
      openLobby(s, ctx);
      return s;
    case 'start':
      start(s, action.force === true, ctx, opts);
      return s;
    case 'set_house_source':
      setHouseSource(s, action, ctx, opts?.questionSets);
      return s;
    case 'set_host_pin':
      setHostPin(s, action.pin, ctx);
      return s;
    case 'next': {
      if (s.status === 'lobby' && s.phase?.phase === 'LOBBY') {
        start(s, false, ctx, opts);
        return s;
      }
      if (s.status !== 'in_game' || !s.phase) bail('wrong_status', 'The game is not running');
      if (s.phase.phase === 'ENDED') bail('wrong_phase', 'The game is over');
      addLog(s, now, 'next', ctx.actor, {});
      advance(s, now, ctx.actor);
      return s;
    }
    case 'close_answers':
      if (s.status !== 'in_game') bail('wrong_status', 'The game is not running');
      closeAnswers(s, now, ctx.actor);
      addLog(s, now, 'close_answers', ctx.actor, {});
      return s;
    case 'end_now': {
      requireTimed(s);
      const ph = s.phase!;
      ph.pausedAt = null;
      ph.waitingForHost = false;
      ph.endsAt = now;
      addLog(s, now, 'end_now', ctx.actor, {});
      runTick(s, now, ctx.rng, true);
      return s;
    }
    case 'pause': {
      requireTimed(s);
      const ph = s.phase!;
      if (ph.pausedAt != null) bail('wrong_phase', 'Already paused');
      if (ph.waitingForHost) bail('wrong_phase', 'The timer has already run out');
      ph.pausedAt = now;
      addLog(s, now, 'pause', ctx.actor, {});
      return s;
    }
    case 'resume': {
      const ph = s.phase;
      if (s.status !== 'in_game' || !ph || ph.pausedAt == null) bail('wrong_phase', 'Not paused');
      // Re-base the step on resume: it runs again from now with the time it had left.
      ph.endsAt = (ph.endsAt ?? now) + (now - ph.pausedAt);
      ph.startedAt = now;
      ph.durationMs = ph.endsAt - now;
      ph.pausedAt = null;
      addLog(s, now, 'resume', ctx.actor, {});
      return s;
    }
    case 'add_time': {
      requireTimed(s);
      const secs = action.seconds ?? 15;
      if (typeof secs !== 'number' || !Number.isInteger(secs) || secs < 1 || secs > 300) bail('validation', 'Add 1 to 300 seconds');
      const ph = s.phase!;
      const ms = secs * 1000;
      if (ph.waitingForHost) {
        ph.startedAt = now;
        ph.durationMs = ms;
        ph.endsAt = now + ms;
        ph.waitingForHost = false;
      } else {
        ph.endsAt = ph.endsAt! + ms;
        ph.durationMs = (ph.durationMs ?? 0) + ms;
      }
      addLog(s, now, 'add_time', ctx.actor, { seconds: secs });
      return s;
    }
    case 'undo': {
      const us = undoStatus(s);
      if (!us.ok) bail('wrong_phase', us.reason ?? 'Nothing to undo');
      return restoreUndo(s, now, ctx);
    }
    case 'approve_rejoin':
    case 'reject_rejoin': {
      const req = s.joinRequests.find((j) => j.id === action.requestId);
      if (!req) bail('not_found', 'No such request');
      if (req.status !== 'pending') bail('validation', 'That request has already been answered');
      req.decidedAt = now;
      if (action.type === 'reject_rejoin') {
        req.status = 'rejected';
      } else {
        const p = playerById(s, req.playerId);
        if (!p || p.status === 'removed') bail('not_allowed', 'That player has been removed');
        req.status = 'approved';
        p.activeDeviceId = req.deviceId;
        rememberDevice(s, req.deviceId);
        p.joinedAt = p.joinedAt ?? now;
      }
      addLog(s, now, action.type, ctx.actor, { requestId: req.id, playerId: req.playerId });
      return s;
    }
    case 'apply_coach_fix': {
      const fix = computeFix(s, now);
      if (!fix || fix.id !== action.fixId) bail('validation', 'The timing changed, try again');
      s.settings = { ...s.settings, ...fix.changes };
      addLog(s, now, 'apply_coach_fix', ctx.actor, { fixId: fix.id });
      return s;
    }
    case 'dismiss_coach_message': {
      if (typeof action.messageId !== 'string' || action.messageId === '') bail('validation', 'messageId missing');
      if (!s.coachDismissed.includes(action.messageId)) s.coachDismissed.push(action.messageId);
      return s;
    }
    case 'set_auto_play': {
      if (!s.isRehearsal) bail('not_allowed', 'Only rehearsal players can play by themselves');
      if (typeof action.on !== 'boolean') bail('validation', 'on must be true or false');
      let targets = s.players.filter((p) => p.isBot);
      if (action.playerId != null) {
        const p = playerById(s, action.playerId);
        if (!p) bail('not_found', 'No such player');
        if (!p.isBot) bail('validation', `${p.name} is not a simulated player`);
        targets = [p];
      }
      for (const p of targets) p.autoPlay = action.on;
      addLog(s, now, 'set_auto_play', ctx.actor, { playerId: action.playerId ?? null, on: action.on, count: targets.length });
      return s;
    }
    case 'set_tiebreak_question': {
      if (s.status !== 'setup') bail('wrong_status', 'The tie-break question is locked once the briefings are published');
      const q = action.question;
      if (q === null) {
        s.tiebreakQuestion = null;
      } else {
        if (q == null || typeof q !== 'object') bail('bad_request', 'question missing');
        if (typeof q.text !== 'string' || q.text.trim() === '' || q.text.trim().length > 200) bail('validation', 'The question needs 1 to 200 characters');
        if (typeof q.answer !== 'number' || !Number.isFinite(q.answer) || Math.abs(q.answer) > 1e12) bail('validation', 'The answer must be a number');
        if (q.unit != null && (typeof q.unit !== 'string' || q.unit.length > 20)) bail('validation', 'The unit must be 20 characters at most');
        if (q.funFact != null && (typeof q.funFact !== 'string' || q.funFact.length > 200)) bail('validation', 'The fun fact must be 200 characters at most');
        s.tiebreakQuestion = {
          id: s.tiebreakQuestion?.id.startsWith('tbc_') ? s.tiebreakQuestion.id : ctx.newId('tbc'),
          text: q.text.trim(),
          answer: q.answer,
          ...(q.unit && q.unit.trim() ? { unit: q.unit.trim() } : {}),
          ...(q.funFact && q.funFact.trim() ? { funFact: q.funFact.trim() } : {}),
        };
      }
      addLog(s, now, 'set_tiebreak_question', ctx.actor, { cleared: q === null });
      return s;
    }
    case 'set_tie_mode': {
      if (action.mode !== 'split_steal' && action.mode !== 'number') bail('validation', 'mode must be split_steal or number');
      assertTieModeChangeable(s);
      s.settings = { ...s.settings, tieMode: action.mode };
      addLog(s, now, 'set_tie_mode', ctx.actor, { mode: action.mode });
      return s;
    }
    case 'pick_tiebreak_question': {
      if (s.status !== 'setup') bail('wrong_status', 'The tie-break question is locked once the briefings are published');
      const q = action.questionId != null ? bankQuestion(action.questionId) : pickBankQuestion(ctx.rng, s);
      if (!q) bail('not_found', 'No such tie-break question');
      if (overlapsSession(s, q)) bail('validation', `The answer ${q.answer} appears in one of this session's questions; pick another`);
      s.tiebreakQuestion = q;
      addLog(s, now, 'pick_tiebreak_question', ctx.actor, { questionId: q.id });
      return s;
    }
    case 'apply_quick_timings': {
      if (!s.isRehearsal) bail('not_allowed', 'Quick timings are for rehearsals');
      if (s.status === 'in_game' || s.status === 'ended') bail('wrong_status', 'Quick timings must be set before the start');
      const settings = { ...s.settings, ...QUICK_REHEARSAL_SETTINGS };
      // The target scales with the timers so the coach does not report a quick run as off schedule.
      settings.targetRunMinutes = Math.max(5, Math.ceil(nominalRunSeconds(s, settings) / 60));
      s.settings = settings;
      addLog(s, now, 'apply_quick_timings', ctx.actor, { targetRunMinutes: settings.targetRunMinutes });
      return s;
    }
    default:
      return bail('bad_request', 'Unknown action');
  }
}

export function applyHostAction(
  state: GameState,
  action: HostAction,
  ctx: EngineCtx,
  opts?: HostActionOpts,
): EngineResult {
  if (action == null || typeof action !== 'object' || typeof (action as { type?: unknown }).type !== 'string') {
    return fail('bad_request', 'Missing action');
  }
  return guard(() => {
    const s = hostDispatch(clone(state), action, ctx, opts);
    bump(s, ctx.now);
    return s;
  });
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

export function applyPlayerAction(
  state: GameState,
  playerId: string,
  deviceId: string | null,
  action: PlayerAction,
  ctx: EngineCtx,
): EngineResult {
  if (action == null || typeof action !== 'object') return fail('bad_request', 'Missing action');
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return fail('not_found', 'No such player');
  if (p.activeDeviceId != null && deviceId !== p.activeDeviceId) return fail('moved', 'This player is now on another device');
  // Same rules as the inputs path (validateInput + applyInputs), in one step.
  return applyOne(state, playerId, action, ctx.now, deviceId);
}

// ---------------------------------------------------------------------------
// Devices, rejoin, presence
// ---------------------------------------------------------------------------

export function claimDevice(state: GameState, playerId: string, deviceId: string, ctx: EngineCtx): EngineResult {
  return guard(() => {
    if (typeof deviceId !== 'string' || deviceId === '' || deviceId.length > 200) bail('bad_request', 'deviceId missing');
    const s = clone(state);
    const p = playerById(s, playerId);
    if (!p) bail('not_found', 'No such player');
    p.activeDeviceId = deviceId;
    rememberDevice(s, deviceId);
    p.joinedAt = p.joinedAt ?? ctx.now;
    p.lastSeenAt = ctx.now;
    if (s.status === 'published') p.briefingOpenedAt = p.briefingOpenedAt ?? ctx.now;
    addLog(s, ctx.now, 'claim', `player:${p.id}`, { playerId: p.id });
    bump(s, ctx.now);
    return s;
  });
}

export function createJoinRequest(
  state: GameState,
  playerId: string,
  deviceId: string,
  ctx: EngineCtx,
  deviceLabel: string | null = null,
): { result: EngineResult; requestId?: string; secret?: string } {
  let requestId: string | undefined;
  let secret: string | undefined;
  const result = guard(() => {
    if (!['published', 'lobby', 'in_game'].includes(state.status)) bail('wrong_status', 'This game is not open for joining');
    if (typeof deviceId !== 'string' || deviceId === '' || deviceId.length > 200) bail('bad_request', 'deviceId missing');
    const s = clone(state);
    const p = playerById(s, playerId);
    if (!p) bail('not_found', 'No such player');
    if (p.status === 'removed') bail('not_allowed', 'That player has been removed');
    const expire = (list: typeof s.joinRequests, keep: number) => {
      for (const j of list.slice(0, Math.max(0, list.length - keep))) {
        j.status = 'expired';
        j.decidedAt = ctx.now;
      }
    };
    const pendingNow = () => s.joinRequests.filter((j) => j.status === 'pending');
    // One pending request per device; up to 3 per player (the host chooses); 20 per session.
    expire(pendingNow().filter((j) => j.deviceId === deviceId), 0);
    expire(pendingNow().filter((j) => j.playerId === playerId), MAX_PENDING_PER_PLAYER - 1);
    expire(pendingNow(), MAX_PENDING_PER_SESSION - 1);
    const label = typeof deviceLabel === 'string' && deviceLabel.trim() !== '' ? deviceLabel.trim().slice(0, 80) : null;
    const seenBefore = (s.knownDeviceIds ?? []).includes(deviceId) || s.players.some((x) => x.activeDeviceId === deviceId);
    requestId = ctx.newId('j');
    secret = ctx.newToken();
    s.joinRequests.push({
      id: requestId,
      secret,
      playerId,
      deviceId,
      createdAt: ctx.now,
      status: 'pending',
      decidedAt: null,
      deviceLabel: label,
      seenBefore,
    });
    addLog(s, ctx.now, 'join_request', 'system', { playerId, requestId });
    bump(s, ctx.now);
    return s;
  });
  return result.ok ? { result, requestId, secret } : { result };
}

/** Presence write (no rev bump). Also records the first briefing open while published. */
export function touchPlayer(state: GameState, playerId: string, now: Ms): GameState | null {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return null;
  const stale = p.lastSeenAt == null || now - p.lastSeenAt > PRESENCE_WRITE_MS;
  const brief = state.status === 'published' && p.briefingOpenedAt == null;
  if (!stale && !brief) return null;
  const s = clone(state);
  const q = s.players.find((x) => x.id === playerId)!;
  if (stale) q.lastSeenAt = now;
  if (brief) q.briefingOpenedAt = now;
  return s;
}

export function touchScreen(state: GameState, now: Ms): GameState | null {
  if (state.screenLastSeenAt != null && now - state.screenLastSeenAt <= PRESENCE_WRITE_MS) return null;
  const s = clone(state);
  s.screenLastSeenAt = now;
  return s;
}
