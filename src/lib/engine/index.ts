/** Public engine API (TECH_SPEC section 6). Pure: no I/O, no clock, no Math.random. */
import type { GameState, SessionSummary } from '@/lib/types';
import { originLine } from './origins';

export { createSession, createRehearsal, createHouseRehearsal, duplicateSession } from './create';
export { buildReplay, markReplayed, replayLink, replayProblem } from './replay';
export {
  houseEnter,
  houseStartCheck,
  blindDraw,
  sealedProblems,
  sealedSetId,
  normSealedCode,
  validHostPin,
  HOST_PIN_LENGTH,
  SEALED_CODE_ALPHABET,
  SEALED_CODE_LENGTH,
} from './house';
export type { HouseStartOpts, HouseEnterOutcome } from './house';
export type { HostActionOpts } from './actions';
export {
  applyHostAction,
  applyPlayerAction,
  claimDevice,
  createJoinRequest,
  touchPlayer,
  touchScreen,
  canUndo,
  undoStatus,
} from './actions';
export { validateInput, applyInputs, inputSlot } from './inputs';
export { tick } from './tick';
export { originsOf, originLine, withCreatorOrigin, withHostOrigin, MAX_HOST_ORIGINS } from './origins';
export { playerView } from './views/player';
export { screenView } from './views/screen';
export { hostView } from './views/host';
export { coach } from './coach';
export { sayThis } from './coach/sayThis';
export { projectRun } from './coach/projection';
export { resultsCsv } from './csv';
export { describeNext } from './phases';
export { parseQuestionRows } from './questionsParse';
export { publishCheck, startCheck, effectiveTraitorCount, effectiveTeamCount } from './setup';
export { DEFAULT_SETTINGS, QUICK_REHEARSAL_SETTINGS } from './defaults';
export { nominalRunSeconds } from './coach/projection';
export { mulberry32, hash01 } from './rng';

export function summarize(state: GameState): SessionSummary {
  return {
    id: state.id,
    name: state.name,
    status: state.status,
    phase: state.phase ? state.phase.phase : null,
    mode: state.settings.mode ?? 'teams',
    playerCount: state.players.filter((p) => p.status !== 'removed').length,
    isRehearsal: state.isRehearsal,
    joinCode: state.joinCode,
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
    createdFrom: state.origins?.creator ? originLine(state.origins.creator) : null,
  };
}
