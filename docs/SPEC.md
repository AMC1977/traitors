# The Traitors Quiz: game specification

29 Nov 2026 · Andrew McCaffer

## 1. Summary and agreed rules

This is a 30-minute team quiz for 8 to 24 people in which a few hidden traitors know every answer and plan to steal their team's winnings. Everyone plays on their own phone, a games master runs the session from a console, and a big screen shows the room what is happening.

The document has three build parts: the game engine (section 4), the player phone (section 5) and the games master console with its big screen (section 6). Sections 1 to 3 are the rules all three must implement.

The build has two modes, chosen per session. Sections 1 to 8 describe "teams" mode, the work-party game. Section 9 describes "house party" mode, a single table of 5 to 8 friends or family in which the host also plays. House party mode shares the engine, phone, big screen and coach, and section 9 lists every place where it differs.

### The rules in brief

1. Players join on their phones and are split into two or three teams of four to six.
2. Before the party, the system secretly draws 2 to 4 traitors at random across all players. A team may have none, one or two. Everyone is told the total number of traitors, never the spread.
3. Traitors do not know who the other traitors are, including one on their own team.
4. There are 11 multiple-choice questions in three rounds (4, 4, then 3 at double points). Each has four options.
5. For each question the team has 40 seconds to discuss out loud and a further 15 seconds to answer. Phones accept a secret answer from the moment the question appears, and it can be changed until time runs out.
6. Traitors are sent every question and answer before the party. During the game a small green tick sits beside the correct option on every traitor phone. They are free to answer correctly or wrongly.
7. After each question the big screen shows the correct answer and how many players on each team got it right. It never shows who.
8. Correct answers add points to the team pot.
9. After rounds 1 and 2 each team holds a round table and votes on its own members. Every living player must vote for a teammate. Abstaining is not allowed and no phone offers a vote for nobody, so each round table ends with a banishment. A traitor banished at one of these round tables secretly names a successor, who becomes a traitor from the next round. A banished player's role is revealed to the room.
10. After round 3 each team votes to end the game or to banish once more.
11. At the end, any traitor still in a team steals that team's whole pot. The faithful on that team get nothing.
12. The largest final holding wins, whether it belongs to a clean team or to a traitor.

### Why the rules work

A traitor wants a large pot because they intend to take it, so they are tempted to steer the team to the right answer. Every time they do, they risk showing knowledge they should not have. The count on the reveal screen is the main evidence: if the team agreed on B and one person secretly scored with D, somebody knew.

The faithful face the opposite problem. A traitor raises their score during the game, so the best play is to use the traitor and banish them before the end. Banishing the wrong person costs a scorer for the rest of the game.

### Decisions already made

| Question | Decision |
|---|---|
| Do traitors win together or alone? | Alone. Each steals their own team's pot. |
| Do traitors know each other? | No. |
| Do traitors have a secret power (poison, murder)? | No, apart from naming a successor when banished. |
| When do traitors learn the answers? | Before the party, through a private briefing link. During play a small green tick sits beside the correct option on a traitor phone. |
| Who runs the clock? | The game does. After the games master presses start, every phase advances by itself. |
| Who writes the questions? | The build includes a starter bank. The games master edits it per session. |
| Can player names and questions change per session? | Yes. Both are set per session. |
| What do banished players do? | They join the jury and compete for a "best detective" prize. |

## 2. Game flow and timings

The default run takes about 31 minutes: 14 on questions, 9 on round tables and the final vote, and 8 on joining, briefing and the finale. The games master presses start once and the game then runs itself to the final leaderboard. Every timer is a default that can be changed before the game, and the games master can still pause, extend or skip during it.

| Phase | What happens | Default time |
|---|---|---|
| Lobby | Players open their personal link, or scan the QR code and pick their name | 3 min |
| Briefing and roles | Games master explains the rules, then phones confirm each role privately | 2 min |
| Round 1 | 4 questions at 100 points | 5 min |
| Round table 1 | Discussion, vote, role reveal | 3 min |
| Round 2 | 4 questions at 100 points | 5 min |
| Round table 2 | Discussion, vote, role reveal | 3 min |
| Round 3 | 3 questions at 200 points | 4 min |
| Final vote | Each team chooses to end or banish again | 3 min |
| Finale | Team-by-team traitor reveal, then the leaderboard and best detective | 3 min |

### Before the party

1. The games master loads the roster, sets the teams and finalises the 11 questions.
2. The games master publishes the briefings. This draws the roles and locks the questions.
3. Every player gets a personal link. A faithful player's link shows the rules. A traitor's link shows the rules plus all 11 questions with their correct answers.
4. The games master sends each link privately. Everyone receives one, so getting a message is not a tell.
5. Traitors learn the answers before they arrive. Forgetting a few is expected and gives them natural cover.

### Automatic running

Start is the only button the games master has to press. Each phase ends on its timer, or earlier when everyone has acted.

| Phase | Ends when |
|---|---|
| Lobby | The games master presses start |
| Roles | Every player has confirmed their role, or after 60 seconds |
| Discuss | After 40 seconds, or when the games master skips it once every living player has answered |
| Answer | Every living player has answered, or after 15 seconds |
| Question reveal | After 15 seconds |
| Round table discussion | After 120 seconds |
| Vote and revote | Every living player has voted. If the timer ends first, a 20-second grace period runs and the game then casts any missing votes at random |
| Vote reveal | Timed beats of about 5 seconds: vote totals, name, pause, role, for each team in turn |
| Final decision | Every living player has chosen, or after 20 seconds |
| Finale | Timed beats, team by team, stopping on the leaderboard |

A 5-second "next up" card appears before each round and each round table, so the room knows what is coming. The big screen and every phone show the same countdown.

### One question

| Step | Duration | Phone | Big screen |
|---|---|---|---|
| Discuss | 40 s | Question and four options. One tap chooses, and the choice can change | Question, options, countdown |
| Answer | 15 s | Last chance to choose or change an answer | "Answer now" and a count of answers received per team |
| Reveal | 15 s | Whether your own answer was right | Correct answer, correct count per team, updated pots |

A player who does not answer in time scores as wrong. The answer step ends early once every living player has answered, and the reveal step ends by itself after 15 seconds.

Answering opens with the question and stays open through both steps. Once every living player has selected an option, the games master sees "Everyone is in. Next question?" One tap ends the countdown and moves to the reveal. If the games master does nothing, the timers run as normal. The big screen shows the count of answers received only in the answer step, so the room cannot see who made up their mind during the discussion.

### One round table

