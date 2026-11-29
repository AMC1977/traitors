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
import { advance, undoCutoffs } from './phases';
import { recordAnswer, recordConfirm, recordDecision, recordJuryPicks, recordSplitStealChoice, recordTiebreakGuess, recordVote } from './playerActions';
import { bankQuestion, pickBankQuestion } from './tiebreak';
import { appointReplacement, openLobby, publish, redrawRoles, unpublish } from './publish';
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
import { addLog, bail, bump, clone, EngineError, fail, listText, ok, playerById } from './util';

const MAX_PENDING_PER_PLAYER = 3;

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

/** True when an action in the current phase is not part of the undo snapshot. */
export function canUndo(s: GameState): boolean {
  const u = s.undo;
  const ph = s.phase;
  if (!u || !ph || s.status !== 'in_game' || ph.phase === 'ENDED') return false;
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
  return !(newAnswer || newVote || newDecision || newPick || newConfirm || newGuess || newChoice);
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

function start(s: GameState, force: boolean, ctx: EngineCtx): void {
  if (s.status !== 'lobby') bail('wrong_status', 'Open the lobby first');
  const check = startCheck(s);
  if (!check.ok) bail('validation', check.problems.join(' '));
  const missing = s.players.filter((p) => p.status === 'active' && p.joinedAt == null);
  if (missing.length > 0 && !force) {
    bail('confirm_required', `Not joined yet: ${listText(missing.map((p) => p.name))}. Start without them?`);
  }
  addLog(s, ctx.now, 'start', ctx.actor, { force, missing: missing.length });
  advance(s, ctx.now, ctx.actor);
}

function hostDispatch(
  s: GameState,
  action: HostAction,
  ctx: EngineCtx,
  opts?: { questionSets?: Record<string, QuestionSet> },
): GameState {
  const now = ctx.now;
  switch (action.type) {
    case 'rename_session': {
      if (typeof action.name !== 'string' || action.name.trim().length < 1 || action.name.trim().length > 60) {
        bail('validation', 'Session names must be 1 to 60 characters');
      }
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
      autoFillSlots(s, ctx);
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
      start(s, action.force === true, ctx);
      return s;
    case 'next': {
      if (s.status === 'lobby' && s.phase?.phase === 'LOBBY') {
        start(s, false, ctx);
        return s;
      }
      if (s.status !== 'in_game' || !s.phase) bail('wrong_status', 'The game is not running');
      if (s.phase.phase === 'ENDED') bail('wrong_phase', 'The game is over');
      addLog(s, now, 'next', ctx.actor, {});
      advance(s, now, ctx.actor);
      return s;
    }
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
      if (!canUndo(s)) bail('wrong_phase', 'Nothing to undo: actions have already arrived in this phase');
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
      const q = action.questionId != null ? bankQuestion(action.questionId) : pickBankQuestion(ctx.rng);
      if (!q) bail('not_found', 'No such tie-break question');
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
  opts?: { questionSets?: Record<string, QuestionSet> },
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
  return guard(() => {
    const s = clone(state);
    const p = playerById(s, playerId);
    if (!p) bail('not_found', 'No such player');
    if (p.activeDeviceId != null && deviceId !== p.activeDeviceId) bail('moved', 'This player is now on another device');
    if (p.status === 'removed') bail('not_allowed', 'You have been removed from the game');
    const actor = `player:${p.id}` as const;
    // A simulated player's own phone took over: the bot must never overwrite a human choice.
    if (p.isBot && p.autoPlay !== false) {
      p.autoPlay = false;
      addLog(s, ctx.now, 'auto_play_off', actor, { playerId: p.id });
    }
    switch (action.type) {
      case 'confirm_role':
        recordConfirm(s, p, ctx.now, actor);
        break;
      case 'answer':
        recordAnswer(s, p, action.questionIndex, action.option, ctx.now, actor);
        break;
      case 'vote':
        recordVote(s, p, action.table, action.stage, action.target, ctx.now, actor);
        break;
      case 'final_decision':
        recordDecision(s, p, action.choice, ctx.now, actor);
        break;
      case 'jury_picks':
        recordJuryPicks(s, p, action.suspectIds, ctx.now, actor);
        break;
      case 'tiebreak_guess':
        recordTiebreakGuess(s, p, action.value, ctx.now, actor);
        break;
      case 'split_steal_choice':
        recordSplitStealChoice(s, p, action.choice, ctx.now, actor);
        break;
      default:
        bail('bad_request', 'Unknown action');
    }
    bump(s, ctx.now);
    return s;
  });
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
    // Keep earlier pending requests for the host to choose from; at most 3 per player.
    const pending = s.joinRequests.filter((j) => j.playerId === playerId && j.status === 'pending');
    for (const j of pending.slice(0, Math.max(0, pending.length - (MAX_PENDING_PER_PLAYER - 1)))) {
      j.status = 'rejected';
      j.decidedAt = ctx.now;
    }
    requestId = ctx.newId('j');
    secret = ctx.newToken();
    s.joinRequests.push({ id: requestId, secret, playerId, deviceId, createdAt: ctx.now, status: 'pending', decidedAt: null });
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
