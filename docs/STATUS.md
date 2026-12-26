# Project status and handover

Last updated 1 Dec 2026 (house party mode added). This file is the starting point for any new session. Read it first, then `docs/SPEC.md` (the original product spec) and `docs/TECH_SPEC.md` (the build contract). Where this file records a later decision, this file wins.

## What this is

**The Traitors Quiz**: a 30-minute party quiz played on phones with a big screen for the room. There are two kinds of game, chosen when a session is created:

- **Team party** (`mode: 'teams'`, the original): 8 to 24 people in 2 or 3 teams, a games master on a laptop console who does not play. A few hidden traitors know every answer in advance and steal their team's pot if they survive to the end.
- **House party** (`mode: 'house'`, added 1 Dec): one table of 5 to 8 friends or family, a host who plays and runs the game from their own phone, 1 or 2 traitors drawn at start who learn each round's answers during a 45-second "eyes down", and a shared pot that must reach a target (550) for anyone to win. See SPEC §9 and TECH_SPEC §17.

## Where it lives

- **Code:** GitHub `AMC1977/traitors`. Pull request #1 (team party and house party) was merged to `main` on 1 Dec; later work continues on `claude/great-mccarthy-6ek5l0` in new pull requests.
- **Hosting:** Vercel project `traitors` (team `mccaffer`). Each push to the branch deploys a login-protected preview: https://traitors-git-claude-great-mccarthy-6ek5l0-mccaffer.vercel.app. Production (from `main`) is public at https://thetraitorsquiz.vercel.app. The live address was changed on 20 Dec from `traitors-plum.vercel.app`, which still works, so links already sent do not break.
- **Database:** Supabase, connected through the Vercel integration. All Supabase variables are set for Production and Preview. `HOST_PASSCODE` is set in Vercel (sensitive; only the owner knows it).
- **Database schema:** `supabase/schema.sql`. **New for house party:** the last block adds `question_sets.meta` and the `question_usage` table. The owner ran it on 1 Dec. (Without it, blind draws ignore history and sealed sets fail with a clear message; everything else works.) Run in Supabase as of 1 Dec: everything up to and including the `player_inputs` table, `sync_player_tokens`, `submit_player_input`, `delete_player_inputs`, `sessions.inputs_max_at` and `submit_player_input_ordered`. The last block, `submit_player_input_capped`, was handed to the owner on 1 Dec; check with them that it has been run. The code falls back safely (to `_ordered`, then plain arrival times) if it hasn't. Schema changes must stay additive and idempotent, and the owner must run new SQL **before** the code that needs it is pushed.

## Routes

| Route | What |
|---|---|
| `/` | Landing page |
| `/host` | Games master console (passcode). Sessions list, setup tabs, run console, results and CSV |
| `/host/[id]/table` | Rehearsal table view: every simulated player's phone in a grid with role and an Auto toggle |
| `/screen/[token]` | Big screen for the TV |
| `/play/[token]` | Player phone (personal link: briefing before the lobby opens, then the game) |
| `/play?code=XXXXX` | QR rejoin: pick your name, wait for the games master to approve |
| `/rules`, `/rules/[code]` | Public rules page (`/rules?mode=house` for the generic house rules) |
| `/author`, `/author/[code]?key=` | Public page where someone who is not playing writes a sealed house-party question set and gets a code |

## Architecture in one paragraph

Next.js 15 App Router and TypeScript. One JSON document of game state per session, written with compare-and-swap. A **pure engine** in `src/lib/engine/` owns every rule (`tick` advances timers lazily, because Vercel has no background clock, so every request first ticks). The **only** way data leaves the server is the view functions in `src/lib/engine/views/`, which are built field by field so answers, roles and other players' inputs can't leak. Player inputs (answers, votes, picks, guesses) are validated on arrival and stored in their own `player_inputs` rows, then folded into the state with `applyInputs` (`src/lib/engine/inputs.ts`), so a last-second tap is never lost to a write conflict. Clients poll every second with a cheap "unchanged" fast path (`rev`, `inputs_rev`, `wake_at` columns). Storage is in `src/lib/store/` (Supabase, plus a file store for local runs and tests, used when Supabase variables are absent).