| Step | Duration | What happens |
|---|---|---|
| Discuss | 120 s | Teams argue out loud. Phones show the team's question history as counts only. |
| Vote | 30 s | Every living player must secretly vote for one teammate. Nobody can abstain or vote for nobody. Players who run out of time are named on the big screen for a 20-second grace period, then the game votes for them at random |
| Revote, if tied | 20 s | Only the tied players are offered. A second tie is settled by a random draw between them |
| Reveal | about 30 s | The big screen reveals each team's result one team at a time on timed beats, then the banished player's role |

When a traitor is banished at round table 1 or 2, a 20-second successor step follows the reveal. After every round table, each living player then has 15 seconds to check their role in private. Section 3 has the rules.

### The final vote

Each team first votes "end the game" or "banish again" (20 seconds). If more than half of its living players choose to banish, the team runs one more round table vote. Teams that choose to end sit and watch.

## 3. Scoring, voting and winning

A team's pot grows by the share of its starting members who answer correctly, so a team of four and a team of five can earn the same maximum of 1,400 points.

### Scoring

points added = question value × (correct answers from living members / starting team size)

Question value is 100 in rounds 1 and 2 and 200 in round 3. Pots are stored as exact fractions and shown rounded to the nearest whole point. Banished players no longer answer, so each banishment lowers the most a team can earn per question. A team of four that banishes one player can earn at most 75 on a 100-point question.

The reveal shows the correct count out of living members, for example "Red 2 of 3".

### Team and traitor numbers

| Players | Teams | Default traitors |
|---|---|---|
| 8 to 11 | 2 | 2 |
| 12 to 15 | 3 | 3 |
| 16 to 24 | 3 | 4 |

The games master can override both numbers within 2 to 3 teams and 2 to 4 traitors. Teams are balanced so sizes differ by at most one. Traitors are drawn at random from all players with two limits: no more than two on one team, and traitors must be fewer than half of any team.

### Banishment votes

- Each living player must cast one vote for a living teammate. No phone offers a "nobody" option in any round, and no player can vote for themselves. Voting is compulsory and abstaining is not allowed. If the timer ends with votes missing, the big screen names those players and a 20-second grace period runs. The engine then casts a random valid vote for anyone still missing, and the results page marks it as cast by the game.
- The player with the most votes is banished. Every round table ends with a banishment.
- If the top spot is tied, there is one revote between the tied players only. If it is still tied, the engine banishes one of the tied players at random, and the reveal says the draw decided it. The draw is always between tied players and never across all of the team's living players.
- A team with two living players cannot vote and skips the round table. This is the floor that stops a team disappearing. A team of four therefore never reaches the final vote, because two round tables always leave it with two.
- Votes are secret. The reveal shows the vote totals per option, never who voted for whom.
- A banished player's role (faithful or traitor) is shown to the whole room.

### The successor

A traitor who is banished at round table 1 or 2 secretly names a successor, and that player becomes a traitor from the next round. Catching a traitor early no longer ends the threat.

- The successor step runs straight after the banished traitor's role is revealed. It lasts 20 seconds.
- The banished traitor's phone lists every living player on their own team. In house party mode it lists every living player at the table.
- A successor is named only when a later banishment vote can still take place. A traitor banished at the final vote names nobody, so a caught traitor can never hand over the pot at the last moment.
- If the banished traitor makes no choice in time, the engine picks at random from the list.
- The chosen player cannot refuse. They count as a traitor for the steal and for winning, from that moment.
- If the chosen player is already a traitor, nothing changes and nobody is told, the banished traitor included. This keeps the other traitor hidden.
- The big screen says "The traitor has named a successor" after every successor step. It never says who.
- After round tables 1 and 2, each living player's phone shows "Hold to check your role" for 15 seconds. Every phone shows the same screen, so checking gives nobody away. This is how a successor learns their new role. The final vote has no role check, because no role can change after it.
- A successor has no advance briefing. They rely on the green tick during questions, and in house party mode on the next eyes down. If the tick is switched off in a game without eyes down, their role check also lists the answers still to come.
- The successor rule replaces the random recruit that the built game makes in teams mode once every traitor has been caught.

### The steal and the winner

- At the end, a team with no living traitor keeps its pot. Every member of that team shares the result, including faithful players who were banished earlier.
- A team with one living traitor loses its whole pot to that traitor. Two living traitors on one team split it equally.
- A banished traitor ends with nothing.
- The final leaderboard ranks every clean team and every surviving traitor by points held. The top entry wins. Equal scores share the win.

### Best detective

Banished players form the jury. Each jury member names the players they believe are traitors, across all teams, up to the number of traitors not yet revealed. They can change their picks until the final vote closes. The jury member with the most correct picks wins best detective, and ties go to whoever locked in first. If nobody was banished, there is no award.

A banished traitor scores nothing as a detective for picking their own successor.

### Edge cases

| Case | Rule |
|---|---|
| A player's phone dies | They rejoin by scanning the QR code and picking their name. The games master approves it. |
| A player leaves the party | The games master removes them. They count as banished with no role reveal, and their team's starting size stays the same. |
| A late arrival | The games master can add them as a faithful until question 1 opens. After that they watch. |
| All traitors are banished early | The game carries on. Teams do not know it, and the scoreboard race continues. |
| A traitor does not turn up | The game runs with one fewer traitor. If fewer than two remain, the games master can appoint a replacement, whose phone shows the briefing at the role reveal. |

### Replay

After a game ends, the host can play again with the same players in one tap. A replay is an entirely new game, and the finished one keeps its results.

- In a house party the host's phone shows "Replay with the same players" at the end of the game. The console's results page shows the same button in both modes.
- The new game has its own join code, links, pot, votes and results. It keeps the name, the settings and, in a house party, the host and the party PIN.
- Everyone from the finished game takes part, including banished players and late arrivals. Players the host removed do not.
- Traitors are drawn again from all the players. Last game's traitors are neither kept nor ruled out, because ruling them out would tell the table who is faithful.
- The 11 questions are new. A replay of a sealed-set party uses a blind draw, because the table has now seen the sealed answers. A teams game uses its own unplayed questions first and tops up from the starter bank.
- Each player's phone shows "Join the new game", which takes them straight in with no code or name to type. The big screen moves to the new game by itself.
- A house party replay opens in the lobby, and the host presses start when everyone is in. A teams replay is published straight away, so traitors get their answers in their new briefing. If too few players are left for the teams, it waits in setup.
- Pressing the button twice, or on the phone and the console together, makes one new game. Rehearsals cannot be replayed.

## 4. Part 1: the game engine

The engine is a server-side state machine that owns all game state and decides what each client is allowed to see. Phones, the console and the big screen are views of it and never compute scores, roles or results themselves.

