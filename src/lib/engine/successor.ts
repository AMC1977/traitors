/**
 * The successor (SPEC section 3): a traitor banished at round table 1 or 2 secretly names a living
 * member of their own team, who becomes a traitor from the next round. In a house party only the last
 * traitor at the table does: if every one were replaced, a table with two could never be cleared.
 */
import type { Actor, GameState, Ms, Player, SuccessorRecord, TableNo, TeamTable } from '@/lib/types';
import { addLog, isHouse, livingMembers, playerById, voteFloor } from './util';
import { tableRecord } from './votes';
import { draw } from './rng';

export function successorOptions(s: GameState, teamId: string): Player[] {
  return livingMembers(s, teamId);
}

/** Opens the step for each traitor banished at table t whose team can still vote later. True if any. */
export function openSuccessors(s: GameState, t: TableNo): boolean {
  if (t >= 3) return false;
  let any = false;
  for (const tt of tableRecord(s, t)?.teams ?? []) {
    if (tt.outcome?.kind !== 'banish') continue;
    const p = playerById(s, tt.outcome.playerId);
    if (p?.status !== 'banished' || p.role !== 'traitor') continue;
    // Below the vote floor this team never votes again, so a new traitor could not be caught.
    if (livingMembers(s, tt.teamId).length < voteFloor(s)) continue;
    if (isHouse(s) && livingMembers(s, tt.teamId).some((x) => x.role === 'traitor')) continue;
    tt.successor = { byId: p.id, chosenId: null, chosenAt: null, playerId: null, auto: false, effective: false };
    any = true;
  }
  return any;
}

export type Naming = TeamTable & { successor: SuccessorRecord };

/** Teams whose banished traitor gets to name a successor at table t. */
export function namings(s: GameState, t: TableNo): Naming[] {
  return (tableRecord(s, t)?.teams ?? []).filter((tt): tt is Naming => tt.successor != null);
}

/** Closes the step: the named player (or a random one) becomes a traitor. */
export function resolveSuccessors(s: GameState, t: TableNo, at: Ms, actor: Actor): void {
  for (const tt of namings(s, t)) {
    const rec = tt.successor;
    if (rec.playerId != null) continue;
    const options = successorOptions(s, tt.teamId);
    if (options.length === 0) continue;
    const chosen = options.find((p) => p.id === rec.chosenId);
    const p = chosen ?? draw(`${s.botSeed}:successor:${t}:${tt.teamId}`, options);
    rec.playerId = p.id;
    rec.auto = !chosen;
    // Naming a player who is already a traitor changes nothing, and nobody is told.
    rec.effective = p.role !== 'traitor';
    if (rec.effective) {
      p.role = 'traitor';
      p.recruitedAt = at;
      p.successorOf = rec.byId;
    }
    addLog(s, at, 'successor', actor, { playerId: p.id, by: rec.byId, table: t, auto: rec.auto, effective: rec.effective });
  }
}

/** Successors named so far. Public: the big screen says so each time, never who. */
export function successorsNamed(s: GameState): number {
  return s.tables.reduce((n, rec) => n + rec.teams.filter((tt) => tt.successor?.playerId != null).length, 0);
}
