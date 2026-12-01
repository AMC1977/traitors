import { describe, expect, it } from 'vitest';
import { NOBODY } from '@/lib/types';
import { Game } from './engine-helpers';

describe('round-table votes', () => {
  it('a tie triggers one revote between the tied options; a second tie banishes nobody', () => {
    const g = Game.start(8);
    const [a1, a2, a3, a4] = g.team(0);
    g.toPhase('TABLE_VOTE');
    expect(g.s.phase!.table).toBe(1);
    g.vote(a1, a2);
    g.vote(a2, a1);
    g.vote(a3, a2);
    g.vote(a4, a1);
    // Team B casts nothing: non-voters count as nobody.
    g.next();
    expect(g.phase).toBe('TABLE_REVOTE');
    const ta = g.teamTable(1, 0);
    expect(new Set(ta.revoteOptions)).toEqual(new Set([g.pid(a1), g.pid(a2)]));
    expect(g.teamTable(1, 1).outcome).toEqual({ kind: 'nobody', reason: 'most_votes' });
    expect(g.teamTable(1, 1).mainTally!.find((e) => e.target === NOBODY)!.votes).toBe(4);
    // Only the tied options are offered; nobody is not among them.
    const r = g.tryAct(a3, { type: 'vote', table: 1, stage: 'revote', target: NOBODY });
    expect(r.ok).toBe(false);
    // Team B is not revoting.
    const rb = g.tryAct(g.team(1)[0], { type: 'vote', table: 1, stage: 'revote', target: g.pid(a1) });
    expect(rb.ok ? null : rb.error).toBe('not_allowed');
    g.vote(a1, a2);
    g.vote(a2, a1);
    g.vote(a3, a1);
    g.vote(a4, a2);
    g.next();
    expect(g.phase).toBe('TABLE_REVEAL');
    expect(g.teamTable(1, 0).outcome).toEqual({ kind: 'nobody', reason: 'tie_after_revote' });
    // Nobody banished: reveal beats are INTRO + VOTES/NAME for each team.
    expect(g.s.phase!.tableBeats!.map((b) => b.kind)).toEqual(['INTRO', 'VOTES', 'NAME', 'VOTES', 'NAME']);
    g.toPhase('NEXT_UP');
    expect(g.s.players.every((p) => p.status === 'active')).toBe(true);
  });

  it('a revote winner is banished on the NAME beat and revealed on the ROLE beat', () => {
    const g = Game.start(8);
    const [a1, a2, a3, a4] = g.team(0);
    g.toPhase('TABLE_VOTE');
    g.vote(a1, a2);
    g.vote(a2, a1);
    g.vote(a3, a2);
    g.vote(a4, a1);
    g.next();
    g.vote(a1, a2);
    g.vote(a3, a2);
    g.next();
    expect(g.teamTable(1, 0).outcome).toEqual({ kind: 'banish', playerId: g.pid(a2) });
    const beats = g.s.phase!.tableBeats!.map((b) => b.kind);
    expect(beats).toEqual(['INTRO', 'VOTES', 'NAME', 'PAUSE', 'ROLE', 'VOTES', 'NAME']);
    g.next(); // VOTES
    expect(g.s.players.find((p) => p.name === a2)!.status).toBe('active');
    g.next(); // NAME
    expect(g.s.players.find((p) => p.name === a2)!.status).toBe('banished');
    expect(g.s.players.find((p) => p.name === a2)!.roleRevealedAt).toBeNull();
    g.next(); // PAUSE
    g.next(); // ROLE
    expect(g.s.players.find((p) => p.name === a2)!.roleRevealedAt).not.toBeNull();
  });

  it('rejects self votes, double votes, banished voters and unknown targets', () => {
    const g = Game.start(8);
    const [a1, a2] = g.team(0);
    const b1 = g.team(1)[0];
    g.toPhase('TABLE_VOTE');
    const self = g.tryAct(a1, { type: 'vote', table: 1, stage: 'main', target: g.pid(a1) });
    expect(self.ok ? null : self.error).toBe('not_allowed');
    const other = g.tryAct(a1, { type: 'vote', table: 1, stage: 'main', target: g.pid(b1) });
    expect(other.ok ? null : other.error).toBe('validation');
    g.vote(a1, a2);
    const twice = g.tryAct(a1, { type: 'vote', table: 1, stage: 'main', target: NOBODY });
    expect(twice.ok ? null : twice.error).toBe('validation');
    const wrongTable = g.tryAct(a2, { type: 'vote', table: 2, stage: 'main', target: NOBODY });
    expect(wrongTable.ok ? null : wrongTable.error).toBe('wrong_phase');
  });

  it('a team with two living players skips the round table', () => {
    const g = Game.start(8);
    const a = g.team(0);
    g.toPhase('QUESTION_DISCUSS', 1);
    g.host({ type: 'remove_player', playerId: g.pid(a[0]) });
    g.host({ type: 'remove_player', playerId: g.pid(a[1]) });
    g.toPhase('TABLE_DISCUSS');
    const ta = g.teamTable(1, 0);
    expect(ta.eligible).toBe(false);
    expect(ta.voting).toBe(false);
    expect(ta.skipReason).toBe('two_left');
    expect(g.teamTable(1, 1).eligible).toBe(true);
    g.next();
    expect(g.phase).toBe('TABLE_VOTE');
    const r = g.tryAct(a[2], { type: 'vote', table: 1, stage: 'main', target: g.pid(a[3]) });
    expect(r.ok ? null : r.error).toBe('not_allowed');
    g.next();
    expect(g.s.phase!.tableBeats!.filter((b) => b.teamId === g.s.teams[0].id)).toHaveLength(0);
  });

  it('when no team can vote, the table and its next-up card are skipped', () => {
    const g = Game.start(8);
    const a = g.team(0);
    const b = g.team(1);
    g.toPhase('QUESTION_DISCUSS', 1);
    for (const n of [a[0], a[1], b[0], b[1]]) g.host({ type: 'remove_player', playerId: g.pid(n) });
    g.toPhase('QUESTION_REVEAL', 3);
    g.next();
    expect(g.phase).toBe('NEXT_UP');
    expect(g.s.phase!.nextUp).toEqual({ kind: 'round', round: 2 });
    expect(g.s.tables.find((t) => t.table === 1)!.held).toBe(false);
  });

  it('final vote: majority banish runs a vote with no nobody option; a team choosing end sits out', () => {
    const g = Game.start(8);
    const a = g.team(0);
    const b = g.team(1);
    g.toPhase('FINAL_DECISION');
    g.act(a[0], { type: 'final_decision', choice: 'banish' });
    g.act(a[1], { type: 'final_decision', choice: 'banish' });
    g.act(a[2], { type: 'final_decision', choice: 'banish' });
    g.act(b[0], { type: 'final_decision', choice: 'banish' });
    g.act(b[1], { type: 'final_decision', choice: 'banish' });
    g.next();
    expect(g.phase).toBe('FINAL_DECISION_REVEAL');
    expect(g.teamTable(3, 0).finalChoice).toBe('banish');
    // 2 of 4 is not more than half.
    expect(g.teamTable(3, 1).finalChoice).toBe('end');
    expect(g.teamTable(3, 1).skipReason).toBe('chose_end');
    g.next();
    expect(g.phase).toBe('TABLE_VOTE');
    expect(g.teamTable(3, 0).options).not.toContain(NOBODY);
    // Everyone abstains: all tied at zero, revote among all; still tied -> nobody.
    g.next();
    expect(g.phase).toBe('TABLE_REVOTE');
    expect(g.teamTable(3, 0).revoteOptions).toHaveLength(4);
    g.next();
    expect(g.teamTable(3, 0).outcome).toEqual({ kind: 'nobody', reason: 'tie_after_revote' });
  });

  it('final vote: a clear top is banished', () => {
    const g = Game.start(8);
    const a = g.team(0);
    g.toPhase('FINAL_DECISION');
    a.slice(0, 3).forEach((n) => g.act(n, { type: 'final_decision', choice: 'banish' }));
    g.toPhase('TABLE_VOTE');
    g.vote(a[0], a[3]);
    g.vote(a[1], a[3]);
    g.next();
    expect(g.teamTable(3, 0).outcome).toEqual({ kind: 'banish', playerId: g.pid(a[3]) });
    g.toPhase('NEXT_UP');
    expect(g.s.players.find((p) => p.name === a[3])!.status).toBe('banished');
    expect(g.s.phase!.nextUp).toEqual({ kind: 'finale' });
  });
});