### Sessions

A session is one play of the game. It has its own join code, roster, teams, settings and a private copy of a question set. Editing a session never changes another session or the saved question set it was copied from. The games master can create many sessions, duplicate one, and delete one.

### Roles and briefings

Roles are drawn before the party, when the games master publishes the briefings, because traitors must learn the answers in advance.

- Publishing needs a complete roster, fixed teams and all 11 question slots filled.
- Publishing draws the traitors within the limits in section 3, fixes the order of each question's options, and creates one personal link per player.
- A traitor's briefing lists all 11 questions in play order, each with its four options and the correct one marked by letter and text.
- After publishing, a player can still be renamed. Moving a player to another team is allowed only if the traitor limits still hold.
- Unpublishing withdraws every briefing and unlocks the questions. Publishing again keeps the same traitors unless the games master asks for a new draw, and traitor briefings then show a "questions changed" notice.
- The engine records when each briefing was first opened, so the console can report how many traitors have read theirs.

### Data model

| Entity | Fields |
|---|---|
| Session | id, name, join code (5 letters), status, current phase, current question index, settings, created time |
| Settings | team count, traitor count, discuss seconds, answer seconds, reveal seconds, round table seconds, vote seconds, round 3 multiplier, automatic running on or off (default on), manual reveals on or off (default off), traitor tick (always, hold or off; default always), vote grace seconds (default 20), successor seconds (default 20) |
| Team | id, session id, name, colour, starting size, pot |
| Player | id, session id, display name, team id, role (faithful or traitor), status (active, banished, removed), secret personal link token, briefing first opened time, connected flag, successor of (the player who named them, empty for everyone else) |
| Question set | id, name, list of questions, last edited time |
| Question | id, text, four options, index of correct option, round (1 to 3), order, tag (knowable or unknowable), optional fun fact for the reveal |
| Answer | player id, question id, chosen option, time submitted, correct flag |
| Vote | player id, round table number, vote stage (main, revote, end-or-banish), cast by game flag, target (player id, "end", "banish") |
| Jury pick | jury player id, suspected player id, time locked |
| Event log | time, phase, action, actor. Every state change is written here. |

### Phases

The engine moves through these phases in order. With automatic running on, the games master presses start in the lobby and the timers in section 2 advance every phase after that. With it off, each phase waits for the "next" button.

1. LOBBY: players join, names and teams are edited.
2. ROLES: each phone confirms the role that was drawn when the briefings were published.
3. QUESTION_DISCUSS, QUESTION_ANSWER, QUESTION_REVEAL: repeated for each question in the round.
4. TABLE_DISCUSS, TABLE_VOTE, TABLE_REVOTE (only if tied), TABLE_REVEAL: after rounds 1 and 2.
5. FINAL_DECISION (end or banish), then TABLE_VOTE to TABLE_REVEAL for teams that chose to banish.
6. FINALE: jury picks lock, team reveals, leaderboard.
7. ENDED: results are frozen and can be reviewed.

Three short phases support the voting rules. `VOTE_GRACE` (20 seconds) runs when a vote reaches its timer with votes missing. `TABLE_SUCCESSOR` (20 seconds) follows the reveal when a traitor is banished at round table 1 or 2 and a later vote can still take place. `ROLE_CHECK` (15 seconds) follows every round table.

Each phase has a start time and a duration stored on the server. Clients show a countdown from those values, so every screen agrees. The games master can pause, add 15 seconds, or skip to the end of any timed phase. The engine must also support stepping back one phase before any answers or votes in the new phase exist, for when the games master taps next by mistake.

### Who can see what

| Information | Faithful phone | Traitor phone | Jury phone | Big screen | Console |
|---|---|---|---|---|---|
| Own role | Yes | Yes | Yes | No | Yes |
| Other players' roles | Only after a banishment reveal | Only after a banishment reveal | Only after a banishment reveal | Only after a banishment reveal | Yes, behind a hold-to-show control |
| Correct answer before the reveal | No | In the briefing before the party, and as a green tick on the current question during play | No | No | Yes |
| Who answered what | Own answer only | Own answer only | No | No | Yes |
| Correct count per team | After reveal | After reveal | After reveal | After reveal | Live |
| Individual votes | Own vote only | Own vote only | No | No | Yes |

The server must enforce this table. A correct answer or a role must never be sent to a client that is not allowed to see it, even hidden in the page data.

### Question sets

- Sets are saved by name and can be created, duplicated, renamed and deleted.
- A set can hold any number of questions. A session uses exactly 11: four for round 1, four for round 2 and three for round 3. The console blocks the start of a game until those slots are filled.
- Questions can be added one at a time or pasted in bulk as rows of: question, option A, option B, option C, option D, correct letter, tag, fun fact.
- The four options are shuffled once per session, when the briefings are published, and shown in the same order to every player, so teams can discuss "A" or "C" out loud.
- The session's question copy locks when the briefings are published.
- The build ships with a starter set of at least 40 questions written to the guidance in section 7.

## 5. Part 2: the player phone

The phone is a mobile web page with no app install and no login, and at every moment it shows one screen with one thing to do. It must work one-handed, in a dark room, for someone holding a drink.

### General requirements

- Players join by opening the personal link sent to them before the party. Anyone who has lost it scans the QR code and picks their name, and the games master approves it.
- The phone stores a secret token so a refresh, a locked screen or a lost signal returns the player to the right screen without rejoining.
- The screen follows the engine's phase automatically. Players never use a back button or a menu.
- A header always shows the player's name, team name and colour, and the team pot. It never shows the role.
- Tap targets are at least 56 px high. Text is readable at arm's length. The design is dark with the team colour as the accent.
- The traitor and faithful versions of every screen are identical in layout, colour and size, apart from the small green tick beside the correct answer on a traitor phone. The tick is kept small so that a glance at a neighbour's phone gives little away.
- The phone asks the browser to keep the screen awake during the game.

### The briefing page, before the party

The personal link opens a briefing page until the games master starts the lobby, then it becomes the game.

- A faithful player sees their name, their team, a link to the rules page and "you are faithful".
- A traitor sees the same page with "you are a traitor" and, below it, all 11 questions in play order with the correct option marked.
- The traitor's page has a "test me" mode that hides the answers and lets them practise.
- Both versions carry the same warning: read this alone and tell nobody what it says.
- The answers disappear from the traitor's page the moment the lobby opens.

### Screens

