# Christmas murder mystery: starting brief for the design spec

Working title: **Murder at Holly Lodge** (a placeholder; change it freely).

This is the starting brief, not the design. Take it into a new Claude Code session and ask for a full design spec, written in the style of `docs/SPEC.md` (the game) and `docs/TECH_SPEC.md` (the build contract), before any code is written. Section 9 lists what that session should produce.

The owner writes in U.K. English and wants no em dashes in any copy, spec or code comments.

## 1. The idea in one paragraph

A murder mystery for 5 to 8 people at home over Christmas, played round the table with phones and the TV. Everyone plays a character in a cosy, family-safe whodunnit. Each phone shows that player's secret character sheet, their private clues and their secret objectives. The TV shows the scene, the public clues and the timer. The evening runs in acts (roughly one per course of a meal, or one per hour), and at the end everyone accuses someone in secret. Then the TV plays the reveal. One player, the culprit, knows they did it and is trying to get away with it.

It is a sibling of the Traitors Quiz's **house party mode**, which already solves "one table of 5 to 8, a host who also plays, run from a phone, with hidden roles". Most of the plumbing exists. The new work is the game engine, the content format and one written case.

## 2. What to reuse from this repository

Read `docs/STATUS.md` first: it is the handover for the whole codebase. The pieces below carry over almost unchanged.

| Need | Already built | Where |
|---|---|---|
| Hosting, database, deploys | Vercel project `traitors`, Supabase, preview per branch | `docs/STATUS.md` "Where it lives" |
| One game per session, safe concurrent writes | One JSON state document per session, compare-and-swap on `version` | `src/lib/store/`, `src/lib/server/session.ts` |
| Timers without a server clock | Lazy `tick` on every request, `wake_at` column | `src/lib/engine/tick.ts`, TECH_SPEC §6.1 |
| Phones staying in sync | 1-second polling with an "unchanged" fast path on `rev` | `src/lib/client/pollCore.ts`, `usePoll.ts`, TECH_SPEC §7.3 |
| Secret information per player | Views built field by field, so nothing leaks | `src/lib/engine/views/`, TECH_SPEC §8 and §17.5 |
| Last-second taps never lost | Player inputs stored in their own rows, folded in later | `src/lib/engine/inputs.ts`, `player_inputs` table |
| Joining at the table | 5-letter join code, QR, pick your name, rejoin on a new phone | `src/lib/server/join.ts`, `src/components/play/HouseJoin.tsx` |
| Host who also plays | "I'm the host" plus a 4-digit party PIN, host panel on the phone | `src/components/play/HostPanel.tsx`, TECH_SPEC §17.7 |
| The TV | Big screen page per session, private token, QR footer, sound | `src/components/screen/` |
| Phones that stay awake | Wake lock, press-and-hold to reveal secrets | `src/components/play/useWakeLock.ts`, `useHold.ts` |
| Practising alone | Bots, rehearsal mode, table view of every phone | `src/lib/engine/bots.ts`, `/host/[id]/table` |
| Content written by someone who isn't playing | Author page, 6-letter code, private edit link | `/author`, `src/lib/server/author.ts` |
| "Not the same one twice" | Usage history table | `question_usage`, `store.getQuestionUsage()` |
| Abuse limits | Login, join and PIN rate limits | `src/lib/server/rateLimit.ts` and friends |
| Who hosted, from where | Hosted-from record on the console | `src/lib/engine/origins.ts` |

What does **not** carry over: everything quiz-specific in `GameState` (questions, slots, pots, teams, split or steal, tie-breaks, the scoring fractions) and most of the phone screens.

### Recommended shape (the design session should confirm or reject)

My recommendation is the **same repository and the same deployment, with a separate engine**:

- a new `MysteryState` type and a new pure engine in `src/lib/mystery/`, with its own views and its own bots. Don't bolt it onto `GameState`, which is already large and quiz-shaped.
- one shared `sessions` table, with a `game: 'quiz' | 'mystery'` field in the state document. The store interface (`src/lib/types.ts`, `Store`) is typed to `GameState` today and would need to become generic over the state type. That is the main refactor this project forces on the existing code.
- the existing console (`/host`) lists both kinds of game and creates either. The join, screen and play routes branch on `game`.