Key folders: `src/lib/engine` (rules, views, coach, bots), `src/lib/server` and `src/app/api` (HTTP), `src/lib/store` (storage), `src/components/play` (phone), `src/components/host` (console and table view), `src/components/screen` (big screen), `src/lib/engine/house.ts` (house party rules: start draw, blind draw, joining, finale), `src/lib/questions` (starter, demo and tie-break banks), `src/components/author` (sealed-set author page), `tests/` (vitest).

## Features built beyond the original spec

All agreed with the owner during the build:

- **Answer spread:** after each reveal, each team's anonymous split of answers (A/B/C/D counts) is shown on the big screen, on phones and in the round-table history. It never shows who.
- **Default timings:** 30 s discussion per question (spec said 40), 3 min round tables (spec said 2), 2 min debate before the final vote, a timed 2 min briefing. A default game runs about 31 minutes; the coach target is 31.
- **The banishment verdict** appears 2 s after the vote totals, automatically, even with manual reveals on.
- **Tie for first:**
  - with 2 or 3 tied parties: a **split-or-steal** showdown (75 s negotiation, 15 s secret choice). A team steals only if steal votes are more than half of its living members; no-shows count as split. One stealer takes the jackpot; clashing stealers get nothing and any splitter takes it; if everyone steals the crown passes down the leaderboard.
  - with 4 or more tied parties, or when the session uses number mode: a **closest-number tie-break**. A team's guess is the median of its members' guesses. If nobody guesses, the crown passes down. The tie-break question is never in any briefing and is guarded against answers shown earlier in the game.