| Screen | Shown during | What the player sees and does |
|---|---|---|
| Join | Before the lobby | The personal link goes straight in. Without it, scan the QR code and pick a name from the roster. |
| Lobby | LOBBY | "You're in", their team and teammates. |
| Role reveal | ROLES | "Hold to see your role". While a finger is held down, the role fills the screen as one word in large capitals: TRAITOR in red or FAITHFUL in green, on the same dark background for both. One line beneath says how to win. A "got it" button confirms. |
| Question | QUESTION_DISCUSS | The question, four live options, and a countdown labelled "discuss". |
| Answer | QUESTION_ANSWER | The last 15 seconds. One tap selects and the choice can change until time runs out. The chosen option is marked. |
| Result | QUESTION_REVEAL | The correct answer, whether their own answer was right, their team's correct count and the new pot. |
| Round table | TABLE_DISCUSS | The team's history: for each question so far, the correct count. A countdown. No individual data. |
| Vote | TABLE_VOTE, TABLE_REVOTE | A list of living teammates, with no "nobody" option. One tap selects, a second tap on "confirm" locks it. |
| Verdict | TABLE_REVEAL | "Look at the big screen", then the result for their team once the games master reveals it. |
| End or banish | FINAL_DECISION | Two buttons: "end the game" and "banish again". |
| Finale | FINALE, ENDED | "Look at the big screen", then their own final result: what they hold and where they placed. |

### What is different for a traitor

- During every question, a traitor's phone shows a small green tick beside the correct option for as long as the question is on screen. The tick is about the height of the option text and sits at the end of the row. Everything else matches a faithful phone.
- The role reveal says: "You are a traitor. You know the answers. Survive to the end and your team's pot is yours."
- A traitor is not shown any other traitor.
- The tick is a setting with three values. Always is the default and keeps the tick on screen for the whole question. Hold shows it only while the traitor presses the question, which hides it from a neighbour. Off removes it, and traitors rely on their briefing alone.
- A traitor banished at round table 1 or 2 sees "Name your successor", a list of living teammates and a 20-second countdown.
- After every round table, each living player's phone shows "Hold to check your role" for 15 seconds.
- A successor's role check says: "You are now a traitor. A green tick marks each right answer. Survive to the end and the pot is yours."
- A player who has not voted when the timer ends sees "Vote now" with a 20-second countdown, then "The game voted for you" if they still have not chosen.

### What is different for a banished player

- The banished screen shows their role and "You are now on the jury".
- They keep seeing each question and its result, with no answer buttons.
- A jury panel lists every living player across all teams. They tick the players they suspect, up to the number of traitors not yet revealed, and can change the picks until the final vote closes.
- A banished faithful player is told that they still share their team's result if it finishes clean.

### Connection states

- If the connection drops, a thin banner says "reconnecting" and the last screen stays visible.
- If the answer window closes while a phone is offline, that answer counts as missing. A choice the server already received still stands.
- If the same player opens a second device, the newest one takes over and the older one shows "moved to another device".

### The rules page

One rules page, the same for every player, explains the whole game in under two minutes of reading. It contains nothing about the reader's own role.

- It lives at its own address and needs no join code, so it can be sent round before the party.
- Every briefing page links to it, and the lobby screen shows it in full.
- During the game a "?" button in the phone header opens it as an overlay. Closing it returns to the current screen, and timers keep running.
- The big screen can show it during the briefing phase, one section at a time.
- The numbers in the text (traitor count, timings, question count) are filled in from the session's settings.
- The games master can edit the wording per session from the console.

The default wording:

**How to play**

1. You are in a team. Answer questions on your phone to build your team's pot.
2. Some players are traitors. They already know every answer. You will be told how many there are, but not which teams they are in. Your team might have none.
3. Traitors do not know each other.
4. For each question your team has 40 seconds to talk it over and 15 more to answer in secret. You can answer at any point and change your mind until time runs out. Your answer is your own. You do not have to follow the team.
5. After each question the screen shows how many of your team got it right. It never shows who.
6. After rounds 1 and 2 your team votes. Everyone must vote, and one teammate is banished. Run out of time and the game votes for you at random. If the vote is tied twice, the game picks between the tied players at random. A banished player's role is revealed to the room.
7. Banished players stop answering, so every banishment costs your team points.
8. After round 3 your team chooses: end the game, or banish one more.

**How to win**

1. If your team finishes with no traitor in it, you keep your pot.
2. If a traitor is still in your team at the end, they take the whole pot and the rest of you get nothing.
3. The biggest pot wins, whether a team holds it or a traitor does.
4. If you are faithful: score well, and find your traitor before the end.
5. If you are a traitor: help the pot grow, and do not get caught. A small green tick marks the right answer on your phone. If you are banished at a round table, you secretly name a successor.
6. If you are banished: you join the jury. Name the traitors correctly and you win best detective.

**House rules**

1. Keep your phone to yourself and your eyes off other people's.
2. Lying about your answers is allowed. Showing your screen as proof is not.
3. The games master's decision is final.

## 6. Part 3: the games master console and the big screen

The games master uses two separate views: a private console that shows everything, and a big screen for the room that shows only what players are allowed to see. They must be different web addresses so the console can never end up on the projector by accident.

The games master cannot play, because the console shows the answers and the roles.

### Console: before the game

| Area | What the games master can do |
|---|---|
| Sessions | Create, name, duplicate and delete sessions. Open one to run it. |
| Roster | Paste the list of names in advance. Rename, remove or add any player. |
| Teams | Choose two or three teams, name and colour them, shuffle players at random, and drag a player to another team. |
| Questions | Pick a saved set or paste one in. Edit any question text, option, correct answer, tag and fun fact. Assign questions to the 11 slots and reorder them. See the mix of knowable and unknowable per round. |
| Settings | Traitor count and every timer. Automatic running (on by default), manual reveals (off by default) and the traitor tick (always on by default). |
| Join | Show the QR code for anyone who has lost their link. See who has connected. |
| Rehearsal | Start a test game with simulated players to walk through every phase before the party. |

### Console: publishing the briefings

- A "publish briefings" button draws the roles, locks the questions and creates a personal link for every player.
- The console lists every player with a "copy link" button and a ready-made message to paste into a chat or email. It does not show roles in this list.
- A status column shows whether each player has opened their link. The games master can see that all traitors have read their briefing without seeing who they are, as a single "traitors briefed: 2 of 3" count.
- "Unpublish" withdraws the briefings so questions can be edited. "Redraw roles" is a separate button with a confirmation.
- Publish at least a day ahead, so traitors have time to learn 11 answers.

The console refuses to start a game unless there are at least 8 players, every team has at least 4, all 11 question slots are filled with four options and one correct answer each, and the briefings have been published.

### Console: during the game