A fork into a new repository is the alternative. It is quicker to start but means fixing every infrastructure bug twice. I'd only fork if the design session finds the shared-store refactor touches too much of the quiz.

## 3. Constraints carried over

- **No background clock.** Vercel runs nothing between requests, so every timer is lazy. A mystery is mostly host-paced, which makes this easier, but any countdown must work through `tick`.
- **Phones poll once a second.** No websockets. Fine for a game where nothing needs sub-second timing.
- **Secrets are enforced in the views and nowhere else.** The culprit's identity, other players' character sheets, unrevealed clues and private messages must never be in any payload sent to the wrong phone. The design should say, field by field, who sees what in each act (the quiz does this in TECH_SPEC §8).
- **The engine is pure.** No I/O, no clock, no `Math.random`. Randomness comes in through `ctx.rng`, so a whole game replays from a seed in tests.
- **Schema changes are additive and idempotent**, and the owner runs new SQL in Supabase **before** the code that needs it is pushed.
- **Phones first.** Large text, one thing per screen, works one-handed with gravy on your fingers. iPhone Safari is the main target (`docs/IPHONE_CHECKLIST.md`).
- **Original content only.** No characters, settings or plots taken from existing boxed murder mystery games, films or books.

## 4. The game, as far as it is decided

These are the owner's starting points. The design session may challenge any of them, but should say so explicitly.

- **Players:** 5 to 8, all playing. One of them is also the host and runs the game from their phone with the party PIN, as in house party mode.
- **Length:** about 2 to 3 hours of real time, in 3 or 4 acts, so it can run across a Christmas dinner. Each act is opened by the host, not by a timer.
- **Tone:** cosy and Christmassy, suitable for grandparents and older children. A body off-stage, no gore, comic suspects, red herrings that are fun to chase.
- **Devices:** a phone each, plus the TV for the shared scene. It must still be playable if the TV isn't available, with everything shown on phones.
- **Winning:** the table wins if a majority accuse the right person. The culprit wins if they don't. Individual players also score for secret objectives (see 5.4), so nobody is idle if they are not the culprit.

## 5. Mechanics to design

The quiz engine already has most of these patterns in some form. The design should specify each one precisely.

### 5.1 Characters and briefings

Before the evening, each player gets a link to their character: name, who they are to the victim, what they are wearing (people love dressing up), what they want everyone to know, and what they are hiding. This is the quiz's pre-lobby briefing page, reused. The briefing must not reveal the culprit, even to the culprit, if the design decides the culprit learns it later.

### 5.2 Choosing the culprit

There are three options. The design must pick one.

1. The case fixes the culprit. This is simplest to write, but nobody can play the same case twice.
2. The engine draws the culprit at the start, from 2 or 3 characters the case was written to support, each with its own solution, motive and clue trail. This gives replay value.
3. The culprit draw covers every character. This is very hard to write well.

My recommendation is option 2. When the culprit learns their role is part of the same decision: at the start (they can lie from the first act), or only at the start of act 2 (more fun for the culprit, harder to write).

### 5.3 Clues

- **Private clues** arrive on one player's phone at the start of an act, and that player decides whether to share them. This is where the conversation comes from.
- **Public clues** appear on the TV when the host opens an act.
- **Clues that depend on who is playing.** With 5 players, the clues that belonged to the missing 6th, 7th and 8th characters must still reach someone, or the case becomes unsolvable. The content format has to express this. It is the hardest content problem here, and the design should solve it before any case is written.
- **Clues that depend on the culprit draw** (if option 2): the same clue slot shows different text depending on who did it.

### 5.4 Secret objectives

Each character has 1 to 3 secret objectives per act ("get someone to admit they were in the library", "make sure nobody finds out about the will"). The design needs to settle how they are scored. A player taps "done" and the table confirms at the end, or the host approves. A self-reported honour system is probably right for a family game.

### 5.5 Questioning and secrets during play

Options worth weighing:

- Everything spoken aloud, with the phone only as the script. This is the simplest option and the most sociable.
- Private messages between players through the app. This is more like The Traitors, but it pulls eyes down to phones at the dinner table.
- A limited number of "searches" per act, where a player taps a room or a person and gets a private clue back.

