/**
 * "Say this" lines for the host to read aloud. Built ONLY from the ScreenView,
 * so a line can never carry anything the room cannot already see.
 * Imports: types and pure string helpers only.
 */
import type { ScreenView } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import { formatNumber, joinNames, secondsText } from './text';

export function sayThis(screen: ScreenView): string[] {
  const teamName = (id: string | null) => screen.teams.find((t) => t.id === id)?.name ?? 'The team';
  const pot = (id: string) => screen.teams.find((t) => t.id === id)?.potDisplay ?? 0;
  const st = screen.stage;
  const lines: string[] = [];
  switch (st.type) {
    case 'notOpen':
      return [];
    case 'lobby':
      lines.push(`Scan the QR code or open your link. Code ${screen.joinCode}.`);
      lines.push('Pick your name, then wait for the game to start.');
      break;
    case 'briefing':
      lines.push('Welcome to The Traitors Quiz. Here is how it works.');
      for (const sec of st.rules.sections) {
        lines.push(`${sec.title}.`);
        for (const item of sec.items) lines.push(item);
      }
      break;
    case 'roles':
      lines.push(`Check your phone. Hold to see your role. Tell nobody. There are ${st.traitorCount} traitors.`);
      lines.push('Press "got it" when you have seen it.');
      break;
    case 'nextUp':
      if (st.target.kind === 'splitsteal') {
        lines.push('We have a tie for first place!');
        lines.push('Time for split or steal.');
      } else if (st.target.kind === 'tiebreak') {
        lines.push('We have a tie for first place!');
        lines.push('One tie-break question decides it. Closest guess wins.');
      } else {
        lines.push(`Next up: ${st.label}.`);
      }
      break;
    case 'question':
      if (st.stage === 'discuss') {
        lines.push(`Question ${st.number} for ${st.value} points: ${st.text}`);
        lines.push('Talk it over with your team. Answers open soon.');
      } else {
        const secs = screen.timer?.durationMs != null ? secondsText(screen.timer.durationMs) : 'a few seconds';
        lines.push(`Answer now. You have ${secs}.`);
        lines.push('Your answer is your own. You do not have to follow the team.');
      }
      break;
    case 'questionReveal': {
      lines.push(`The answer is ${OPTION_LETTERS[st.correctIndex]}, ${st.options[st.correctIndex]}.`);
      for (const t of st.teams) lines.push(`${teamName(t.teamId)} got ${t.correct} of ${t.living}.`);
      for (const t of st.teams) {
        if (t.correct === 1 && t.living >= 3) lines.push(`Somebody on ${teamName(t.teamId)} knew something.`);
      }
      if (st.funFact) lines.push(st.funFact);
      break;
    }
    case 'tableDiscuss': {
      if (st.table === 3) lines.push('The final vote. Each team will choose: end the game now, or banish once more.');
      else lines.push(`Round table ${st.table}. Talk it over: who do you trust?`);
      for (const t of st.teams) {
        if (t.eligible) lines.push(`${teamName(t.teamId)}'s pot is ${pot(t.teamId)}.`);
      }
      lines.push('Banishing costs you a scorer.');
      for (const t of st.teams) {
        if (!t.eligible) lines.push(`${teamName(t.teamId)} has two players left and sits out.`);
      }
      break;
    }
    case 'tableVote': {
      if (st.stage === 'main') {
        lines.push('Vote now. Your vote is secret.');
        for (const t of st.teams) {
          if (!t.voting && t.skipReason === 'two_left') lines.push(`${teamName(t.teamId)} sits out.`);
          if (!t.voting && t.skipReason === 'chose_end') lines.push(`${teamName(t.teamId)} chose to end the game and watches.`);
        }
      } else {
        const secs = screen.timer?.durationMs != null ? secondsText(screen.timer.durationMs, true) : 'short';
        for (const t of st.teams) {
          if (t.revoting) lines.push(`${teamName(t.teamId)} is tied. A ${secs} revote starts now.`);
        }
        lines.push('Only the tied names are on your phone. Your vote is secret.');
      }
      break;
    }
    case 'tableReveal': {
      const cur = st.teams.find((t) => t.teamId === st.currentTeamId);
      const name = teamName(st.currentTeamId);
      switch (st.beat) {
        case 'INTRO':
          lines.push('Time for the verdicts. One team at a time.');
          break;
        case 'VOTES': {
          lines.push(`${name}'s votes are in.`);
          if (cur && cur.tally.length) lines.push(cur.tally.map((e) => `${e.label} ${e.votes}`).join(', ') + '.');
          break;
        }
        case 'NAME':
          if (cur?.banishedName) lines.push(`${name} has banished ${cur.banishedName}.`);
          else lines.push(`${name} banishes nobody.`);
          break;
        case 'PAUSE':
          lines.push(cur?.banishedName ? `${cur.banishedName} was…` : 'And the role is…');
          break;
        case 'ROLE':
          if (cur?.banishedName && cur.role) {
            lines.push(`${cur.banishedName} was ${cur.role === 'traitor' ? 'a traitor' : 'faithful'}.`);
            lines.push(`${cur.banishedName}, welcome to the jury.`);
          } else {
            lines.push('Look at the big screen.');
          }
          break;
      }
      break;
    }
    case 'finalDecision':
      lines.push('Each team: end the game, or banish once more?');
      lines.push('Choose on your phone. More than half must choose banish.');
      break;
    case 'finalDecisionReveal':
      for (const t of st.teams) {
        const n = teamName(t.teamId);
        if (t.outcome === 'end') lines.push(`${n} ends the game.`);
        else if (t.outcome === 'banish') lines.push(`${n} will banish once more.`);
        else lines.push(`${n} sits out.`);
      }
      break;
    case 'finale': {
      const cur = st.teams.find((t) => t.teamId === st.currentTeamId);
      const name = teamName(st.currentTeamId);
      switch (st.beat) {
        case 'INTRO':
          lines.push('The finale. Every team in turn: is there a traitor among you?');
          break;
        case 'ASK':
          lines.push(`${name}: is there a traitor among you?`);
          break;
        case 'PAUSE':
          lines.push("Let's find out.");
          break;
        case 'VERDICT': {
          const names = cur?.traitorNames ?? [];
          if (names.length === 0) lines.push(`${name} is clean. No traitor survived.`);
          else if (names.length === 1) lines.push(`${names[0]} is a traitor.`);
          else lines.push(`${joinNames(names)} are traitors.`);
          break;
        }
        case 'POT': {
          const names = cur?.traitorNames ?? [];
          const p = cur?.potDisplay ?? 0;
          if (cur?.heldBy === 'team') lines.push(`${name} keeps its pot of ${p}.`);
          else if (cur?.heldBy === 'traitor') lines.push(`${names[0] ?? 'The traitor'} steals ${name}'s pot of ${p}.`);
          else lines.push(`${joinNames(names)} split ${name}'s pot of ${p}.`);
          break;
        }
        case 'LEADERBOARD':
          lines.push('The final leaderboard.');
          for (const e of st.leaderboard ?? []) lines.push(`${e.rank}. ${e.label}: ${e.display}.`);
          break;
        case 'WINNER':
          lines.push(...winnerLines(st.leaderboard ?? []));
          break;
        case 'DETECTIVE':
          lines.push(...detectiveLines(st.detective));
          break;
      }
      break;
    }
    case 'splitStealTalk': {
      const secs = screen.timer?.durationMs != null ? Math.round(screen.timer.durationMs / 1000) : 75;
      lines.push(
        `It's a tie. Between them they hold ${formatNumber(st.jackpot)} points. You have ${secs} seconds to convince each other. Then you choose, in secret: split or steal.`,
      );
      lines.push(`In the showdown: ${joinNames(st.parties.map((p) => p.label))}.`);
      break;
    }
    case 'splitStealChoose':
      lines.push('Choose now, in secret: split or steal.');
      lines.push('If everyone splits, you share. If one steals, they take it all. If more than one steals, the stealers get nothing.');
      break;
    case 'splitStealReveal': {
      const cur = st.parties.find((p) => p.key === st.currentPartyKey);
      if (st.beat === 'JACKPOT') {
        lines.push(`The jackpot is ${formatNumber(st.jackpot)} points. Let's see what you chose.`);
      } else if (st.beat === 'CHOICE' && cur && cur.decision) {
        lines.push(cur.decision === 'steal' ? `${cur.label} steals!` : `${cur.label} chooses to split.`);
      } else if (st.beat === 'OUTCOME') {
        if (st.outcome === 'all_split') lines.push(`Everyone split. ${joinNames(st.parties.map((p) => p.label))} share the win.`);
        else if (st.outcome === 'one_steals') lines.push(`${joinNames(st.winnerLabels ?? [])} takes the whole jackpot of ${formatNumber(st.jackpot)}!`);
        else if (st.outcome === 'splitter_takes') lines.push(`The stealers get nothing. ${joinNames(st.winnerLabels ?? [])} takes the jackpot.`);
        else if (st.outcome === 'all_steal') {
          lines.push('Everyone stole, so everyone gets nothing.');
          if (st.crownPassedTo && st.crownPassedTo.length === 1) lines.push(`The crown passes to ${st.crownPassedTo[0]}.`);
          else if (st.crownPassedTo && st.crownPassedTo.length > 1) lines.push(`The crown passes to ${joinNames(st.crownPassedTo)}, who are tied. A tie-break question decides it.`);
          else lines.push('Nobody wins this time.');
        }
      }
      break;
    }
    case 'tiebreakQuestion': {
      lines.push(`Tie-break question: ${st.text}${st.unit ? ` Answer in ${st.unit}.` : ''}`);
      const names = st.parties.map((p) => p.label);
      lines.push(`${joinNames(names)}: enter a number on your phone. The closest guess wins.`);
      if (st.parties.some((p) => p.kind === 'team')) lines.push("A team's guess is the middle of its members' numbers.");
      break;
    }
    case 'tiebreakReveal': {
      const unit = st.unit ? ` ${st.unit}` : '';
      if (st.beat === 'ANSWER') {
        lines.push(`The answer is ${formatNumber(st.answer)}${unit}.`);
        if (st.funFact) lines.push(st.funFact);
      } else if (st.beat === 'GUESS') {
        const p = st.parties.find((x) => x.key === st.currentPartyKey);
        if (p && p.guess != null) lines.push(`${p.label} guessed ${formatNumber(p.guess)}, ${formatNumber(p.distance)} away.`);
        else if (p) lines.push(`${p.label} did not guess.`);
      } else if (st.crownPassedTo && st.crownPassedTo.length > 0) {
        lines.push('Nobody guessed, so nobody in the tie wins.');
        if (st.crownPassedTo.length === 1) lines.push(`The crown passes to ${st.crownPassedTo[0]}.`);
        else lines.push(`The crown passes to ${joinNames(st.crownPassedTo)}, who are tied. Another tie-break question decides it.`);
      } else if (st.winnerLabels && st.winnerLabels.length === 0) {
        lines.push('Nobody guessed, so nobody wins.');
      } else if (st.winnerLabels && st.winnerLabels.length === 1) {
        lines.push(`${st.winnerLabels[0]} wins the tie-break!`);
      } else if (st.winnerLabels) {
        lines.push(`Still tied: ${joinNames(st.winnerLabels)} share the win.`);
      }
      break;
    }
    case 'ended':
      lines.push(...winnerLines(st.leaderboard));
      lines.push(...detectiveLines(st.detective));
      lines.push('Thank you for playing.');
      break;
  }
  if (lines.length === 0) lines.push('Look at the big screen.');
  return lines;
}

function winnerLines(board: { label: string; display: number; winner: boolean; kind: 'team' | 'traitor'; memberNames: string[] }[]): string[] {
  const winners = board.filter((e) => e.winner);
  if (winners.length === 0) return ['There is no winner this time.'];
  if (winners.length === 1) {
    const w = winners[0];
    if (w.kind === 'team') return [`The winner is ${w.label} with ${w.display}. Well played, ${joinNames(w.memberNames)}.`];
    return [`The winner is ${w.label} with ${w.display}.`];
  }
  return [`A shared win for ${joinNames(winners.map((w) => w.label))}, with ${winners[0].display} each.`];
}

function detectiveLines(d: { awarded: boolean; winnerName: string | null; correct: number | null } | null): string[] {
  if (!d) return [];
  if (!d.awarded || !d.winnerName) return ['No best detective this time.'];
  return [`Best detective: ${d.winnerName}, with ${d.correct ?? 0} correct.`];
}