- One large "start" button begins the game, and every phase after that advances by itself. A "next" button stays on screen to move on early, labelled with what it will do, for example "open answers" or "reveal Red's vote".
- Timer controls sit beside it: pause, add 15 seconds, end now.
- A coach panel, described below, tells the games master what is happening, what comes next and what to say.
- A live panel shows who has answered or voted and who has not, so the games master can chase slow players by name.
- The correct answer for the current question is always visible on the console.
- Roles are hidden by default and shown only while a "hold to show roles" control is pressed, in case someone walks behind the laptop.
- Player controls stay available during play: rename, approve a rejoin, remove a player who has left.
- An undo steps back one phase if next was tapped by mistake and no answers or votes have arrived.
- Banishment and finale reveals play out on timed beats of about 5 seconds. The games master can pause before any beat to talk, or switch on manual reveals to tap through them.
- Once every living player has selected an answer, the next button changes to "Everyone is in. Next question?" One tap ends the countdown and opens the reveal. Left alone, the timers run as normal.
- When a vote reaches its timer with votes missing, the coach names the missing players and gives a line to read out during the grace period.
- After a traitor is banished at round table 1 or 2, the coach announces the successor step and reminds the room to check their roles.

### Console: the coach

The coach is a panel at the top of the console that always shows one recommended next step, chosen from the state of the game. A first-time games master should be able to run the whole evening by following it.

It has three parts. "Now" says what the room is doing and how long is left. "Next" says what will happen and whether the games master must do anything. "Say this" gives a line to read out.

Everything under "Say this" is built only from information the room can already see, so reading it aloud can never leak a role or an answer. Private information, such as who has not voted, appears in a separate "for your eyes" area.

| When | What the coach says |
|---|---|
| Setting up | A checklist with the next unfinished step highlighted: load the roster, set the teams, fill 11 questions, check the knowable mix, run a rehearsal, publish briefings, send links |
| Days before the party | "4 of 12 players have not opened their link" with their names, and "traitors briefed: 2 of 3" with a prompt to send a reminder to everyone |
| At the venue | "Open the big screen on the TV", then a connection check: screen connected, phones joined, who is missing |
| A player is missing at start time | Offers the choices: wait, remove them, or start without them, and states the effect on teams and traitor numbers |
| Briefing | The rules as a 90-second script, and a prompt to press start when the room is ready |
| During a question | Who has not answered, by name, once 5 seconds remain |
| After a reveal | A line on the public result, for example "Blue got 1 of 4. Somebody knew something." |
| Before a round table | A reminder of the stakes: what each team's pot is and that banishing costs a scorer |
| A tied vote | "Red is tied. A 20-second revote starts now." |
| After a banishment | A line for the result, and a prompt to welcome the player to the jury |
| Running late or early | The projected finish time against the 30-minute target, with one suggested fix such as "shorten round table 2 to 90 seconds" and a button that applies it |
| A phone disconnects | The player's name and the advice to have them reopen their link, with a one-tap approval when they rejoin |
| A team falls to two players | "Green can no longer vote and will sit out round tables." |
| Before the finale | A prompt to get the room's attention, and the order of the reveals |
| After the game | Prompts to announce the winner and best detective, export the results, and delete the session data |

Each coach message has a severity: information, action needed or problem. Action and problem messages stay until dealt with or dismissed. With automatic running on, the game never waits for a coach message, except the missing-player choice before start.

### Console: after the game

A results page lists the final leaderboard, every player's role, each player's answers per question, every vote, and the jury picks. It can be exported as a CSV file.

### The big screen

The big screen is a display with no controls, built for a TV or projector at 16:9, and it follows the engine's phase.

| Phase | What the room sees |
|---|---|
| Lobby | QR code, join code, teams filling up with names |
| Roles | "Check your phone. Tell nobody." and the total number of traitors |
| Question | Round and question number, the question, four options, a countdown, and the count of answers received per team |
| Reveal | The correct option highlighted, the fun fact, "Red 3 of 4" per team, and pots animating to their new totals |
| Round table | Team pots, each team's run of correct counts so far, and a countdown |
| Vote reveal | One team at a time: vote totals per option, the banished name, a pause, then "faithful" or "traitor" |
| Final decision | Each team's choice to end or banish, revealed together |
| Finale | Team by team: "Is there a traitor among you?", the surviving traitor's name if there is one, the pot moving to them. Then the leaderboard, the winner and best detective. |

The scoreboard of team pots stays visible in a strip at the top during questions and round tables. Short sound effects on the reveal, the banishment and the steal are a nice extra, with a mute control on the console.

## 7. Technical requirements and question writing

The build is a hosted web app with a server that holds the truth and pushes changes to every screen within a second. The choice of framework and database is left to the build, with these requirements.

### Technical requirements

- The app is one deployment with a public rules page and three game routes: /play for phones, /host for the console and /screen for the big screen.
- It supports at least 30 phones at once on venue wi-fi or mobile data, with live updates and a polling fallback if a live connection fails.
- All game logic runs on the server. Clients send only intentions: join, answer, vote, pick.
- The server checks every action against the current phase. A late answer, a vote for yourself or a vote from a banished player is rejected.
- Timers run on the server clock. Clients correct for their own clock drift.
- Game state is saved after every change, so a server restart or a closed laptop does not lose the game.
- The console is protected by a passcode set through an environment variable. The big screen needs only the session's screen link.
- Players are identified by a random token held in the browser. Players give nothing beyond a display name. For whoever hosts, the server also keeps the IP address, device type, rough location and time of the console that created the session and of a house party host's phone (added 20 Dec 2026). It is shown only in the console and goes when the session is deleted.
- Data for a session can be deleted from the console.
- The phone page should load in under two seconds on 4G and weigh under 300 KB.

### Security against cheating

- Correct answers are sent only to a traitor's briefing page, before the lobby opens. During play the correct option for the current question is sent only to living traitors, successors included, and only when the traitor tick is set to hold or always. No faithful phone receives a correct answer before the reveal.
- Role and answer data never appear in page source, network responses or logs that a faithful player's browser can read.
- The join code alone does not let someone take over an existing player. A rejoin under an existing name needs the games master's approval.
- Individual answers and votes are visible only on the console.

### Writing the questions

The game depends on the questions more than on the software. Eleven questions are too few to catch a traitor on their record, so suspicion has to come from who seems to know things they should not.

