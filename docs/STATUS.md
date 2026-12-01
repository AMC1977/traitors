# Project status and handover

Last updated 1 Dec 2026. This file is the starting point for any new session. Read it first, then `docs/SPEC.md` (the original product spec) and `docs/TECH_SPEC.md` (the build contract). Where this file records a later decision, this file wins.

## What this is

**The Traitors Quiz**: a 30-minute party quiz for 8 to 24 people. Players use their own phones, the games master runs a console on a laptop, and a big screen shows the room. A few hidden traitors know every answer in advance and steal their team's pot if they survive to the end.

## Where it lives

- **Code:** GitHub `AMC1977/traitors`, branch `claude/great-mccarthy-6ek5l0`, draft pull request #1 (not yet merged to `main`).
- **Hosting:** Vercel project `traitors` (team `mccaffer`). Each push to the branch deploys a login-protected preview: https://traitors-git-claude-great-mccarthy-6ek5l0-mccaffer.vercel.app. Merging to `main` gives the public production address guests will use.
- **Database:** Supabase, connected through the Vercel integration. All Supabase variables are set for Production and Preview. `HOST_PASSCODE` is set in Vercel (sensitive; only the owner knows it).
- **Database schema:** `supabase/schema.sql`. Run in Supabase as of 1 Dec: everything up to and including the `player_inputs` table, `sync_player_tokens`, `submit_player_input`, `delete_player_inputs`, `sessions.inputs_max_at` and `submit_player_input_ordered`. The last block, `submit_player_input_capped`, was handed to the owner on 1 Dec; check with them that it has been run. The code falls back safely (to `_ordered`, then plain arrival times) if it hasn't. Schema changes must stay additive and idempotent, and the owner must run new SQL **before** the code that needs it is pushed.

## Routes

| Route | What |
|---|---|
| `/` | Landing page |
| `/host` | Games master console (passcode). Sessions list, setup tabs, run console, results and CSV |
| `/host/[id]/table` | Rehearsal table view: every simulated player's phone in a grid with role and an Auto toggle |
| `/screen/[token]` | Big screen for the TV |
| `/play/[token]` | Player phone (personal link: briefing before the lobby opens, then the game) |
| `/play?code=XXXXX` | QR rejoin: pick your name, wait for the games master to approve |
| `/rules`, `/rules/[code]` | Public rules page |

## Architecture in one paragraph

Next.js 15 App Router and TypeScript. One JSON document of game state per session, written with compare-and-swap. A **pure engine** in `src/lib/engine/` owns every rule (`tick` advances timers lazily, because Vercel has no background clock, so every request first ticks). The **only** way data leaves the server is the view functions in `src/lib/engine/views/`, which are built field by field so answers, roles and other players' inputs can't leak. Player inputs (answers, votes, picks, guesses) are validated on arrival and stored in their own `player_inputs` rows, then folded into the state with `applyInputs` (`src/lib/engine/inputs.ts`), so a last-second tap is never lost to a write conflict. Clients poll every second with a cheap "unchanged" fast path (`rev`, `inputs_rev`, `wake_at` columns). Storage is in `src/lib/store/` (Supabase, plus a file store for local runs and tests, used when Supabase variables are absent).

Key folders: `src/lib/engine` (rules, views, coach, bots), `src/lib/server` and `src/app/api` (HTTP), `src/lib/store` (storage), `src/components/play` (phone), `src/components/host` (console and table view), `src/components/screen` (big screen), `src/lib/questions` (starter and tie-break banks), `tests/` (vitest).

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
- **Guides:** `docs/GAMES_MASTER_GUIDE.md` and `docs/PLAYER_GUIDE.md`.

## Decisions on record

- Teams: minimum 4 players, no maximum (24 players in 3 teams can't fit the spec's "four to six").
- Big games (16 to 24 players, 3 teams) can run past 33 minutes, up to about 35. The owner accepted this.
- A traitor who leaves (is removed) during the finale holds nothing and is not revealed.
- Traitors see answers only in their pre-party briefing; the in-game answer aid exists but is off by default.

## Testing

- `npm test` runs 309 vitest tests: engine rules, leak tests on every view, store, API and client helpers. `npx tsc --noEmit` and `npx next build` must stay clean.
- An overnight deep test (rules fuzzing, security, browsers, load and a fact-check) found issues that were all fixed in commits `5e824a4` to `27b0a55`. The testers' scripts are in the session scratchpad and will not survive into a new session; the important cases were adopted into `tests/engine-fixes.test.ts`.
- **Final retest (1 Dec):** 400 fuzzed games with no endless tie-breaks, 0 lost acknowledged taps out of about 120,000, a monotonic poll cursor (equal cursors always gave identical views across about 7,400 responses), 27 of 27 targeted cases and 0 leaks. It found two last issues, both fixed in the commit after `3c515f4`: an on-time tap could get a false 409 because the store re-timed inputs past the deadline (now capped at deadline − 1 ms, first input per slot only), and an identical resend of a vote or decision returned a false "Too late" (now 200).
- **Input timing in one line:** each input is stored with `at = max(arrival, last stored + 1)` but never past its window's deadline, so the fold order is deterministic and an acknowledged on-time tap always counts. The view cursor is `inputs_rev × 1,000,000 + rev`.
- Not yet done: a full game by the owner on the live preview against real Supabase. Reads from Supabase are confirmed working; writes have only been tested against the file store.

## Before the party

1. Owner rehearsal on the preview (8 simulated players, Quick timings).
2. Merge pull request #1 to `main` to get the public address, and put it into `docs/PLAYER_GUIDE.md`.
3. Review the questions (`src/lib/questions/starter.ts` and `tiebreak.ts` were fact-checked; a human read-through is still wise).
4. Publish the briefings at least a day ahead and send each player their private link.

## How the build was run (useful for the next session)

- Work was split among agents by file ownership: engine; store, server and API; phone; console and big screen; plus separate reviewer and tester agents. Shared types live in `src/lib/types.ts`; change it additively.
- Never run `next dev` or `next build` inside the repo while another agent is doing the same. Test servers ran from a copy made with `tar` (`rsync` and `ss` aren't installed).
- The owner writes in U.K. English and prefers no em dashes in copy.
