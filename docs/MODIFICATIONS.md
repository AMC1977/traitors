# Team game: modifications to make

From two full play-throughs of the team game on 6 Dec 2026 (8 players, 2 teams, starter bank). In priority order.

1. **Give teams a reason to banish early.** At the end of each round, a surviving traitor secretly skims 10% of their team's pot and keeps it even if banished later. Show the pot dropping on the big screen without saying why. Simpler alternative: add 150 points to a team's pot when it banishes a traitor.

2. **Handle the "all traitors caught" state.** When the last traitor's role is revealed, either announce it and skip the remaining round tables and the final vote, or secretly recruit one faithful player as a new traitor so the game keeps its tension. Today the game carries on offering faithful players up for banishment when the whole room knows no traitor is left.

3. **Keep banished players playing.** Let jury members keep answering every question for a personal score, and let them predict each later banishment for detective points. Remove the dead-end jury message "There is nobody left to pick".

4. **Add "eyes down" to team mode.** Offer a setting that draws roles on the night and shows traitors each round's answers just before the round, as house party mode does. Keep the day-before briefing links as the other option.

5. **Balance the auto-fill question mix.** Cap "In which year" questions at three per game and never put two in a row. Spread the 11 slots across question types (year, number, place, person, true fact).

6. **Widen the starter bank.** 34 of the 83 questions are "In which year". Add estimation questions and "which of these is true" questions, and space the options far enough apart that a team can reason about them.

7. **Correct the rules text for small games.** With two teams of four the draw is always one traitor per team, so "your team might have none" is false. Either change the wording when the draw is forced, or allow an uneven draw (two on one team, none on the other).

8. **Add end-of-game awards for individuals.** Most correct answers, best lone correct answer (the only one on the team to get it right), and most-voted innocent. Show them on the big screen after the winner and on each phone's final screen.

9. **Soften the faithful end screen.** Replace the bare "You hold nothing" with the player's own record: answers right, votes cast, and whether they ever voted for the traitor.

10. **Lengthen discussion in round 3.** Use 45 seconds for the three double-point questions and keep 30 seconds for rounds 1 and 2.

11. **Stop a banished traitor counting themselves on the jury.** Between their banishment and their role reveal, a banished traitor is told to "tick up to 2 players" when only one traitor is still hidden from them. Exclude the juror's own role from the count.

12. **Stop the final results recounting from zero.** On the big screen's final results, the totals animate up from 0 again, so the winner briefly shows a lower number than the runner-up. Show the final totals without the count-up.

13. **Let the games master create a session with the starter bank from one call.** A session created without a question set has an empty pool, and auto-fill then does nothing and reports nothing. Either load the starter bank by default or have auto-fill say "no questions to choose from".

## Decisions (6 Dec 2026)

The owner chose, where the list offers a choice:

- **1:** +150 points to a team's pot when it banishes a traitor, shown on the reveal (not the secret skim). A setting, `traitorCatchBonus`, default 150.
- **2 (replaced on 26 December by the successor rule, SPEC section 3):** once every traitor in play has been caught, one faithful player is secretly recruited as a new traitor. Teams mode only, and only after round table 1 or 2 (after the final vote there is nothing left to play). The recruit is chosen at random among living faithful players on teams that can still vote. Every living player gets a "hold to check your role" on the round card after each round table, so the recruit learns their new role without anything on the room's screens or on anyone else's phone looking different. With advance briefings the recruit's role check also lists the remaining questions with their answers; with eyes down (item 4) they get the marks like any traitor. The traitor count announced at the start is not corrected.

Choices made in the build, where the list left one open:

- **5:** question kinds (year, number, place, person, fact) are worked out from the question wording; at most three "In which year" questions per game, never two in a row.
- **7:** the wording changes when the draw is forced (every team gets exactly its cap), rather than allowing two traitors in a team of four, which would break the rule that traitors are fewer than half of any team.
- **10:** a new setting, `round3DiscussSeconds`, default 45 in team parties and 60 in house parties.
- **13:** both: a session created with no question set starts with the starter bank, and auto-fill says so when there is nothing to choose from.