- About 70% of questions should be unknowable: nobody in the room could work them out, and a confident answer is suspicious. Example: "How many steps are there to the top of the Eiffel Tower?"
- About 30% should be knowable, to give traitors cover and let the faithful score.
- All four options must be believable. One silly option gives the faithful a free elimination.
- Avoid questions a specialist in the room would know, unless that is the joke.
- Numeric questions work well, with options close enough that a guess is a real guess.
- Keep question text under 120 characters and options under 40, so they fit a phone.
- Put the hardest unknowable questions in round 3, where points are double and a traitor is most tempted.
- Each question can carry a one-line fun fact for the reveal, which gives the games master something to say.

The starter bank should hold at least 40 questions in this style, tagged, with a Christmas-themed subset of at least 12.

## 8. Acceptance tests, known drawbacks and scope

The build is ready for the party when a rehearsal game with 8 simulated players runs from lobby to finale after the games master presses start once and touches nothing else, and every test below passes.

### Acceptance tests

- [ ] Two sessions with different rosters and question sets can exist at once, and editing one changes nothing in the other.
- [ ] A player renamed in the lobby and again mid-game keeps their team, role, answers and votes.
- [ ] A question edited in a session shows the new text and correct answer in that session only, and cannot be edited once the briefings are published.
- [ ] With 8, 11, 12, 16 and 24 players, teams differ in size by at most one and the traitor limits in section 3 hold over 1,000 simulated draws.
- [ ] A faithful player's browser never receives a correct answer before the reveal or any other player's role. Check the network traffic.
- [ ] A traitor's briefing link shows all 11 answers before the lobby opens and none afterwards. During play a traitor's phone is identical to a faithful phone, apart from a small green tick beside the correct option on the question and answer screens.
- [ ] A team of four with three correct answers on a 100-point question gains 75. The same team after one banishment, with all three correct, also gains 75.
- [ ] An answer sent after the window closes is rejected and scores as wrong.
- [ ] A tied vote triggers one revote between the tied players, and a second tie banishes one of the tied players at random.
- [ ] A team with two living players skips the round table.
- [ ] A team with a surviving traitor ends on zero and the traitor holds the pot. Two surviving traitors on one team hold half each.
- [ ] A banished faithful player on a clean team appears with the winners if that team tops the leaderboard.
- [ ] A phone that is refreshed, locked for a minute or switched to mobile data returns to the correct screen within three seconds.
- [ ] Pausing, adding time and undoing a phase all work in every phase, and all screens stay in step.
- [ ] The default settings produce a rehearsal run of between 28 and 33 minutes.
- [ ] The big screen never shows a role before its reveal, an individual answer or an individual vote.
- [ ] A faithful player's personal link never shows or receives any answer.
- [ ] The answer step ends as soon as the last living player answers, and a vote ends as soon as the last living player votes.
- [ ] With one phone switched off for the whole game, every phase still advances on its timer.
- [ ] Unpublishing and republishing the briefings keeps the same traitors unless a redraw is requested.
- [ ] The rules page opens without a join code, reads the same for every player, and shows the session's own timings and traitor count.
- [ ] Opening the rules overlay mid-question does not pause the timer or lose a selected answer.
- [ ] At every phase of a rehearsal game the coach shows a "now", a "next" and a "say this" line.
- [ ] No "say this" line ever contains a role, an unrevealed answer, or an individual's answer or vote.
- [ ] When a rehearsal is made to run four minutes late, the coach proposes a timing change and applying it brings the projected finish back inside 33 minutes.
- [ ] No vote screen in either mode offers a "nobody" option, and the server rejects a vote whose target is not a living teammate.
- [ ] A player who has not voted when the timer ends is named on the big screen, and after the 20-second grace period the game casts a random valid vote for them.
- [ ] Every vote tally holds exactly one vote per living player, and the results page marks any vote cast by the game.
- [ ] Every round table that runs ends with exactly one banishment.
- [ ] A phone accepts an answer during the discussion step and lets the player change it until the answer step ends.
- [ ] The "Everyone is in. Next question?" prompt appears only when every living player has selected an option, and one tap moves straight to the reveal.
- [ ] With the prompt ignored, the discussion and answer timers run to their normal end.
- [ ] The big screen shows no count of answers received during the discussion step.
- [ ] A traitor banished at round table 1 names a successor, and that player holds the traitor role from the next question.
- [ ] In house party mode, a banished traitor is offered a successor step only when no other traitor is left at the table.
- [ ] A house party of 5 to 8 that banishes a traitor at every vote ends with no traitor at the table.
- [ ] A traitor banished at the final vote, or when no later vote can take place, is offered no successor step.
- [ ] A banished traitor who makes no choice in 20 seconds gets a successor picked at random.
- [ ] Naming a player who is already a traitor changes nothing and reveals nothing to any client.
- [ ] The role check screen is identical on every living phone until it is held.
- [ ] With the traitor tick set to hold, a traitor's phone shows the tick only while the question is held. Set to off, no phone receives a correct option during play.
- [ ] A successor's phone shows the green tick from the first question after their role check.
- [ ] With default settings, a traitor phone shows a small green tick beside the correct option throughout the discussion and answer steps, and a faithful phone never does.
- [ ] While held, the role reveal shows TRAITOR or FAITHFUL in capitals at least one sixth of the screen height, and the role check after each round table uses the same screen.

### Known drawbacks of the design

| Drawback | How the design handles it |
|---|---|
| A team with no traitor must banish an innocent player at every round table | Accepted. A forced vote keeps every round table tense, and banished players join the jury |
| With exactly 8 players, a team of four can shrink to two | Voting stops at two living players |
| A surviving traitor on a badly losing team does not win | Accepted. They had the answers and failed to lift the pot. |
| A quiet traitor who always answers correctly lifts the count without speaking | The correct count exposes them: a lone correct answer against the team's agreed choice is visible |
| The room is loud and people have had a drink | One action per phone screen, and the games master has a script line for every phase |
| Venue wi-fi may be poor | Light pages, a polling fallback, and phones can use mobile data |
| The games master and anyone who helps write questions cannot play | Accepted |

Briefing traitors in advance adds three more. The roster and teams must be fixed before the party, so last-minute changes are limited. A traitor may forget answers, which the design treats as natural cover. A traitor who does not turn up leaves the game one traitor short.

The 26 December amendments add four more. A successor cannot refuse the role. A neighbour who looks closely can see the green tick, because it stays on screen by default. Setting it to hold removes that risk. A random vote cast for a slow player can decide a banishment. Answering during the discussion lets a team cut a debate short, which the games master controls by leaving the skip prompt alone.

### Out of scope for version one

- Traitor powers such as poison, murder or framing.
- Traitors knowing or messaging each other.
- Player accounts, logins or saved player history.
- More than three teams or more than 24 players.
- Question types other than four-option multiple choice, including images and audio.
- Remote players. Everyone is assumed to be in one room.