### 5.6 The accusation

At the end, everyone accuses in secret on their phone (the round-table vote, reused), optionally with a "how" and a "why" chosen from lists. The reveal on the TV goes step by step: vote totals, the accused, then the culprit's confession text, written as a short scene the host or culprit can read aloud. Then come the scores and awards ("best detective", "best liar", "best costume" voted by the table).

### 5.7 Host controls

The host needs: start, open next act, pause, undo the last step (refused once something secret is revealed, as in the quiz), kick or replace a player, take over a character for someone who leaves, and "skip to the reveal". The quiz's coach (TECH_SPEC §9) could give the host a line to read aloud at each step.

## 6. Content: the case format

The engine is the smaller job; the writing is the bigger one. The design should define a **case file format**: structured data (TypeScript like `src/lib/questions/starter.ts`, or JSON) that holds:

- the setting, the victim and the opening scene;
- characters, each marked core (always played) or optional (only with 6, 7 or 8 players);
- for each possible culprit, the motive, method, opportunity and the confession;
- the clues, each with the act it appears in, who receives it, any fallback recipient when that character isn't playing, and any variant text per culprit;
- secret objectives per character per act;
- the script lines the TV and host read at each step.

A **case checker** should run as a test. For every player count from 5 to 8 and every possible culprit, it checks:

- every clue reaches a player who is in the game;
- the real culprit can be deduced from the clues;
- no clue contradicts the solution;
- no character is left with nothing to do in any act.

This test is the content equivalent of the quiz's `tests/questions-bank.test.ts`.

Writing could follow the author page pattern: someone who isn't playing writes or edits a case at `/author` and gets a code. For the first version, one case written in the repository is enough.

**One complete case is part of the first release.** Without it nothing can be tested. It should be original, Christmassy and family-safe. One possible premise: snowed in at a country house on Christmas Eve, the host's eccentric great-uncle is found in the library, and everyone at the table had a reason to want his secret recipe or his will. Treat this as a starting suggestion, not a decision.

## 7. Rehearsal and testing

- **Bots** play every character so the owner can run a full evening alone in a few minutes. The quiz has this already (`src/lib/engine/bots.ts`, Quick timings, table view).
- **Engine tests** replay a whole game from a seed for each player count and each culprit, and check that the views never leak the culprit or anyone's private clues before they should.
- **A real-phone checklist** like `docs/IPHONE_CHECKLIST.md`.
- **A host guide and a player guide**, like `docs/HOUSE_PARTY_GUIDE.md`.

## 8. Open questions for the owner

The design session should ask these, or propose answers and flag them:

1. Does the culprit know from the start, or only from act 2?
2. How is the culprit chosen: fixed, drawn from 2 or 3, or drawn from anyone?
3. Are the acts tied to courses of a meal, with no timers? Or timed, with the host able to extend?
4. Is there private messaging between phones, or is everything spoken aloud?
5. Does the TV stay optional?
6. Are there costume and character packs to print or send in advance (PDF from the briefing page)?
7. How is it scored: one team result, individual points, or both?
8. How many cases at launch: one, or one plus a second to prove the format?
9. Should it live in the same console, or behind its own URL such as `/mystery`?
10. Does it get its own name and landing page, or sit under the Traitors Quiz site?

## 9. What the design session should produce

Ask it to write, in `docs/murder-mystery/`:

1. **`SPEC.md`**, the game: rules, flow of an evening, every screen on phone and TV, edge cases (someone leaves, someone arrives late, the culprit's phone dies), and the answers to section 8.
2. **`TECH_SPEC.md`**, the build contract, matching the depth of the quiz's: state type, phase machine, host and player actions, views and visibility per phase, storage and any new SQL, HTTP routes, the shared-store refactor and how the quiz is kept working through it, bots, tests and acceptance checks.
3. **`CASE_FORMAT.md`**: the case file format, the case checker's rules, and a worked example.
4. **A first case outline**: characters, culprit options, clue map per player count. The full text can be written once the format is fixed.
5. **A build plan in stages**, each one shippable and testable. For example: shared store refactor with the quiz still green; engine and views with bots; phone and TV screens; one case; rehearsal and guides.

Code starts once the owner has read and approved those five.
