import type { GameState, TableNo, VoteStage } from '@/lib/types';
import { NOBODY, OPTION_LETTERS, SLOT_COUNT } from '@/lib/types';

function field(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const yesNo = (b: boolean) => (b ? 'yes' : 'no');

/** RFC 4180 results export, CRLF line ends, UTF-8 BOM. */
export function resultsCsv(state: GameState): string {
  const qCols = Array.from({ length: SLOT_COUNT }, (_, i) => `q${i + 1}`);
  const okCols = qCols.map((c) => `${c}_ok`);
  const header = [
    'player_id', 'name', 'team', 'role', 'final_status', 'banished_table', 'added_late', 'replacement_traitor',
    ...qCols, ...okCols, 'correct_total',
    't1_vote', 't1_revote', 't2_vote', 't2_revote', 't3_decision', 't3_vote', 't3_revote',
    'jury_picks', 'jury_correct', 'holds', 'rank', 'winner', 'best_detective',
    'tiebreak_question', 'tiebreak_answer', 'tiebreak_guess', 'tiebreak_party_guess', 'won_by_tiebreak',
    'showdown_party', 'showdown_choice', 'showdown_decision', 'showdown_payout', 'decided_by',
    'successor_of', 'votes_cast_by_game',
  ];
  const ss = state.splitSteal ?? null;
  const tb = state.tiebreak ?? null;
  const tbResolved = tb != null && tb.results != null;
  const nameOf = (id: string) => (id === NOBODY ? 'nobody' : state.players.find((p) => p.id === id)?.name ?? id);
  const teamIndex = (id: string) => state.teams.findIndex((t) => t.id === id);
  const players = state.players
    .slice()
    .sort((a, b) => teamIndex(a.teamId) - teamIndex(b.teamId) || a.name.localeCompare(b.name));
  const fr = state.finalResults;
  const tiebreakCols = (playerId: string): (string | number)[] => {
    if (!tb) return ['', '', '', '', ''];
    const party = tb.parties.find((x) => x.memberIds.includes(playerId));
    const own = tb.guesses.find((g) => g.playerId === playerId);
    const partyGuess = party && tbResolved ? tb.results!.find((r) => r.key === party.key)?.guess ?? '' : '';
    const won = tbResolved && fr?.players.find((x) => x.playerId === playerId)?.won === true;
    return [tb.question.text, tb.question.answer, own ? own.value : '', partyGuess, yesNo(won)];
  };
  const showdownCols = (playerId: string): (string | number)[] => {
    const decidedBy = fr?.decidedBy ?? (fr?.decidedByTiebreak ? 'number' : '');
    if (!ss) return ['', '', '', '', decidedBy];
    const party = ss.parties.find((x) => x.memberIds.includes(playerId));
    const own = ss.picks.find((x) => x.playerId === playerId);
    const r = party ? ss.results?.find((x) => x.key === party.key) : undefined;
    return [party ? party.label : '', own ? own.choice : '', r ? r.decision : '', r ? r.payoutDisplay : '', decidedBy];
  };
  const rows = players.map((p) => {
    const answers = qCols.map((_, i) => state.answers.find((a) => a.playerId === p.id && a.questionIndex === i));
    const pq = state.playQuestions;
    const okFlags = answers.map((a, i) => (a ? (pq && a.option === pq[i].correctIndex ? 1 : 0) : ''));
    const vote = (t: TableNo, stage: VoteStage) => {
      const v = state.votes.find((x) => x.playerId === p.id && x.table === t && x.stage === stage);
      return v ? nameOf(v.target) : '';
    };
    const pick = state.juryPicks.find((j) => j.juryPlayerId === p.id);
    const juryCorrect = pick ? pick.suspectIds.filter((id) => state.players.find((x) => x.id === id)?.role === 'traitor' && state.players.find((x) => x.id === id)?.successorOf !== p.id).length : '';
    const res = fr?.players.find((x) => x.playerId === p.id);
    return [
      p.id,
      p.name,
      state.teams.find((t) => t.id === p.teamId)?.name ?? '',
      p.role ?? '',
      p.status,
      p.banishedAtTable ?? '',
      yesNo(p.addedLate),
      yesNo(p.replacementTraitor),
      ...answers.map((a) => (a ? OPTION_LETTERS[a.option] : '')),
      ...okFlags,
      okFlags.filter((x) => x === 1).length,
      vote(1, 'main'),
      vote(1, 'revote'),
      vote(2, 'main'),
      vote(2, 'revote'),
      state.finalDecisions.find((d) => d.playerId === p.id)?.choice ?? '',
      vote(3, 'main'),
      vote(3, 'revote'),
      pick ? pick.suspectIds.map(nameOf).join('; ') : '',
      juryCorrect,
      res ? res.display : 0,
      res?.rank ?? '',
      yesNo(res?.won ?? false),
      yesNo(fr?.detective.awarded === true && fr.detective.winnerId === p.id),
      ...tiebreakCols(p.id),
      ...showdownCols(p.id),
      p.successorOf ? nameOf(p.successorOf) : '',
      state.votes
        .filter((v) => v.playerId === p.id && v.byGame)
        .map((v) => `table ${v.table}${v.stage === 'revote' ? ' revote' : ''}`)
        .join('; '),
    ];
  });
  return '﻿' + [header, ...rows].map((r) => r.map(field).join(',')).join('\r\n') + '\r\n';
}