## 9. House party mode

House party mode is the same game for one table of 5 to 8 friends or family, with one shared pot, a 550-point target and a host who plays. It is a second mode in the same build. Teams mode must behave exactly as sections 1 to 8 say and pass all of their acceptance tests. Where this section is silent, sections 1 to 8 apply.

### What changes at a glance

| Topic | Teams mode | House party mode |
|---|---|---|
| Players | 8 to 24 in two or three teams | 5 to 8 at one table |
| Traitors | 2 to 4, drawn before the party | 1 or 2, drawn when the host presses start |
| Games master | Runs the console and cannot play | Plays, and hosts from their own phone |
| How traitors learn answers | A private briefing link, a day ahead | An "eyes down" phase before each round |
| What the pot is for | The biggest holding wins | The pot must reach a target of 550 |
| Who wins | The top clean team or surviving traitor | Surviving traitors, or all the faithful, or nobody |
| Questions | Written or chosen by the games master | A blind draw or a sealed set |
| Discussion time | 40 seconds | 40 seconds |
| Round table discussion | 120 seconds | 60 seconds |

### Mode setting and party name

- Add `mode` to Settings: "teams" (the default) or "house". It is chosen when the session is created and locked once roles are drawn.
- Add `is_host` to Player. A house session needs exactly one host, who is an ordinary player in every other respect.
- The host names the party when creating the session, for example "Sam's house party". The name is stored in the session's existing `name` field, holds up to 40 characters and defaults to "House party". The host can edit it until the game starts.
- The party name appears on the big screen's lobby and finale, in the phone header where teams mode shows the team name, on the join screen under the QR code, and as the title of the house rules page.

### The table and the traitors

These rules replace the team and traitor rules in sections 1 and 3.

- Everyone plays at one table. It is modelled as a single Team so the scoring code is shared, and team names and colours are hidden in the interface.
- With 5 players there is 1 traitor. With 6 to 8 players there are 2. The count is announced to the room.
- The engine draws the roles when the host presses start, with the host in the draw. Traitors do not know each other.
- There are no briefings, personal links or publishing step. Players join by scanning the QR code and entering a name. A rejoin under an existing name needs the host's approval.
- The order of each question's options is fixed at the draw.

### Eyes down

Eyes down is a new 45-second phase, EYES_DOWN, before each round. It replaces the advance briefing, and it is how traitors learn the answers.

- Every living player's phone lists the coming round's questions and options, with a "hold to study" control.
- While the control is held, a traitor's phone marks the correct options. A faithful phone shows the same screen with nothing marked.
- The two versions are identical in layout, colour and size until the control is held.
- The server sends correct options only to living traitors, only for the coming round. The phone discards them when the phase ends. During each question it receives the correct option for that question alone, for the green tick.
- Banished players see a waiting screen. The big screen says "Eyes down. Study your phone."
- The phase always runs its full 45 seconds, so finishing early gives nobody away.

### The pot target and winning

These rules replace "The steal and the winner" in section 3.

- The scoring formula is unchanged, with starting team size equal to the table size. The maximum pot is 1,400.
- Add `pot_target` to Settings, with a default of 550. The big screen shows the pot against the target throughout the game.
- If the pot finishes below the target, nobody wins.
- If the pot reaches the target and a traitor is still at the table, the living traitors win and split the pot.
- If the pot reaches the target and every traitor has been banished, all the faithful win, including those banished earlier.
- Every role is revealed at the finale, whatever the outcome. There is no leaderboard.

The target gives traitors a reason to help. Pure guesswork should leave a table of seven near 290 points, because two forced banishments cut the maximum pot to about 1,170, so it needs its own knowledge or the traitors' knowledge to reach 550, and each correct steer exposes them a little. The 550 figure is an estimate and should be tuned in rehearsal.

### Voting

- Round tables after rounds 1 and 2 follow the banishment rules in section 3, with the whole table voting.
- After round 3 the table votes to end the game or banish once more, as in section 2.
- No vote takes place with four or fewer living players. That round table is skipped, or the game goes straight to the finale.
- Banished players stop scoring and make detective picks as in section 3. Best detective is awarded only if at least one player was banished.
- Every living player must vote. The grace period and the random vote in section 3 apply.
- A traitor banished at round table 1 or 2 names a successor from the living players at the table, under the rules in section 3, but only if they were the last traitor left. While another traitor is still at the table, nobody is replaced. Otherwise a table with two traitors could never be cleared.
- With 5 or 6 players the last possible vote comes early, so a traitor banished at that vote names no successor.

### The host as a player

These rules replace "The games master cannot play" in section 6.

- In house party mode the server sends no role, correct answer, individual answer or individual vote to any client, the console included, until the game reaches ENDED. The only exceptions are the eyes-down data and the green tick, both sent only to living traitors.
- The results page unlocks at ENDED.
- The host's phone has a control strip: start, pause, add 20 seconds, skip, approve a rejoin and remove a player. "Need longer? Add 20 seconds" stays in view during every timed step they play in, and can be tapped more than once. Once everyone has selected an answer, it also offers "Everyone is in. Next question?"
- The coach's "now", "next" and "say this" appear in a collapsible panel on the host's phone. The "for your eyes" area is dropped, apart from the names of players who have not yet answered or voted.
- The console is used for setup only: the roster, the settings and the question source. It never displays question content in house party mode.
- Rehearsal uses a fixed demo question set that is excluded from real draws, so the host can test the game without seeing the real questions.
- The console refuses to start a house game without 5 to 8 players, one host and a valid question source.

### Where the questions come from

A playing host must not see the questions, so a house session takes them from one of two sources.

- Blind draw: the engine picks 11 questions from the bank. It keeps the mix of about 70% unknowable and 30% knowable, puts the hardest in round 3, and skips questions used in earlier sessions on the same deployment.
- Sealed set: an author who is not playing saves a set as sealed and receives a code. The host loads the set by code and sees only its name, its question count and a validity check.
- The starter bank grows to at least 60 questions and gains a "family-safe" tag. The Christmas subset stays at 12 or more.
- House party mode draws only family-safe questions by default. The host can switch this off.

### Edge cases

| Case | Rule |
|---|---|
| A player leaves before start | The host removes them. The traitor count follows the new table size. |
| A player leaves during play | The host removes them. They count as banished with no role reveal, and the starting table size stays the same. |
| A late arrival | Can be added as a faithful until the first eyes down opens. After that they watch. |
| The host's phone dies | The game keeps running on its timers. The host rejoins by QR code and name, approved by entering the console passcode on their phone. |
| A traitor leaves during play | The game carries on with one fewer traitor, and the room is not told. |