- **Console:**
  - a **Your move** box at the top that names the one thing to do now, pulses amber when action is needed, and shows a single green button;
  - **roles shown openly by default**, with a "Hide roles" toggle (the owner's choice; the spec said hidden);
  - Undo is blocked once anything has been revealed.
- **Big screen:** a small rejoin QR code in the footer throughout the game.
- **Rehearsals:** simulated players (bots) with a per-player Auto toggle, **Quick timings** (a full game in about 9 minutes), and the table view.
- **Rejoin requests** show phone type, age and a "played before" badge. They are rate limited.
- **Guides:** `docs/GAMES_MASTER_GUIDE.md` and `docs/PLAYER_GUIDE.md` (team party), and `docs/HOUSE_PARTY_GUIDE.md` (house party: devices, host steps, player steps).

## House party mode (added 1 Dec 2026)

Built to SPEC §9 as written by the owner; the build contract is TECH_SPEC §17. Owner decisions taken during the build:

- Sealed sets are written on a separate public **author page** (`/author`), not in the console. The author gets a 6-letter code for the host and a private edit link (only a hash of the edit key is stored).
- The host becomes the host on their phone by tapping **"I'm the host"** on the join screen and entering the **party PIN**: 4 digits, made when the house party is created and shown on the console's Join tab (with a "New PIN" button). The same PIN takes the host back on a new phone. The owner chose this over the console passcode so a friend can host a house party without getting into the console's other sessions. Wrong PINs are capped at 20 per party per 10 minutes.
- House rehearsals have **7 bots, one of them the host**, on a fixed demo set (`src/lib/questions/demo.ts`) that real draws never use. They are driven from the console and table view and are not redacted.

Build decisions (mine, recorded in TECH_SPEC §17): eyes down doubles as the round card (no NEXT_UP before rounds); no BRIEFING phase (lobby straight to roles); a table votes only with 5 or more living; a sealed set is exactly 11 questions in play order; a blind draw takes 1 knowable + 3 unknowable in rounds 1 and 2 and 3 unknowable in round 3, least recently used first; pre-added names nobody claims are dropped by "start without them"; undo back to the lobby is refused once roles are drawn; the results CSV is locked until a real house game ends; the host may still skip eyes down (the "full 45 seconds" rule only stops it ending early when everyone is done).

The 550 target (700 until 26 Dec) is untested with real people. In bot rehearsals pots landed between about 360 and 750, so it does produce all three outcomes; tune it after a real rehearsal.

## Decisions on record

- Teams: minimum 4 players, no maximum (24 players in 3 teams can't fit the spec's "four to six").
- Big games (16 to 24 players, 3 teams) can run past 33 minutes, up to about 35. The owner accepted this.
- A traitor who leaves (is removed) during the finale holds nothing and is not revealed.
- Traitors see a small green tick beside the right answer during each question (setting `traitorTick`: always, hold or off; always by default, chosen 26 Dec).

## Compulsory votes, successors and the host skip (26 Dec)

Product rules: SPEC sections 2, 3 and 9. Build notes: TECH_SPEC section 19. Both modes:

- Everyone votes. Missing voters are named on the big screen for 20 s, then the game votes for them at random. A second tie is a random draw between the tied players. Every round table banishes one player per voting team.
- A traitor banished at round table 1 or 2 secretly names a successor (in a house party, only the last traitor left, because replacing both made the table impossible to clear). Everyone then checks their role. This replaced the random recruit of 6 Dec.
- Phones take answers from the moment the question appears. Once everyone is in, the host can skip straight to the reveal.
- The green tick on traitors' phones, and a role reveal that fills the screen.

Consequences worth knowing: a team of four is always down to two after two round tables, so it never reaches the final vote. A house party of five holds one vote, of six two, and only seven or eight can reach the final vote.

## Modifications (6 Dec)

From two play-throughs of the team game: `docs/MODIFICATIONS.md` (the list and the owner's choices), build notes in TECH_SPEC §18. In short: +150 for catching a traitor; a secret recruit once every traitor is caught; jurors keep answering and predict banishments; eyes down as an option for team parties; at most three year questions a game; 29 new estimation and "which is true" questions (bank 112); honest rules text for forced draws; end-of-game awards and each player's record; 45 s discussion in round 3; per-juror pick limits; new team sessions start with the starter bank. A default team game is now 32:26 (target 32), or 34:41 with eyes down (target 35).

## Question bank and Christmas toggle (6 Dec)

- The 100 suggested questions in `docs/QUESTION_SUGGESTIONS.md` were fact-checked and added: the starter bank is now 212 (61 knowable, 29%), all family-safe. New ids follow the old ones, so the usage history of the first 112 is kept.
- New setting `christmasQuestions` (absent = on). The console has an **Include Christmas questions** tick box on the house party Questions tab and a **Christmas questions** tick box next to **Fill empty slots** for team parties. When off, the blind draw and auto-fill skip questions themed `christmas` (auto-fill uses one only if nothing else fits; the blind draw ignores the setting if fewer than 11 would remain). Slots the host fills by hand are not touched.

## Live database lessons (5 Dec)

- Every answer on the live site failed with `column s.inputs_max_at does not exist`: the ordered submit functions were installed but that column was not. Tests and browser runs had only ever used the file store. Fixes: run `supabase/schema.sql` (safe to re-run); the store now falls back to the plain submit when a function's column is missing; and the console runs a **database self-check** (every expected table, column and function, in `src/lib/store/schemaCheck.ts`) and shows a problem message on the sessions list and in every session's coach when anything is missing. Functions are checked by the read-only `traitors_schema_check()` helper at the end of `schema.sql`; columns by empty selects, which work even before that helper is installed.
- When code needs new SQL, add it to `schema.sql` **and** to `EXPECTED_COLUMNS` / `EXPECTED_FUNCTIONS`, so the console warns until the owner has run it.
- Real-phone checks that a laptop cannot do: `docs/IPHONE_CHECKLIST.md` (press-and-hold on iPhone Safari, screen staying awake, lock/unlock, network switch).
- The console passcode (`HOST_PASSCODE` in Vercel) was changed by the owner's request on 5 Dec and production redeployed.

## Fresh questions for repeat games (added 20 Dec 2026)

- The starter bank is now 487 questions (126 knowable, 361 unknowable). The 275 new ones are appended after the old 212, so ids and the usage history are unchanged. A second reviewer fact-checked the 246 general ones and its corrections were applied.
- 29 of the new questions are current affairs from 20 Nov to 20 Dec 2026, tagged `current-affairs` (`CURRENT_AFFAIRS_THEME` in `src/lib/questions/starter.ts`). Each was checked against news reports found by web search. They date quickly: review or delete that block every few months.
- Team parties now remember what they played. "Fill empty slots" picks questions never played on this console first, then the longest unplayed, and "Pick a fresh set" swaps all eleven. Questions are recorded when a team party is published or started (rehearsals never count). The history is the same `question_usage` table the house party blind draw uses, so the two modes avoid each other's questions too. No new SQL.
- A session copies its question pool when it is created, so only parties created after this deploy see the bigger bank.
- With 361 unknowable questions and nine used per game, a console gets about 40 games before a repeat.

## Hosted-from record (added 20 Dec 2026)

The owner asked for the host name, IP address and MAC address of each hosted session. A browser sends neither a device name nor a MAC address, so the build records what a server can see: **IP address, device type, rough location and time**.

- Recorded for the console that creates (or duplicates) a session, and for a house party host's phone each time it joins with the party PIN (the newest 10, repeats from the same address and device collapse). Guests' addresses are not kept.
- Stored in the session's own state (`GameState.origins`), so it needs no new SQL and is deleted with the session. Helpers: `src/lib/engine/origins.ts` and `src/lib/server/origin.ts`.
- Shown only in the console: a "Hosted from" card on the Setup and Results tabs, and "from …" on each line of the sessions list. It is never in a player view, the big screen, the event log or the results CSV (`tests/api-origins.test.ts` checks this).
- The location comes from Vercel's own request headers and is blank elsewhere. The raw User-Agent is not stored, only the short label already used for rejoin requests.
- An IP address is personal data under UK GDPR. SPEC section 7 now says what is kept. The console has one shared passcode, so the record shows where a session was created from, not who created it.

## Testing

- `npm test` runs 414 vitest tests (the 26 December rules are in `tests/engine-rules.test.ts`): engine rules, leak tests on every view, store, API and client helpers. `npx tsc --noEmit` and `npx next build` must stay clean.
- An overnight deep test (rules fuzzing, security, browsers, load and a fact-check) found issues that were all fixed in commits `5e824a4` to `27b0a55`. The testers' scripts are in the session scratchpad and will not survive into a new session; the important cases were adopted into `tests/engine-fixes.test.ts`.
- **Final retest (1 Dec):** 400 fuzzed games with no endless tie-breaks, 0 lost acknowledged taps out of about 120,000, a monotonic poll cursor (equal cursors always gave identical views across about 7,400 responses), 27 of 27 targeted cases and 0 leaks. It found two last issues, both fixed in the commit after `3c515f4`: an on-time tap could get a false 409 because the store re-timed inputs past the deadline (now capped at deadline − 1 ms, first input per slot only), and an identical resend of a vote or decision returned a false "Too late" (now 200).
- **Input timing in one line:** each input is stored with `at = max(arrival, last stored + 1)` but never past its window's deadline, so the fold order is deterministic and an acknowledged on-time tap always counts. The view cursor is `inputs_rev × 1,000,000 + rev`.
- Not yet done: a full game by the owner on the live preview against real Supabase. Reads from Supabase are confirmed working; writes have only been tested against the file store.

## Before the party

1. Owner rehearsal on the preview (8 simulated players, Quick timings).
2. ~~Merge pull request #1 to `main`.~~ Done 1 Dec: the live address is **https://thetraitorsquiz.vercel.app** (console `/host`, players `/play`), and it is in both player guides.
3. Review the questions (`src/lib/questions/starter.ts` and `tiebreak.ts` were fact-checked; a human read-through is still wise).
4. Publish the briefings at least a day ahead and send each player their private link.

## How the build was run (useful for the next session)

- Work was split among agents by file ownership: engine; store, server and API; phone; console and big screen; plus separate reviewer and tester agents. Shared types live in `src/lib/types.ts`; change it additively.
- Never run `next dev` or `next build` inside the repo while another agent is doing the same. Test servers ran from a copy made with `tar` (`rsync` and `ss` aren't installed).
- The owner writes in U.K. English and prefers no em dashes in copy.