### Flow and timings

The default house run takes about 26 minutes with seven players and 22 with five. The host presses start once and the game runs itself to the finale, as in teams mode.

| Phase | What happens | Default time |
|---|---|---|
| Lobby | Players scan the QR code and enter a name | 2 min |
| Roles | The engine draws the traitors and each phone shows its role privately | 1 min |
| Eyes down 1 | Everyone studies round 1's questions | 45 s |
| Round 1 | 4 questions at 100 points | 5 min |
| Round table 1 | Discussion, vote, role reveal | 2 min |
| Eyes down 2 | Everyone studies round 2's questions | 45 s |
| Round 2 | 4 questions at 100 points | 5 min |
| Round table 2 | Discussion, vote, role reveal | 2 min |
| Eyes down 3 | Everyone studies round 3's questions | 45 s |
| Round 3 | 3 questions at 200 points | 3.5 min |
| Final vote | The table chooses to end or banish again | 2 min |
| Finale | Pot against target, role reveals, the winners and best detective | 2 min |

- Discussion is 40 seconds per question and 60 seconds at each round table. In the first four real games, on 25 December, tables had settled on an answer well before 60 seconds, and hosts cut most two-minute round tables short. Answer and reveal stay at 15 seconds each.
- The engine's phase order becomes LOBBY, ROLES, then for each round EYES_DOWN followed by the question phases, with the round table and final phases unchanged.
- The coach's running-late check targets 26 minutes.
- A tap on the host's phone counts only for the step it was showing. If the game has already moved on, the tap does nothing.

A successor step and role check add about 35 seconds after a traitor is banished. The host's skip can save up to a minute on any question where the table answers quickly.

### Phone and big screen

- The phone header shows the player's name, the party name and the pot against the target. It never shows the role.
- The role reveal for a traitor says: "You are a traitor. You will see the answers before each round. Get the pot to the target, survive to the end, and it is yours."
- The big screen shows the party name in the lobby and at the finale, and a pot-against-target bar in place of the team scoreboard strip.
- Question reveals show one count for the table, for example "5 of 7".
- The finale plays in this order: the pot against the target, then each living player's role one at a time, then the winners and best detective.
- The big screen must also work on a tablet in landscape, for a house with no TV to hand.

### The house rules page

The house rules page follows the rules-page requirements in section 5, with the party name as its title and this default wording.

**How to play**

1. Everyone plays at one table and builds one pot by answering questions on their phone.
2. One or two of you are traitors. You will be told how many. They do not know each other.
3. Before each round there is a 45-second "eyes down". Everyone studies the coming questions on their own phone. The traitors' phones also show the answers.
4. For each question the table has 40 seconds to talk it over and 15 more to answer in secret. You can answer at any point and change your mind until time runs out. Your answer is your own.
5. After each question the screen shows how many of you got it right. It never shows who.
6. After rounds 1 and 2 the table votes. Everyone must vote, and one player is banished. Run out of time and the game votes for you at random. If the vote is tied twice, the game picks between the tied players at random. A banished player's role is revealed.
7. Banished players stop answering, so every banishment makes the target harder to reach.
8. After round 3 the table chooses: end the game, or banish one more.

**How to win**

1. The pot must reach 550. If it falls short, everybody loses, traitors included.
2. If the pot reaches 550 and a traitor is still at the table, the traitors take it all.
3. If the pot reaches 550 and every traitor has been banished, the faithful share it.
4. If you are faithful: use what the traitors know, then find them before the end.
5. If you are a traitor: help the pot reach the target, and do not get caught. A small green tick marks the right answer on your phone. If you are the last traitor left and are banished at a round table, you secretly name a successor.
6. If you are banished: turn detective. Name the traitors correctly and you win best detective.

**House rules**

1. During eyes down, keep your eyes on your own phone.
2. Lying about your answers is allowed. Showing your screen as proof is not.
3. The host is playing too and knows nothing you do not.

### House party acceptance tests

House party mode is ready when a rehearsal with 7 simulated players runs from lobby to finale on one press of start, and every test below passes alongside the tests in section 8.

- [ ] A teams-mode session passes every test in section 8 unchanged.
- [ ] Over 1,000 draws with 5, 6, 7 and 8 players, the traitor count is right and the host is drawn at the same rate as any other player.
- [ ] In house party mode no client receives a role or a correct answer before it is due. Check the network traffic of the console and of the host's phone.
- [ ] Faithful and traitor eyes-down screens are identical until the control is held, and a traitor's phone holds no eyes-down answers once the phase ends.
- [ ] A banished traitor receives no answers in later eyes-down phases.
- [ ] A pot of 549 ends with no winner. A pot of 550 with one living traitor ends with that traitor holding 550.
- [ ] A pot of 550 with every traitor banished shows all the faithful as winners, including banished faithful.
- [ ] With 5 players, one banishment leaves four and no further vote runs.
- [ ] Replaying a finished house party opens a new lobby with the same players, host and party PIN, and every phone can join it in one tap.
- [ ] Over 700 replays of one game, every player is drawn as a traitor at the same rate, whatever their role was before.
- [ ] A replay uses none of the 11 questions just played, and the finished game's results do not change.
- [ ] Two replay requests at the same moment make one new game.
- [ ] No player's phone ever receives another player's link to the new game.
- [ ] A sealed set loads by code, and its questions never reach the host's browser before each question opens.
- [ ] Two blind draws on the same deployment share no questions while the bank has enough unused ones.
- [ ] A session named "Sam's house party" shows that name on the big screen lobby, every phone header, the join screen and the rules page, and a rename updates all four within a second.
- [ ] The host can start, pause, add time and skip from their phone, and the console shows no question content at any point.
- [ ] A rehearsal with 7 simulated players runs in 24 to 28 minutes and uses only the demo question set.

### Known drawbacks of house party mode

| Drawback | How the design handles it |
|---|---|
| The 550 target is an estimate | It is a setting, and rehearsal results should tune it |
| A neighbour could glance at a traitor's phone during eyes down | Answers show only while the control is held, and the house rules ask for eyes on your own phone |
| A banished player sits out part of a family game | The game lasts about 30 minutes, and banished players keep watching and make detective picks |
| With 5 players there is only one banishment | Accepted. The pot target carries the tension at that size. |
| The host cannot write or check the questions | A sealed set lets someone outside the game write them |
| Two traitors who do not know each other may vote each other out | Accepted. It is part of the fun. |

### Out of scope for house party mode

- More than 8 or fewer than 5 players.
- Teams within a house party.
- A games master who does not play. That host should run a teams-mode session instead.
- Advance briefing links.
