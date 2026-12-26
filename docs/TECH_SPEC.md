# The Traitors Quiz: technical specification (build contract)

Status: FROZEN contract for build agents A, B, C. Product rules: `docs/SPEC.md` (cited as §n). Shared types: `src/lib/types.ts` (frozen, owned by the spec agent). Where this document and SPEC.md differ, this document wins; every such choice is listed in §2. **§19 (26 December) wins over everything before it**: votes for nobody, abstentions, the recruit, the answer aid and the role check on the round card are gone.

Stack: Next.js 15 App Router, React 19, TypeScript strict, vitest (`tests/**/*.test.ts`, node env), `@supabase/supabase-js`, `qrcode`. Install nothing else. Path alias `@/*` = `src/*`.

---

## 1. Ownership and file layout

Every file has exactly one owner. Do not create or edit files outside your list, except new files inside your own directories. `src/app/layout.tsx`, `src/app/globals.css` and `src/lib/types.ts` are frozen (owner: spec). B and C style with CSS Modules (`*.module.css`) colocated in their own directories; they may use the CSS variables already in `globals.css` (`--bg`, `--fg`, `--muted`).

### Agent A: engine, store, API, SQL, question bank, tests

| Path | Content |
|---|---|
| `src/lib/engine/index.ts` | Re-exports the public engine API (§6) |
| `src/lib/engine/fraction.ts` | Fraction maths (§5.4) |
| `src/lib/engine/rng.ts` | `mulberry32(seed): Rng`, `hash01(s: string): number` (FNV-1a 32-bit / 2^32), `shuffle`, `pick` |
| `src/lib/engine/replay.ts` | `buildReplay`, `markReplayed`: a finished game's players in a new one (SPEC 3 "Replay"). `GameState.replay` holds the links and is server only |
| `src/lib/engine/create.ts` | `createSession`, `createRehearsal`, `duplicateSession` |
| `src/lib/engine/setup.ts` | roster, teams, settings, questions, slots, rules template |
| `src/lib/engine/publish.ts` | publish, unpublish, redraw, traitor draw, replacement, open lobby |
| `src/lib/engine/phases.ts` | durations, transition graph, `enterPhase`, beats, `describeNext` |
| `src/lib/engine/actions.ts` | host game controls and player actions |
| `src/lib/engine/tick.ts` | `tick` |
| `src/lib/engine/votes.ts` | tally and resolution |
| `src/lib/engine/finale.ts` | steal, leaderboard, detective |
| `src/lib/engine/bots.ts` | rehearsal bot step |
| `src/lib/engine/views/player.ts`, `views/screen.ts`, `views/host.ts`, `views/common.ts` | projections (§8) |
| `src/lib/engine/coach/index.ts`, `coach/sayThis.ts`, `coach/projection.ts` | coach (§9) |
| `src/lib/engine/csv.ts` | `resultsCsv(state): string` (§13) |
| `src/lib/engine/questionsParse.ts` | `parseQuestionRows(text): { questions: QuestionInput[]; errors: ImportError[] }` (§14) |
| `src/lib/rules.ts` | `DEFAULT_RULES_TEMPLATE`, `rulesNumbers(state \| null)`, `renderRules(template, numbers)` |
| `src/lib/questions/starter.ts` | `STARTER_QUESTIONS: Question[]`, `STARTER_SET: QuestionSet` (§14) |
| `src/lib/store/index.ts` | `getStore(): Store` (env selection, memoised) |
| `src/lib/store/supabase.ts`, `src/lib/store/file.ts` | implementations (§12) |
| `src/lib/server/auth.ts` | host cookie, player token/device extraction |
| `src/lib/server/session.ts` | `loadTicked`, `mutateSession` (CAS loop) |
| `src/lib/server/http.ts` | `json()`, `apiError()`, body parsing |
| `src/app/api/**/route.ts` | every route in §7 |
| `supabase/schema.sql` | §12.1 verbatim |
| `tests/*.test.ts` | §16 |

### Agent B: player phone, rules page, shared client helpers

| Path | Content |
|---|---|
| `src/lib/client/usePoll.ts` | polling hook (§7.3), used by B and C |
| `src/lib/client/countdown.ts` | countdown helpers (§7.3), used by B and C |
| `src/lib/client/device.ts` | `getDeviceId()`, token storage helpers |
| `src/app/play/page.tsx` | QR join: code entry, pick name, wait for approval |
| `src/app/play/[token]/page.tsx` | personal link: briefing then game |
| `src/components/play/**` | phone screens |
| `src/app/rules/page.tsx`, `src/app/rules/[code]/page.tsx`, `src/components/rules/**` | rules page and the reusable rules renderer used by the overlay |
| `tests/client-*.test.ts` | pure helper tests (countdown, offset, backoff) |

### Agent C: host console, big screen, landing page

| Path | Content |
|---|---|
| `src/app/page.tsx` | landing: links to /host, /rules, a "join a game" code box -> `/play?code=XXXXX` |
| `src/app/host/page.tsx` and `src/app/host/**` | passcode login, sessions list, setup tabs, run console, results + CSV download |
| `src/components/host/**` | console components |
| `src/app/screen/[screenToken]/page.tsx`, `src/components/screen/**` | big screen |

B and C never import from `src/lib/engine`, `src/lib/store` or `src/lib/server`. They talk to the server only through §7 and use only `@/lib/types` plus (C) `@/lib/client/usePoll` and `@/lib/client/countdown`.

---

## 2. Decisions (where SPEC.md is silent, ambiguous or contradictory)

1. **Run length** = `settings.lobbyBudgetSeconds` (180) + (time of ENDED entry − time of START). The lobby is host-driven and untimed, so it is counted at its planned 3 minutes. SPEC's 31-minute figure = 3 min lobby + 28 min from start; §11 shows the defaults give 30:15 for 8 players.
2. **BRIEFING is a timed phase** (120 s) after START and before ROLES: the big screen shows the rules one section at a time and the coach shows the rules script. SPEC "Briefing and roles: 2 min" becomes 3 min (BRIEFING 120 + ROLES 60) to land the run in range.
3. **Table 3 (final vote)** = NEXT_UP card → TABLE_DISCUSS (60 s, `finalDiscussSeconds`) → FINAL_DECISION (20 s) → FINAL_DECISION_REVEAL (2 beats) → [TABLE_VOTE → TABLE_REVOTE? → TABLE_REVEAL for teams that chose banish] → NEXT_UP(finale).
4. **Next-up cards** (5 s, phase NEXT_UP) before each round (3), each held table (up to 3) and the finale (1). A table no team is eligible for is skipped together with its card.
5. **Reveal beats** are server sub-steps of TABLE_REVEAL / FINAL_DECISION_REVEAL / FINALE with their own timers (§3.5). `manualReveals` makes every beat untimed (waits for `next`).
6. **Team size**: minimum 4 per team to publish/start; no maximum (24 players in 3 teams = 8 each, which SPEC's "four to six" cannot satisfy). Team sizes differing by more than one is a warning, not a block.
7. **Starting size** is frozen when question 1's DISCUSS is entered (count of `active` members). Players removed before that reduce it; players removed after it do not (§3 "starting size stays the same").
8. **Late arrival**: `add_player` after publish creates a faithful player with a token. Before question 1 opens they are `active`; after, `watcher` (watches, never scores, votes or holds points).
9. **Removed players** are not on the jury and hold nothing. A removed traitor is never revealed.
10. **Public traitor count** (`publicTraitorCount`) = non-removed traitors at START (after any replacement). Before START, rules/briefing show the draw count. Jury `maxPicks` = publicTraitorCount − traitors already revealed.
11. **Replacement traitor** may be appointed in status published or lobby, or in BRIEFING/ROLES. Engine picks at random among eligible faithful unless `playerId` is given. The replacement's ROLES screen carries the briefing questions with answers (SPEC §3).
12. **Votes and final decisions lock** on submission (one per player per stage). Answers can be changed until the window closes. Jury picks change freely until FINALE is entered.
13. **Non-voters**: count as NOBODY when NOBODY is an option; otherwise (table 3, or a revote whose tied set excludes NOBODY) they abstain. Table 3 main vote with every option tied (including all-zero) → revote among all tied; a revote tie → nobody banished (SPEC's "still tied, nobody" overrides "no nobody option").
14. **Final decision**: team banishes iff `banishCount * 2 > living`; non-choosers count as "end". Teams with < 3 living are not eligible (sit out).
15. **Best detective**: needs at least one juror with ≥ 1 correct pick; else "no award". Tie → earliest `JuryPick.updatedAt`.
16. **Leaderboard ties** use exact fractions. Rank = 1 + number of entries with strictly more points. Every rank-1 entry is a winner.
17. **Roles revealed at the finale**: surviving traitors' `roleRevealedAt` is set on their team's VERDICT beat; on ENDED, all traitors are revealed.
18. **Rejoin always needs host approval** (QR flow), even for a player who has never opened their link. Approval hands that device the player's existing token and makes it the active device.
19. **Tokens** are created at first publish (or on late add) and never rotate; unpublish withdraws the briefing content but keeps the token, so links sent stay valid.
20. **Republish without redraw** keeps every existing player's role (new players are faithful); if the traitor limits no longer hold it fails with `validation` ("redraw needed"). Option shuffles are kept for questions whose `contentHash` is unchanged; changed or new questions are reshuffled; `publish.revision` increments only if the play questions differ, and `questionsChanged` then shows a notice to traitors.
21. **Polling revision**: the poll cursor is `state.rev` (bumped by every engine change except presence writes), not the storage `version`, so presence writes do not defeat `?since=`. The host endpoint ignores `since`.
22. **Undo** is one level deep and returns to the previous phase, paused (§4.4).
23. **Rehearsal bots act late in each window** (60–98% of it), so a rehearsal runs at close to full timer length (§10).
24. **Host passcode fallback**: if `HOST_PASSCODE` is unset and `NODE_ENV !== 'production'`, the passcode is `traitors`. In production an unset passcode returns `config` (500).
25. **Answers and votes cast while paused are accepted** (the window is frozen, not closed).
26. **Rules wording**: template stored per session (`rulesTemplate`, null = default); placeholders listed in `RulesTemplate`. Rendering is server-side; clients receive rendered rules. `DEFAULT_RULES_TEMPLATE` = SPEC §5 default wording (sections "How to play", "How to win", "House rules") with numbers replaced by placeholders: "40 seconds" → `{discussSeconds} seconds`, "15 seconds" → `{answerSeconds} seconds`, how-to-play item 2 begins "There are {traitors} traitors." and item 4 of how-to-play mentions `{questions}` questions in three rounds, the last worth {round3Multiplier}x. `{traitors}` = 0 renders as "2 to 4".
27. **Sound effects** are played by the big screen when `settings.soundOn`; the console mute is `update_settings { soundOn }`.

---

## 3. Lifecycle and phase state machine

### 3.1 Session status vs game phase

| `status` | `phase` | Meaning | Left by |
|---|---|---|---|
| `setup` | null | Editing roster, teams, questions, settings | `publish` → published |
| `published` | null | Roles drawn, questions locked, briefings live | `unpublish` → setup; `open_lobby` → lobby |
| `lobby` | `LOBBY` | Briefing answers gone; phones join; QR on screen | `start` (or `next`) → in_game |
| `in_game` | `BRIEFING` … `FINALE` | Automatic running | last FINALE beat → ended |
| `ended` | `ENDED` | Results frozen | (terminal; delete session) |

Lobby cannot be closed again. Undo from BRIEFING returns to lobby/LOBBY.

### 3.2 Transitions

`i` = question index 0..10. Round of `i`: `SLOT_ROUNDS[i]`. Last question of round: i ∈ {3, 7, 10} → table t = 1, 2, 3.

| From | Exits when | To | Effects |
|---|---|---|---|
| LOBBY | host `start` passes start check | BRIEFING | status in_game, `startedAt`, freeze `publicTraitorCount` |
| BRIEFING | timer | ROLES | |
| ROLES | every `active` player confirmed, or timer | NEXT_UP(round 1) | |
| NEXT_UP(round r) | timer | QUESTION_DISCUSS(first i of r) | |
| QUESTION_DISCUSS(i) | timer | QUESTION_ANSWER(i) | on entering i=0: freeze every `team.startingSize`, set `q1OpenedAt` |
| QUESTION_ANSWER(i) | every `active` player answered i, or timer | QUESTION_REVEAL(i) | score i (§5.4), push `QuestionResult` |
| QUESTION_REVEAL(i) | timer | i ∉ {3,7,10}: QUESTION_DISCUSS(i+1). Else table t: if held → NEXT_UP(table t); else t<3 → NEXT_UP(round t+1), t=3 → NEXT_UP(finale) | before choosing: build `TableRecord` for t (eligibility = ≥3 `active`); `held = any eligible` |
| NEXT_UP(table t) | timer | TABLE_DISCUSS(t) | |
| TABLE_DISCUSS(1\|2) | timer | TABLE_VOTE(t) | set `voting = eligible`, `options` per voting team |
| TABLE_DISCUSS(3) | timer | FINAL_DECISION | |
| FINAL_DECISION | every `active` member of eligible teams chose, or timer | FINAL_DECISION_REVEAL | resolve each eligible team's choice (§5.6); `voting = choice==='banish'`; skipReason 'chose_end' |
| FINAL_DECISION_REVEAL | 2 beats (one timed step of 2×`revealBeatSeconds`) | any voting team → TABLE_VOTE(3); else NEXT_UP(finale) | set options (no NOBODY) |
| TABLE_VOTE(t) | every `active` member of voting teams voted, or timer | any voting team tied → TABLE_REVOTE(t); else TABLE_REVEAL(t) | resolve main (§5.5) |
| TABLE_REVOTE(t) | every `active` member of revoting teams voted, or timer | TABLE_REVEAL(t) | resolve revote |
| TABLE_REVEAL(t) | last beat ends | t<3 → NEXT_UP(round t+1); t=3 → NEXT_UP(finale) | beats (§3.5) |
| NEXT_UP(finale) | timer | FINALE | lock jury picks; compute `FinalResults` (§5.7) |
| FINALE | last beat ends | ENDED | status ended, `endedAt`; all traitors `roleRevealedAt` |

Every transition: `phase.seq++`, `enteredAt = startedAt = at`, new `durationMs`/`endsAt`, `pausedAt = null`, `waitingForHost = false`, take the undo snapshot (§4.4), `rev++`, log `phase_enter`.

**Transition time `at`**: on timer expiry `at = previous endsAt` (so lazy ticking never stretches the schedule); on early exit `at = max(at of the actions that completed the condition)`; on host `next`/`start` `at = now`.

### 3.3 Durations (seconds, from `Settings`)

| Phase | Duration | Early exit (autoRun only) |
|---|---|---|
| LOBBY | untimed | — |
| BRIEFING | `briefingSeconds` 120 | — |
| ROLES | `rolesSeconds` 60 | all active confirmed |
| NEXT_UP | `nextUpSeconds` 5 | — |
| QUESTION_DISCUSS | `discussSeconds` 40 | — |
| QUESTION_ANSWER | `answerSeconds` 15 | all active answered |
| QUESTION_REVEAL | `revealSeconds` 15 | — |
| TABLE_DISCUSS t=1,2 | `tableDiscussSeconds` 120 | — |
| TABLE_DISCUSS t=3 | `finalDiscussSeconds` 60 | — |
| TABLE_VOTE | `voteSeconds` 30 | all active in voting teams voted |
| TABLE_REVOTE | `revoteSeconds` 20 | all active in revoting teams voted |
| FINAL_DECISION | `finalDecisionSeconds` 20 | all active in eligible teams chose |
| FINAL_DECISION_REVEAL | 2 × `revealBeatSeconds` | — |
| TABLE_REVEAL | per beat `revealBeatSeconds` 6 | — |
| FINALE | per beat `units × finaleBeatSeconds` (10) | — |
| ENDED | untimed | — |

Timer settings are read when a phase or beat is entered; changing them never alters the running step.

### 3.4 Who sits out

- Tables 1, 2: team eligible iff ≥ 3 `active` members when the table record is built (end of QUESTION_REVEAL of i=3/7). Ineligible: `skipReason 'two_left'`, phones show "your team sits out", screen shows "sits out".
- Table 3: eligible iff ≥ 3 active. Eligible teams discuss and decide; only teams whose choice is banish vote. Others `skipReason 'chose_end'`.
- No eligible team → `held:false`, skip card and table.

### 3.5 Beats

TABLE_REVEAL `tableBeats` built at entry: `[INTRO]`, then for each voting team in `teams` order: `VOTES, NAME` and, if outcome is banish, `PAUSE, ROLE`. Each beat `revealBeatSeconds`.
- Entering NAME (banish): player `status='banished'`, `banishedAt`, `banishedAtTable`; remove that id from all jury picks. Log.
- Entering ROLE: `roleRevealedAt = at`; if a traitor, trim jury picks over the new `maxPicks` (drop from the end, `updatedAt` unchanged).

FINALE `finaleBeats` built at entry: `INTRO(2)`, for each team in order `ASK(1), PAUSE(1), VERDICT(1), POT(1)`, then `LEADERBOARD(3), WINNER(1), DETECTIVE(1)`. Entering VERDICT sets `roleRevealedAt` for that team's living traitors.

FINAL_DECISION_REVEAL is a single step (no beat list) of 2 × `revealBeatSeconds`.

Beat advance = same rules as phase advance (timer, `next`, `end_now`), increments `beatIndex`, resets `startedAt/durationMs/endsAt`, `rev++`, no new undo snapshot, `phase.seq` unchanged. With `manualReveals`, beats (and FINAL_DECISION_REVEAL) have `durationMs = endsAt = null` and wait for `next`.

### 3.6 Manual running

`autoRun=false`: timers still run and still close input windows, but on expiry the step sets `waitingForHost=true` (`rev++`) and waits for `next`; early exits do not advance. `autoRun=true` + `manualReveals=true`: only beat steps wait.

---

## 4. Host controls

| Action | Allowed | Effect |
|---|---|---|
| `start {force}` | status lobby | Start check (§5.1). If any `active` player has `joinedAt=null` and `!force` → `confirm_required` (message lists names). Else → BRIEFING at now. |
| `next` | LOBBY (= start without force), any in-game phase/beat | Advance one step at `now` (beat phases: next beat). Clears pause. |
| `end_now` | timed step | Unpause if paused; `endsAt = now`; then tick (autoRun advances; manual sets waiting). Closes input windows. |
| `pause` | timed step, not paused, not waiting | `pausedAt = now` |
| `resume` | paused | `endsAt += now − pausedAt; pausedAt = null` |
| `add_time {seconds=15}` | timed step (1..300 s) | Running/paused: `endsAt += s; durationMs += s`. Waiting: `startedAt = now; durationMs = s*1000; endsAt = now + s; waitingForHost = false`. |
| `undo` | `canUndo` | §4.4 |

### 4.4 Undo

- Every phase transition (not beats) stores `undo = { takenAt: at, phaseSeq: leaving seq, remainingMs: max(0, endsAt − at) or 0, state: <whole state minus log/undo/joinRequests/coachDismissed> }` taken **before** applying the transition.
- `canUndo` iff `undo != null`, status in_game, phase not ENDED, and no Answer / Vote / FinalDecision / JuryPick change / roleConfirmedAt has `at >= phase.enteredAt` (for jury picks: `updatedAt`).
- Undo restores `undo.state`, then re-applies current values for: every player's `name`, `token`, `activeDeviceId`, `lastSeenAt`, `joinedAt`, `briefingOpenedAt`; players added since the snapshot (appended unchanged); `settings`; `rulesTemplate`; `joinRequests`; `log`; `coachDismissed`; `screenLastSeenAt`. Then the restored step is **paused**: `startedAt = now`, `endsAt = now + max(remainingMs, 10000)`, `durationMs = endsAt − startedAt`, `pausedAt = now`, `waitingForHost=false`. `undo = null`, `rev++`, log `undo`.
- Undo from BRIEFING returns to status lobby / LOBBY.

---

## 5. Game rules as algorithms

### 5.1 Checks

Publish check (status setup): 8–24 non-removed players; 2–3 teams, each ≥ 4 players; names unique (case-insensitive, trimmed, 1–24 chars); all 11 slots filled with a pool question having 4 non-empty distinct options; traitor draw feasible (§5.2). Warnings: team sizes differ by > 1; a round with no knowable or no unknowable question.

Start check (status lobby): published; ≥ 8 `active` players; every team ≥ 4 `active`. Warning: fewer than 2 non-removed traitors (coach offers replacement).

### 5.2 Teams and traitor draw

- Default counts: players 8–11 → 2 teams / 2 traitors; 12–15 → 3 / 3; 16–24 → 3 / 4. Under 8 → 2 / 2. Override within 2–3 teams, 2–4 traitors.
- Team defaults by index: `Red #e5484d`, `Blue #3e63dd`, `Green #30a46c`.
- Balanced assignment (`set_roster`, `shuffle_teams`, `set_team_count`): shuffle players with rng, deal round-robin; sizes differ by ≤ 1.
- Per-team traitor cap: `cap(size) = min(2, ceil(size/2) − 1)` (size 4 → 1, 5 → 2, 6+ → 2). Feasible iff Σ cap ≥ K.
- Draw: rejection sampling. Repeat up to 10 000 times: choose K distinct players uniformly from non-removed players; accept if every team's traitors ≤ cap(team size). (Uniform over valid assignments.)
- Move after publish (published/lobby): allowed iff the destination and source teams still satisfy caps; not allowed in_game.

### 5.3 Publishing

- `publish` (setup): run check; first publish draws roles; republish keeps roles (§2.20). Build `playQuestions` (shuffle options per question, keep previous shuffle where `contentHash` unchanged); value = base (rounds 1–2) or base × multiplier (round 3); create tokens for players without one; status published; log.
- `unpublish` (published): status setup; roles, tokens, `playQuestions` kept (playQuestions rebuilt at next publish); questions unlocked.
- `redraw_roles` (setup with roles, or published): new draw; all `roleConfirmedAt` cleared; log.
- `open_lobby` (published): status lobby, phase LOBBY (untimed), `lobbyOpenedAt`.
- Questions (`load_question_set`, `import_questions`, `upsert_question`, `delete_question`, `set_slot`, `move_slot`, `auto_fill_slots`) only in setup → else `wrong_status`. `teamCount`, `traitorCount`, `baseQuestionValue`, `round3Multiplier` only in setup.
- `auto_fill_slots`: fill empty slots from unslotted pool questions: rounds 1, 2 aim for 1 knowable + 3 unknowable each; round 3 unknowable only; fall back to any.

### 5.4 Scoring and fractions

- `gcd(a,b)` Euclid on non-negative ints. `norm({num,den})`: den > 0; g = gcd(|num|, den) (g = den when num = 0); return `{num/g, den/g}` (zero = `{0,1}`).
- `add(a,b) = norm(a.num*b.den + b.num*a.den, a.den*b.den)`; `div(a, n) = norm(a.num, a.den*n)`; `cmp(a,b) = sign(a.num*b.den − b.num*a.den)`; `display(a) = Math.floor((2*a.num + a.den) / (2*a.den))` (half up).
- On entering QUESTION_REVEAL(i): for each team, `living` = team members with status active at `at`; `correct` = living members whose Answer for i has `correct`; `gained = norm(value * correct, startingSize)`; `pot = add(pot, gained)`. (4-team, 3 correct, 100 → 75. Same team after a banishment, 3/3 correct → 75.)
- Answer accepted iff phase QUESTION_ANSWER with `questionIndex === i`, player active, not `waitingForHost`, and (`pausedAt != null` or `now < endsAt`). Else `too_late` (if the window for i has passed) or `wrong_phase`. Upsert; `correct = option === correctIndex`.

### 5.5 Round-table vote resolution (per voting team)

- Options: tables 1–2: living teammates + NOBODY; table 3: living teammates. A voter's offered options exclude themself.
- Vote accepted iff phase TABLE_VOTE (stage main) / TABLE_REVOTE (stage revote) for that table, voter active, team voting (revote: team revoting), target in offered options, no existing vote for (player, table, stage), and window open (as answers). Errors: `not_allowed` (banished, self, not voting team), `wrong_phase`, `too_late`, `validation`.
- Tally: every option starts at 0; add each cast vote; each active non-voter adds 1 to NOBODY if NOBODY is an option, else abstains.
- Top = options with max votes. One top: NOBODY → `{nobody, most_votes}`; player → `{banish}`. Several tops → `revoteOptions = tops` (team revotes).
- Revote: tally over `revoteOptions` with the same non-voter rule. One top → as above. Tie → `{nobody, tie_after_revote}`.
- Teams not tied wait during TABLE_REVOTE (`revoting=false`).

### 5.6 Final decision

Accepted iff phase FINAL_DECISION, player active, team eligible, no prior decision, window open. At close: `finalBanishCount` = banish choices, `finalLiving` = active members; `finalChoice = banishCount*2 > living ? 'banish' : 'end'`.

### 5.7 Finale: steal, leaderboard, detective (at FINALE entry)

1. Per team: `livingTraitorIds` = active traitors. Clean → `traitorShare=null`. Else `traitorShare = div(pot, n)`.
2. Entries: each clean team (`memberIds` = members with status active or banished, excluding banished traitors; never removed or watchers), each living traitor with `traitorShare`.
3. Sort by points desc (`cmp`), then team before traitor, then label. `rank = 1 + count(strictly greater)`. `winner = rank === 1`.
4. `players`: clean-team members → team points & rank; living traitor → share & rank; everyone else → 0, rank null, won false.
5. Detective: jurors = status banished. For each: `correct = |suspectIds ∩ traitors|` (current picks). No jurors, or max correct = 0 → `awarded:false`. Else winner = max correct, tie → earliest `updatedAt`.

### 5.8 Jury picks

Accepted iff player status banished, status in_game, phase before FINALE (any phase from banishment to NEXT_UP(finale) inclusive). `suspectIds`: distinct, each an active player other than the juror, length ≤ `maxPicks` = `publicTraitorCount − revealed traitors`. Replaces the pick; `updatedAt = now`.

### 5.9 Roster changes

| Action | setup | published / lobby | in_game | ended |
|---|---|---|---|---|
| `set_roster` | replace all, rebalance | — | — | — |
| `add_player` | add to smallest team (or `teamId`) | late faithful, token, active | late faithful, token; active before q1OpenedAt else watcher | — |
| `rename_player` | yes | yes | yes | — |
| `remove_player` | delete entirely | status removed | status removed (answers after removal ignored) | — |
| `move_player` | free | if caps hold | — | — |
| `update_team` (name/colour) | yes | yes | yes | — |
| `appoint_replacement_traitor` | — | yes | BRIEFING/ROLES only | — |

Rename keeps id, team, role, answers, votes (all keyed by id). Names unique.

### 5.10 Rejoin (QR)

`POST /api/join/[code]` creates a pending JoinRequest (earlier pending requests for that player become rejected). Host `approve_rejoin` → status approved, player `activeDeviceId = request.deviceId`, `joinedAt ??= now`. The device polls the request and receives the token, stores it, navigates to `/play/<token>` and calls claim. Allowed when status is published, lobby or in_game and the player is not removed.

### 5.11 Device claim and presence

- `claim`: `activeDeviceId = deviceId`, `joinedAt ??= now`, `lastSeenAt = now`, `rev++`.
- Any player request with `x-device-id !== activeDeviceId` (and activeDeviceId not null): GET returns `MovedResponse`; POST returns `moved`. If activeDeviceId is null, GET still works (the page claims on mount).
- Presence: on each authenticated player GET, if `now − lastSeenAt > 15 000` write `lastSeenAt = now` **without** `rev++`. Same for `screenLastSeenAt` on screen GET. Connected = `now − lastSeenAt < 40 000`.
- Briefing opened: player GET while status published sets `briefingOpenedAt ??= now` (no rev bump).

---

## 6. Engine API (agent A; pure, no I/O)

All functions take and return plain JSON-safe data, never mutate inputs (clone first), and append to `log` with `logSeq++`. Mutations return `EngineResult`.

```ts
createSession(input: { name: string; questions?: Question[] }, ctx: EngineCtx): GameState
createRehearsal(input: { players?: number }, ctx: EngineCtx): GameState   // published + lobby open, bots joined
duplicateSession(src: GameState, input: { name?: string }, ctx: EngineCtx): GameState
applyHostAction(state: GameState, action: HostAction, ctx: EngineCtx, opts?: { questionSets?: Record<string, QuestionSet> }): EngineResult
applyPlayerAction(state: GameState, playerId: string, deviceId: string | null, action: PlayerAction, ctx: EngineCtx): EngineResult
claimDevice(state: GameState, playerId: string, deviceId: string, ctx: EngineCtx): EngineResult
createJoinRequest(state: GameState, playerId: string, deviceId: string, ctx: EngineCtx): { result: EngineResult; requestId?: string; secret?: string }
touchPlayer(state: GameState, playerId: string, now: Ms): GameState | null     // null = unchanged; no rev bump
touchScreen(state: GameState, now: Ms): GameState | null
tick(state: GameState, now: Ms, rng?: Rng): GameState                          // returns same object if nothing changed
playerView(state: GameState, playerId: string, now: Ms): PlayerView
screenView(state: GameState, now: Ms): ScreenView
hostView(state: GameState, now: Ms, opts?: { rehearsalDone?: boolean }): HostView
coach(state: GameState, now: Ms, opts?: { rehearsalDone?: boolean }): CoachOutput
sayThis(screen: ScreenView): string[]
projectRun(state: GameState, now: Ms, settings?: Settings): Projection | null
resultsCsv(state: GameState): string
describeNext(state: GameState): string | null
summarize(state: GameState): SessionSummary
```

`tick` must return the identical object reference when nothing changed so callers can skip the write. Mutating actions run `tick` first (the API does it).

### 6.1 tick

```
loop (max 500 iterations):
  if status ∉ {lobby, in_game} or phase ∈ {LOBBY, ENDED}: stop
  botStep(state, now)                      // §10
  if pausedAt != null: stop
  if endsAt != null and now >= endsAt:
     if !autoRun: if !waitingForHost { waitingForHost = true; rev++ }; stop
     advance(state, at = endsAt); continue
  if autoRun and earlyExit(state): advance(state, at = lastActionAt); continue
  stop
```

---

## 7. HTTP API (agent A)

All bodies JSON. All responses `Cache-Control: no-store`. Every route file exports `export const dynamic = 'force-dynamic'` and `export const runtime = 'nodejs'`. Next 15 handler signature: `(req: Request, ctx: { params: Promise<{...}> })`. Errors: HTTP `ERROR_HTTP_STATUS[code]` with body `ApiError`.

### 7.1 Server request pipeline

Every session-bound request: load → `tick(now)` → if changed, `cas` → (mutations) apply engine function → `cas` → respond with the view. On CAS conflict reload and redo the whole step; up to 5 attempts with 20–80 ms random backoff; then `conflict`. After a successful write, if the set of `(token, playerId)` changed, call `store.syncPlayerTokens`. `now = Date.now()` once per attempt. Engine ctx: `rng = Math.random`, `newToken` = 18 random bytes base64url (24 chars), `newId(p)` = `${p}_` + 10 random base62 chars.

### 7.2 Auth

- Host: cookie `traitors_host` = `${exp}.${sig}`, `exp` = ms epoch (now + 7 days), `sig` = base64url(HMAC-SHA256(key = HOST_PASSCODE, msg = `host:${exp}`)). httpOnly, SameSite=Lax, Secure in production, Path=/. Verify with `timingSafeEqual` and `exp > now`. Passcode compared with `timingSafeEqual` over SHA-256 digests.
- Player: headers `x-player-token`, `x-device-id`. Token → `store.findPlayerByToken`. Unknown → `unauthorized`.
- Screen: `screenToken` path segment → `store.findSessionIdByScreenToken`; unknown → `not_found`.

### 7.3 Polling protocol

- Player and screen GETs accept `?since=<rev>`. After tick/save: if `since === state.rev` → `200 UnchangedResponse {unchanged:true, rev, serverNow}`. Otherwise the full view. The device check (Moved) happens before the since check. The host GET always returns the full view.
- Clients poll every 1000 ms (one request in flight at a time), with `since` = last full view's `rev`. On failure: retry after 1000 ms, then 2000 ms (cap); `online=false` after 2 consecutive failures or 4 s without success (phone shows the "reconnecting" banner, last screen stays). On `visibilitychange` to visible or `online` event: poll immediately. POST responses carry a full view, which replaces the cached one.
- Clock: per response, `offset = serverNow − (sentAt + receivedAt)/2`; keep the sample with the smallest round trip of the last 10 (or EWMA α 0.3); remaining = `paused ? remainingMsAtPause : max(0, endsAt − (Date.now() + offset))`.
- Supabase Realtime can later push a "rev changed" signal to trigger an immediate poll; polling stays as the fallback.

Client contract (agent B writes, C consumes):

```ts
// src/lib/client/usePoll.ts  ('use client')
export interface PollResult<T> {
  data: T | null;               // last full view
  error: ApiError | null;       // last error body (cleared on success)
  online: boolean;
  moved: boolean;               // a MovedResponse was received
  serverOffsetMs: number;
  refresh: () => void;          // poll now
  replace: (view: T) => void;   // install a view returned by a POST
}
export function usePoll<T extends { rev: number; serverNow: number }>(
  url: string | null,                       // null = paused
  options?: { intervalMs?: number; headers?: Record<string, string>; since?: boolean }  // since default true
): PollResult<T>;

// src/lib/client/countdown.ts
export function estimateOffset(serverNow: number, sentAt: number, receivedAt: number): number;
export function remainingMs(timer: PhaseTimer | null, serverOffsetMs: number, clientNow?: number): number | null;
export function useCountdown(timer: PhaseTimer | null, serverOffsetMs: number, tickMs?: number): number | null; // re-renders every tickMs (default 250)
export function formatClock(ms: number | null): string;   // "1:05", "0:09", "" for null
```

### 7.4 Endpoints

Host routes require the host cookie (`unauthorized` otherwise).

| Method & path | Auth | Request | Response |
|---|---|---|---|
| POST `/api/host/login` | — | `HostLoginRequest` | `OkResponse` + Set-Cookie; 401 wrong passcode |
| POST `/api/host/logout` | — | — | `OkResponse`, clears cookie |
| GET `/api/host/me` | — | — | `HostMeResponse` |
| GET `/api/host/sessions` | host | — | `SessionsListResponse` (newest updated first) |
| POST `/api/host/sessions` | host | `CreateSessionRequest` | `CreateSessionResponse` (rehearsal: created published with lobby open) |
| GET `/api/host/sessions/[id]` | host | — | `HostView` (ticks; `rehearsalDone` = any rehearsal session with status ended) |
| DELETE `/api/host/sessions/[id]` | host | — | `OkResponse` (session + tokens) |
| POST `/api/host/sessions/[id]/duplicate` | host | `DuplicateSessionRequest` | `CreateSessionResponse` |
| POST `/api/host/sessions/[id]/replay` | host | — | `CreateSessionResponse`: a new game with the same players (ended, non-rehearsal sessions; repeat calls return the same one) |
| POST `/api/host/sessions/[id]/action` | host | `HostActionRequest` | `HostActionResponse` or `ApiError` |
| GET `/api/host/sessions/[id]/results.csv` | host | — | `text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="traitors-<joinCode>-results.csv"` |
| GET `/api/host/question-sets` | host | — | `QuestionSetsListResponse` (starter first) |
| POST `/api/host/question-sets` | host | `CreateQuestionSetRequest` | `CreateQuestionSetResponse` |
| GET `/api/host/question-sets/[id]` | host | — | `QuestionSetResponse` |
| PUT `/api/host/question-sets/[id]` | host | `UpdateQuestionSetRequest` | `OkResponse` (`not_allowed` for starter) |
| DELETE `/api/host/question-sets/[id]` | host | — | `OkResponse` (`not_allowed` for starter) |
| GET `/api/play/view?since=` | player | — | `PlayerPollResponse` |
| POST `/api/play/replay` | house host + device | — | `PlayReplayResponse`: as the console's replay, returning the host's own new link |
| POST `/api/play/claim` | player token (device from body) | `ClaimRequest` | `ClaimResponse` |
| POST `/api/play/action` | player + device | `PlayerActionRequest` | `PlayerActionResponse` or `ApiError` |
| GET `/api/join/[code]` | — | — | `JoinInfoResponse` (non-removed, non-watcher players; `not_found` bad code) |
| POST `/api/join/[code]` | — | `JoinRequestBody` | `JoinRequestCreated` (`wrong_status` if not open) |
| GET `/api/join/[code]/request/[requestId]?secret=` | secret | — | `JoinRequestStatusResponse` (`not_found` on wrong secret) |
| GET `/api/screen/[screenToken]?since=` | screen token | — | `ScreenPollResponse` |
| GET `/api/rules` | — | — | `RulesResponse` (default template, default settings, `traitors: 0`, which `renderRules` writes as "2 to 4") |
| GET `/api/rules/[code]` | — | — | `RulesResponse` (session template and settings; traitors = publicTraitorCount ?? effective traitorCount) |

`load_question_set` with `setId: 'starter'` uses `STARTER_SET`; other ids are read from the store by the route and passed via `opts.questionSets`. Join codes are matched case-insensitively (uppercase before lookup).

### 7.5 Pages and client storage

- `/play/[token]`: store `localStorage['traitors.token'] = token`; `deviceId` in `localStorage['traitors.deviceId']` (crypto.randomUUID, created once). On mount POST claim, then poll `/api/play/view` with headers. Request the Wake Lock during in_game.
- `/play?code=XXXXX`: if a stored token exists, GET the view; if its `joinCode` matches, redirect to `/play/<token>`. Otherwise code entry → `GET /api/join/[code]` → pick a name → POST → poll request status every 2 s → on approval store token and redirect.
- The QR code (screen lobby, console Join tab) encodes `${location.origin}/play?code=${joinCode}`, rendered client-side with `qrcode`'s `toDataURL`.
- Console "copy link": `${location.origin}${personalPath}` and a ready-made message: "Here is your private link for <session name>. Open it alone and tell nobody what it says: <url>".

---

## 8. Visibility (enforced only in `src/lib/engine/views/*`)

Construction rules (A):
- Build every view object field by field from explicit values. Never spread (`...`) a `GameState`, `Player`, `Team`, `PlayQuestion`, `Answer`, `Vote` or `TableRecord` into a view. Player/Screen view code may read `player.role` only through two helpers in `views/common.ts`: `ownRole(state, playerId)` and `publicRole(player)` (returns role iff `roleRevealedAt != null`). `correctIndex` is read only through `briefingQuestions(state)` (briefing/replacement) and `revealedCorrectIndex(state, i)` (returns it only when phase is QUESTION_REVEAL for i, or i < current question index, or status ended), and `aidIndex(state, playerId)`.
- `views/screen.ts` and `coach/sayThis.ts` never import `ownRole`, `briefingQuestions` or `aidIndex`.

| Data | PlayerView field | ScreenView field | HostView |
|---|---|---|---|
| Own role | `screen.briefing.role` (published), `screen.role.role` (ROLES), `jury.myRole` (banished), `screen.ended.myResult.role` | never | `players[].role` |
| Others' roles | only via teammates' public status; `verdict.result.banishedRole` after ROLE beat | `revealedRoles`, `tableReveal.teams[].role` after ROLE beat, `finale.teams[].traitorNames` after VERDICT | all |
| Correct answer before reveal | traitor `briefing.traitorBriefing` (status published only); replacement `role.replacementBriefing` (ROLES only); `question.aidCorrectIndex` (living traitor, answerAid on) | never | `currentQuestion`, `playQuestions` |
| Correct answer at/after reveal | `questionResult.correctIndex` | `questionReveal.correctIndex` | yes |
| Who answered what | `question.myAnswer`, `questionResult.myAnswer` (own) | never (counts only) | `answers`, `live` |
| Correct count per team | `questionResult.teamCorrect`, `tableDiscuss.history` (after reveal) | `questionReveal.teams`, `tableDiscuss.teams[].history` | `live.liveCorrect` (live) |
| Answers received count | — | `question.teams[].answered` (answer stage) | yes |
| Individual votes | `vote.myVote` (own) | never; `tableVote.teams[].voted` (count) | `votes` |
| Vote totals | `verdict.result.tally` after own team's NAME beat | `tableReveal.teams[].tally` from VOTES beat | `tables` |
| Final decisions | `finalDecision.myChoice` (own); `finalDecisionReveal.teams[].outcome` | `finalDecision.teams[].chosen` (count); `finalDecisionReveal` outcomes | yes |
| Jury picks | `jury.myPicks` (own) | never | `juryPicks` |
| Banishment | teammates' status from NAME beat | `teams[].living` from NAME beat | yes |
| Final results | `finale.myResult` from LEADERBOARD beat; `ended` | `finale` fields per beat; `ended` | yes |

Player `screen` selection: removed → `removed`; status setup (token exists) → `withdrawn`; published → `briefing`; then by phase: LOBBY `lobby`, BRIEFING `listen`, ROLES `role`, NEXT_UP `nextUp`, QUESTION_DISCUSS/ANSWER `question`, QUESTION_REVEAL `questionResult`, TABLE_DISCUSS `tableDiscuss`, TABLE_VOTE/REVOTE `vote`, FINAL_DECISION `finalDecision`, FINAL_DECISION_REVEAL `finalDecisionReveal`, TABLE_REVEAL `verdict`, FINALE `finale`, ENDED `ended`. `jury` is non-null iff status banished. Watchers and jurors get `readOnly: true` question screens.

Texts from the server: `howToWin` faithful = "You are faithful. Score well, and find your traitor before the end."; traitor = "You are a traitor. You know the answers. Survive to the end and your team's pot is yours." NextUp labels: round r → "Round r: n questions at v points"; table 1/2 → "Round table t"; table 3 → "The final vote"; finale → "The finale". Vote option labels: player name; NOBODY → "Nobody". The client renders identical layouts for both roles (B: same component, same sizes, only text differs).

Leak-proof tests (A, `tests/visibility.test.ts`): **hidden-information invariance**. For every step of a full seeded rehearsal (tick each second), build a twin state that differs only in hidden data: (a) the current and all future unrevealed questions' `correctIndex` rotated (options unchanged), (b) roles swapped between two unrevealed players of different roles not including the viewer, (c) individual votes permuted within each team keeping tallies. Assert `JSON.stringify(screenView)` identical, and `playerView` identical for every faithful active viewer and every juror (and for traitors, excluding (b) of themselves and (a) when answerAid is on or status is published). Plus: during in_game with answerAid off, a traitor's and a faithful teammate's `playerView` are identical after deleting `me`, `screen.myAnswer/myVote/myChoice/myCorrect`, `screen.role`, `screen.howToWin` (role screen) and `screen.replacementBriefing`.

---

## 9. Coach (A computes; C renders)

`coach(state, now)` = `{ now, next, nextNeedsHost, sayThis: sayThis(screenView(state, now)), forYourEyes, messages (minus coachDismissed), checklist, projection, fix }`. `sayThis` lives in `coach/sayThis.ts`, takes only a `ScreenView`, and imports only types and pure string helpers. A test asserts the file has no import of `GameState` and no import from `../views/player`, `../views/host`, `../views/common`.

### 9.1 Lines per phase (minimum content; wording is A's)

| Phase | now | next | sayThis (from ScreenView only) |
|---|---|---|---|
| setup/published | "Setting up" / "Briefings published" | next checklist step | "" allowed (checklist shown) |
| LOBBY | "Lobby: n of m phones joined" | "Press Start when the room is ready" (needsHost) | "Scan the QR code or open your link. Code XXXXX." |
| BRIEFING | "Briefing: 1:40 left" | "Phones show roles" | rules script: one line per rules item, with session numbers |
| ROLES | "Role check: k of n confirmed" | "Round 1 starts" | "Check your phone. Hold to see your role. Tell nobody. There are N traitors." |
| NEXT_UP | label | what follows | label as a sentence |
| QUESTION_DISCUSS | "Question q of 11, discuss, 0:31" | "Answers open" | "Question q for v points: <text>" |
| QUESTION_ANSWER | "Answers open, a of n in" | "Reveal" | "Answer now. You have 15 seconds." |
| QUESTION_REVEAL | "Reveal" | next question/table | "The answer is B, <option>." + per team "Red got 2 of 3." + if a team has exactly 1 correct with ≥ 3 living: "Somebody on Blue knew something." |
| TABLE_DISCUSS | "Round table t" | "Voting opens" | stakes: each team's pot; "Banishing costs you a scorer."; teams sitting out |
| TABLE_VOTE / REVOTE | "Voting: v of n" | "Reveal" | "Vote now. Your vote is secret." / "Red is tied. A 20-second revote starts now." |
| TABLE_REVEAL | beat description | next beat | per beat: "Red's votes are in." / "Red has banished Sam." / "Sam was… a traitor." + "Sam, welcome to the jury." / "Red banishes nobody." |
| FINAL_DECISION(_REVEAL) | | | "Each team: end the game, or banish once more?" / outcomes |
| FINALE | beat | | "Red: is there a traitor among you?" … leaderboard, winner, best detective (only once shown on screen) |
| ENDED | "Game over" | "Export results, then delete the session" | winner and detective lines |

`forYourEyes`: in QUESTION_ANSWER when ≤ 5 s remain, "Not answered: names"; in votes/decisions/roles, waiting names; in lobby, traitors short of 2 ("Only 1 traitor is here. Consider appointing a replacement.").

### 9.2 Messages (ids deterministic)

| id | When | Severity | Actions |
|---|---|---|---|
| `links-unopened` | published/lobby, some links unopened | info | — (text: "4 of 12 players have not opened their link: …. Traitors briefed: 2 of 3. Send everyone a reminder.") |
| `open-screen` | lobby/in_game, screen not connected | action | link to screenPath |
| `missing:<playerId>` | lobby, active player `joinedAt=null` | action | `remove_player`; `start {force:true}` ("Start without them"); effect text: team sizes and traitor count after removal |
| `rejoin:<requestId>` | pending request | action | `approve_rejoin`, `reject_rejoin` |
| `disconnected:<playerId>` | in_game, active, joined, not connected | problem | text "Ask Sam to reopen their link" |
| `two-left:<teamId>` | a team has exactly 2 living | info | "Green can no longer vote and will sit out round tables." |
| `traitor-short` | lobby/BRIEFING/ROLES, non-removed traitors < 2 | action | `appoint_replacement_traitor` |
| `late` | projection.status late | problem | `apply_coach_fix {fixId}` |
| `after-game` | ended | action | link to results.csv; `DELETE` session is C's button |

Action/problem messages are `dismissable: true`; `dismiss_coach_message` adds the id to `coachDismissed`. Nothing waits for a message except `start` (§4 `confirm_required`).

### 9.3 Projection and timing fix

- `projectRun(state, now, settings)`: from LOBBY to FINALE. Remaining = current step remaining (paused: `endsAt − pausedAt`; waiting: 0; untimed LOBBY: whole schedule from now) + remaining beats of the current beat phase + all future steps along the transition graph with assumptions: no ties; no further banishments (tables 1–2 eligible teams = teams with ≥ 3 living now; each voting team's reveal = 4 beats); table 3 held iff any team has ≥ 3 living, all choose end; finale over all teams. `projectedEndAt = now + remaining`; `projectedRunSeconds = lobbyBudgetSeconds + (projectedEndAt − (startedAt ?? now))/1000`; `target = targetRunMinutes*60`; `status = delta > 60 ? 'late' : delta < −120 ? 'early' : 'on_time'`.
- Fix (when late): goal = target + 30. Levers in order (setting, floor): `tableDiscussSeconds` 60, `discussSeconds` 25, `finalDiscussSeconds` 30, `revealSeconds` 10, `finaleBeatSeconds` 6, `briefingSeconds` 60 (only if not yet entered), `revealBeatSeconds` 4, `voteSeconds` 20. For each lever, lower it in 5 s steps (never below floor) while `projectRun(state, now, patched) > goal`. Stop when goal reached. `id = 'fix:' + sorted "key=value" joined by ','`; label e.g. "Shorten round-table discussion to 60 s and question discussion to 25 s". `apply_coach_fix` recomputes the fix; if `fixId` differs → `validation` ("timing changed, try again"); else applies the patch to settings.
- Acceptance: 8-player rehearsal paused 240 s during question 1 discuss → projected ≈ 34:15 → fix = tableDiscuss 60 + discuss 25 → projected ≈ 29:45 ≤ 33:00.

---

## 10. Rehearsal and bots

- `createRehearsal({players = 8})` (8–24): name "Rehearsal", players named from `['Holly','Ivy','Noel','Carol','Gabriel','Rudy','Jack','Belle','Nick','Eve','Joy','Star','Frost','Robin','Angel','Comet','Cupid','Dasher','Ginger','Clove','Jingle','Merry','Pine','Snow']`, all `isBot`, `joinedAt = now`, default teams, pool = `STARTER_QUESTIONS`, `auto_fill_slots`, publish, open lobby, `isRehearsal = true`. The host presses Start once.
- `botStep(state, now)` (inside tick, before expiry checks). A bot acts only if `isBot` and not (activeDeviceId set and connected). For the current input step (ROLES confirm; QUESTION_ANSWER; TABLE_VOTE/REVOTE for voting/revoting teams; FINAL_DECISION for eligible teams; jury picks once per TABLE_DISCUSS for banished bots) each bot that has not acted computes `u = 0.6 + 0.38 * hash01(`${botSeed}:${phase.seq}:${playerId}`)`, `elapsed = durationMs − (endsAt − (pausedAt ?? min(now, endsAt)))`; it acts when `elapsed >= u * durationMs` with action time `at = endsAt − (1 − u) * durationMs` (paused: no action). Bots do nothing in untimed (manual) steps.
- Choices (rng): answer: traitor correct with p 0.85, faithful p 0.6 (knowable) / 0.3 (unknowable), else uniform wrong; vote: uniform over offered options; final decision: banish p 0.3; jury: uniform `maxPicks` distinct living players.

---

## 11. Default timing budget (8 players, 2 teams, defaults)

| Step | Count | Seconds | Cumulative |
|---|---|---|---|
| Lobby allowance (not timed) | 1 | 180 | 180 |
| BRIEFING | 1 | 120 | 300 |
| ROLES | 1 | 60 | 360 |
| NEXT_UP round 1 | 1 | 5 | 365 |
| Round 1: 4 × (40 + 15 + 15) | 4 | 280 | 645 |
| NEXT_UP table 1 | 1 | 5 | 650 |
| Table 1: discuss 120 + vote 30 + reveal (INTRO + 2 × 4 beats) × 6 = 54 | 1 | 204 | 854 |
| NEXT_UP round 2 | 1 | 5 | 859 |
| Round 2 | 4 | 280 | 1139 |
| NEXT_UP table 2 | 1 | 5 | 1144 |
| Table 2 | 1 | 204 | 1348 |
| NEXT_UP round 3 | 1 | 5 | 1353 |
| Round 3: 3 × 70 | 3 | 210 | 1563 |
| NEXT_UP table 3 | 1 | 5 | 1568 |
| Table 3: discuss 60 + decision 20 + decision reveal 12 (all end) | 1 | 92 | 1660 |
| NEXT_UP finale | 1 | 5 | 1665 |
| FINALE: (INTRO 2 + 2 teams × 4 + LEADERBOARD 3 + WINNER 1 + DETECTIVE 1) = 15 units × 10 | 1 | 150 | **1815 = 30:15** |

Variation for the 8-player rehearsal (all within 28:00–33:00 = 1680–1980 s):
- Shortest: both teams banish at tables 1 and 2 (teams reach 2 living) → table 3 and its card skipped (−97) → 1718; bot early exits save ≤ ~25 s (bots finish at ≤ 98% of each input window: 11 answer windows, roles, 2 votes) → ≥ 1693 = **28:13**.
- Longest: ties at tables 1 and 2 (+20 each), table 3 held and both teams banish: vote 30 + revote 20 + reveal (1 + 8) × 6 = 54 → 1815 + 40 + 104 = 1959 = **32:39**. A nobody outcome removes 2 beats (−12 s) from a reveal.
- 3 teams (12–24 players), nominal: table reveals (1 + 12) × 6 = 78 (+24 each), finale 19 units (+40) → 1903 = 31:43.

---

## 12. Storage (agent A)

`getStore()`: Supabase when `(SUPABASE_URL || NEXT_PUBLIC_SUPABASE_URL)` and `SUPABASE_SERVICE_ROLE_KEY` are set (client created with `{ auth: { persistSession: false } }`, server only); otherwise the file store rooted at `process.env.TRAITORS_DATA_DIR ?? '.data'`. Tests set `TRAITORS_DATA_DIR` to a temp dir.

### 12.1 `supabase/schema.sql`

```sql
create table if not exists public.sessions (
  id           text primary key,
  join_code    text not null unique,
  screen_token text not null unique,
  version      integer not null default 1,
  state        jsonb not null,
  updated_at   timestamptz not null default now()
);

create table if not exists public.player_tokens (
  token      text primary key,
  session_id text not null references public.sessions(id) on delete cascade,
  player_id  text not null
);
create index if not exists player_tokens_session_id_idx on public.player_tokens (session_id);

create table if not exists public.question_sets (
  id         text primary key,
  name       text not null,
  questions  jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.sessions      enable row level security;
alter table public.player_tokens enable row level security;
alter table public.question_sets enable row level security;
-- No policies: anon/authenticated roles get nothing. The server uses the service role key.
```

- CAS: `update sessions set state=$s, version=$e+1, updated_at=now() where id=$id and version=$e` via `.update({...}).eq('id', id).eq('version', e).select('version')`; zero rows = conflict. The stored `state.version` field is overwritten with the new version on write and on read (`state.version = row.version`).
- `listSessions`: select `id, version, state, updated_at`, map with `summarize`.
- Unique violation (Postgres 23505) on create → throw an Error with `name = 'DuplicateKeyError'`; the route regenerates join code/screen token and retries (5 times).
- File store: `<dir>/sessions/<id>.json` (`{version, state}`), `<dir>/question-sets/<id>.json`, `<dir>/player-tokens.json` (`{[token]: {sessionId, playerId}}`). Atomic writes (write `*.tmp` then `rename`), in-process promise mutex per file for CAS. Join code / screen token lookups scan sessions.

---

## 13. Results CSV (`resultsCsv`)

RFC 4180, CRLF line ends, UTF-8 with BOM, every field quoted when it contains `,` `"` CR or LF. One header row, then one row per player (team order, then name).

Columns: `player_id, name, team, role, final_status, banished_table, added_late, replacement_traitor, q1 … q11, q1_ok … q11_ok, correct_total, t1_vote, t1_revote, t2_vote, t2_revote, t3_decision, t3_vote, t3_revote, jury_picks, jury_correct, holds, rank, winner, best_detective`

- `qN`: chosen letter A–D (shuffled order as played) or empty; `qN_ok`: 1/0, empty if no answer.
- Votes: target name or `nobody`, empty if none. `t3_decision`: end/banish/empty.
- `jury_picks`: names joined by `; `. `holds`: display integer. `rank`: integer or empty. `winner`, `best_detective`, `added_late`, `replacement_traitor`: yes/no.

---

## 14. Questions

Starter bank `src/lib/questions/starter.ts` (A):

```ts
export const STARTER_QUESTIONS: Question[];     // ids 'q_starter_001'… ; >= 40
export const STARTER_SET: QuestionSet;          // { id: 'starter', name: 'Starter bank', questions: STARTER_QUESTIONS, updatedAt: 0, readOnly: true }
```

Rules: ≥ 40 questions; ≥ 12 with `themes` including `'christmas'`; about 70% `unknowable`; text ≤ 120 chars; options ≤ 40 chars, four believable, distinct; numeric questions with close options preferred; `correctIndex` spread across 0–3; every question has a `funFact`; facts must be accurate.

Paste format (`parseQuestionRows`): one question per non-empty line. If the line contains a tab, split on tabs, else parse as CSV (double-quote escaping). Columns: `question, option A, option B, option C, option D, correct letter, tag, fun fact, themes`. ≥ 6 columns required; letter A–D (case-insensitive); tag `knowable|unknowable|k|u` (default unknowable); fun fact optional (empty → null); themes optional, separated by `|` or `;`. A first line whose first cell is `question` (case-insensitive) is a header and skipped. Invalid lines produce `ImportError {line, message}` and are skipped.

---

## 15. UI notes (B, C)

B (phone): one screen per `PlayerView.screen.type`; header shows name, team name/colour, team pot (`myTeam.potDisplay`), "?" rules overlay (fetch `/api/rules/[joinCode]` once; overlay is purely client state, polling continues, selected answer survives because it lives in the server view). Tap targets ≥ 56 px. Role shows only while pressed (pointer down) on the ROLES screen; "got it" posts `confirm_role`. Answer: tap posts `answer` immediately (change allowed). Vote: tap selects locally, "confirm" posts. Briefing traitor page has a "test me" mode (client-only: hide marks, quiz, score). Answer aid: while the question text is held and `aidCorrectIndex` is present, highlight that option. "Moved to another device" screen with a "use this phone" button (re-claim). Light bundle: no UI libraries.

C (console): tabs Setup (Roster paste, Teams, Questions with set picker/paste/slot editor and knowable mix per round, Settings, Rules editor, Publish & links with copy buttons and opened status, Join QR), Run (coach panel at top, big Next button labelled `nextLabel`, pause/resume/+15 s/end now/undo, live panel, current question with answer, hold-to-show roles, players list with rename/remove/approve), Results (leaderboard, roles, per-question answers, votes, jury picks, CSV link, delete). Sessions list with create/duplicate/delete and "New rehearsal". Big screen: 16:9, no controls, scoreboard strip during questions and tables, renders `ScreenView.stage`; cycles rules sections during BRIEFING by elapsed time; sound effects (reveal, banishment, steal) via WebAudio when `soundOn`. Host view polled every 1000 ms with `since: false`.

---

## 16. Acceptance tests (§8 of SPEC) mapping

| # | Test | Owner | Covered by |
|---|---|---|---|
| 0 | Rehearsal, 8 bots, start once, reaches ENDED with no further input | A | `tests/rehearsal.test.ts` |
| 1 | Two sessions isolated | A | `tests/sessions.test.ts` (file store, two sessions, edit one) |
| 2 | Rename in lobby and mid-game keeps team, role, answers, votes | A | `tests/roster.test.ts` |
| 3 | Question edit is per session; locked after publish | A | `tests/questions.test.ts` |
| 4 | 8/11/12/16/24 players: sizes ±1, traitor limits over 1,000 draws | A | `tests/draw.test.ts` |
| 5 | Faithful browser never receives correct answer before reveal or another role | A (+B manual network check) | `tests/visibility.test.ts` |
| 6 | Traitor briefing shows 11 answers before lobby, none after; identical phones in play | A | `tests/visibility.test.ts` |
| 7 | 4-team 3 correct = 75; after banishment 3/3 = 75 | A | `tests/scoring.test.ts` |
| 8 | Late answer rejected and scores wrong | A | `tests/actions.test.ts` |
| 9 | Tie → one revote; second tie → nobody | A | `tests/votes.test.ts` |
| 10 | Team with 2 living skips | A | `tests/votes.test.ts` |
| 11 | Surviving traitor takes pot; two split | A | `tests/finale.test.ts` |
| 12 | Banished faithful on clean winning team is a winner | A | `tests/finale.test.ts` |
| 13 | Refresh/lock/network switch returns within 3 s | B | `tests/client-poll.test.ts` (backoff schedule, immediate poll on visibility) + manual |
| 14 | Pause, add time, undo work in every phase; all screens in step | A | `tests/controls.test.ts` (every phase of a rehearsal: pause/resume/add_time/undo invariants; views share `timer`) |
| 15 | Default rehearsal run 28–33 min | A | `tests/rehearsal.test.ts` (seeds 1–10) |
| 16 | Big screen never shows role before reveal, individual answer or vote | A | `tests/visibility.test.ts` |
| 17 | Faithful personal link never receives any answer | A | `tests/visibility.test.ts` (published + every phase) |
| 18 | Answer and vote end early when all have acted | A | `tests/tick.test.ts` |
| 19 | One phone off all game, every phase advances on timer | A | `tests/tick.test.ts` |
| 20 | Unpublish/republish keeps traitors unless redraw | A | `tests/publish.test.ts` |
| 21 | Rules page without code; session numbers with code | A + B | `tests/rules.test.ts` (render + route) + B manual |
| 22 | Rules overlay mid-question keeps timer and selection | B | manual (overlay is client state only) |
| 23 | Coach shows now/next/sayThis in every phase | A | `tests/coach.test.ts` |
| 24 | No sayThis leak | A | `tests/coach.test.ts` (invariance as §8 + import check) |
| 25 | 4 min late → fix → projection ≤ 33 min | A | `tests/coach.test.ts` |
| — | CSV columns | A | `tests/csv.test.ts` |
| — | Fractions, gcd | A | `tests/fraction.test.ts` |
| — | API: auth, CAS retry, since/unchanged, moved device, join approval | A | `tests/api.test.ts` (call route handlers directly with `TRAITORS_DATA_DIR` temp dir) |
| — | Countdown and offset maths | B | `tests/client-countdown.test.ts` |

Tests drive time explicitly: `let now = 1_700_000_000_000; state = tick(state, now += 1000, mulberry32(seed))`. Engine tests use a deterministic `EngineCtx` (counter-based ids and tokens).

`npx tsc --noEmit` and `npx vitest run` must pass for each agent's files before hand-off; C has no automated tests but must compile.

---

## 17. House party mode (build contract, added 1 Dec 2026)

Product rules: SPEC §9. Where §9 is silent, this section decides; where this section and §1–16 differ, this section wins **for house sessions only**. Teams sessions must behave exactly as before (every existing test stays green). All type changes are additive; every new state field is optional so older saved sessions still load (absent = teams behaviour).

### 17.1 Choosing the mode

- The console's "New session" dialog asks first: **Team party** or **House party** (`CreateSessionRequest.mode`, default `'teams'`). The UI says "Team party" for `'teams'`.
- `settings.mode` is fixed at creation (`update_settings` refuses a `mode` change; `duplicateSession` keeps it).
- House defaults (`HOUSE_SETTINGS`, applied over the teams defaults at creation): `discussSeconds 60`, `tableDiscussSeconds 120`, `finalDiscussSeconds 60`, `eyesDownSeconds 45`, `potTarget 550`, `familySafeOnly true`, `lobbyBudgetSeconds 120`, `targetRunMinutes 32`. Other timers as teams.
- Party name = `state.name`, 1 to 40 characters, default "House party". `rename_session` is allowed in house sessions until START only.
- One team is created ("Table", colour `#c9a227`). Team count/colour/shuffle/move actions return `not_allowed` in house sessions.

### 17.2 Lifecycle

| status | phase | House meaning | Left by |
|---|---|---|---|
| setup | null | Settings, question source, optional pre-added names | `open_lobby` (allowed straight from setup in house; there is no publish) |
| lobby | LOBBY | Phones join by QR + name | `start` |
| in_game | ROLES … FINALE | as teams, plus EYES_DOWN | last FINALE beat |
| ended | ENDED | results unlock | — |

`publish`, `unpublish`, `redraw_roles`, `appoint_replacement_traitor`, tie-break and split-or-steal actions return `not_allowed` in house sessions. Every house player gets a token when created (no briefing links).

**Start** (`start`, from the console or the host's phone): checks (a) status lobby; (b) 5 to 8 `active` players; (c) exactly one active host; (d) a valid question source (17.6). Active players with `joinedAt = null` (pre-added names nobody claimed) → `confirm_required`; with `force` they are deleted. Then, atomically: draw roles (k = 1 for 5 players, 2 for 6 to 8; uniform over all active players including the host), build the 11 play questions from the source (options shuffled once, here), `publicTraitorCount = k`, status in_game, `startedAt`, enter ROLES. Undo back to the lobby is refused in house sessions (roles have been shown).

### 17.3 Phases

New phase `EYES_DOWN` (`PhaseState.round` set; `questionIndex` null). Duration `eyesDownSeconds`; it never exits early and takes no input.

House transitions (teams unchanged):

| From | To |
|---|---|
| LOBBY | ROLES (no BRIEFING) |
| ROLES | EYES_DOWN(round 1) |
| EYES_DOWN(r) | QUESTION_DISCUSS(first question of r) |
| QUESTION_REVEAL, last of round t, table not held | t < 3: EYES_DOWN(t+1); t = 3: NEXT_UP(finale) |
| TABLE_REVEAL(t < 3) | EYES_DOWN(t+1) |

Round tables keep their NEXT_UP cards; EYES_DOWN doubles as the round card. A team is **eligible to vote with 5 or more living** (teams: 3); otherwise `skipReason 'too_few'`. This applies to tables 1 to 3, the final decision, and the mid-vote floor.

Late arrivals: a new name joining during LOBBY or ROLES is an active faithful; after the first EYES_DOWN is entered, a watcher. Removal before START deletes the player; after START it is `removed` as in teams. A table of 8 is full (new names refused).

### 17.4 Finale and winning

At FINALE entry `computeFinalResults` adds `house: HouseResult` and sets `leaderboard = []`; no tie-break or split-or-steal is ever built.

- `reached = cmp(pot, potTarget) >= 0` (exact fraction; 699.6 displays as 700 but has not reached it).
- not reached → outcome `short`, no winners, everyone holds 0.
- reached, living traitors → `traitors`: each living traitor holds pot / n and wins.
- reached, no living traitor → `faithful`: every faithful player who is active or banished holds the pot and wins (removed and watchers hold 0).
- Best detective as §5.7.

House finale beats: `TARGET`(2 units), one `PLAYER_ROLE`(1 unit, `playerId`) per living player in `revealOrder` (living players sorted by `hash32(botSeed + ':' + id)`), `WINNER`(1), `DETECTIVE`(1). Entering a PLAYER_ROLE beat sets that player's `roleRevealedAt`. At ENDED every non-removed player's role is public.

### 17.5 Visibility (house)

Everything in §8 still holds, and in a house session that is not a rehearsal:

- **Eyes down:** `PlayerScreen 'eyesDown'` lists the coming round (number, text, options, value) for every active player. `marks` (correct option per listed question) is present **only** for an active traitor during EYES_DOWN, read through `eyesDownMarks(state, playerId)` in `views/common.ts`. Banished, removed and watchers get `'eyesDownWait'`. Faithful and traitor views differ only in `marks`.
- **Console:** `hostView` is redacted until ENDED (`redacted: true`): no roles, question pool, slots, play questions, current question, answers, votes, decisions, jury picks, table records, final results, log, tie-break data, live correct counts or spreads; `live` keeps only who has and has not acted, without detail; coach `forYourEyes` keeps only waiting names. House rehearsals are not redacted (demo questions, bots).
- **Host's phone:** `PlayerView.hostPanel` (host only) carries controls, join requests, the player list (name, status, connected, host flag; no roles), and a coach built only from the ScreenView plus the names of players who have not yet acted.
- Leak tests extend the §8 invariance tests to a house rehearsal with `isRehearsal` forced false: screen view, every faithful player's view, the host's player view (when faithful), and the redacted host view are identical across the hidden-data twins.

### 17.6 Question sources

`state.houseSource = { kind: 'blind' | 'sealed' | 'demo', sealed: { code, name, count, problems } | null }`, default `{ kind: 'blind', sealed: null }`. Host action `set_house_source` (setup or lobby).

- **Blind draw** (at START): candidates = starter bank (never the demo set), filtered to the `'family-safe'` theme when `familySafeOnly` (falls back to the whole bank if fewer than 11 qualify). Order candidates by last use (never-used first, then oldest), ties broken by rng. Take 2 knowable and 9 unknowable (top up from the other tag if short). Rounds 1 and 2 each get 1 knowable + 3 unknowable in random order; round 3 gets 3 unknowable. The route loads `store.getQuestionUsage()` and passes it in; after a successful start it calls `store.recordQuestionUsage(ids, now)`.
- **Sealed set:** an author writes exactly 11 questions in play order (1–4 round 1, 5–8 round 2, 9–11 round 3) on the public `/author` page and receives a 6-letter code and a private edit link. The set is stored as a question set with id `sealed_<CODE>` and `sealed` metadata. It is never listed in, or readable through, the console's question-set API. `set_house_source { kind: 'sealed', code }` copies the set into the session (hidden by redaction) and records only name, count and validity problems; START re-reads the set so later author edits are picked up.
- **Demo:** rehearsals only, `DEMO_QUESTIONS` in order.

### 17.7 Joining and the host

- `GET /api/join/[code]` adds `mode`, `partyName`, `hasHost`, and per player `claimed`.
- Each house session has a **party PIN** (`state.hostPin`, 4 digits, random at creation, shown only on the console's Join tab; `set_host_pin { pin? }` sets a chosen one or a new random one). It is the only thing that makes a phone the host; the console passcode is never asked for on a phone, so a friend can host without access to the console's other sessions.
- `POST /api/join/[code]/enter` (house only) body `{ name, deviceId, deviceLabel?, hostPin? }`:
  - with `hostPin` (compared in constant time; at most 20 wrong guesses per party per PIN in 10 minutes, after which even the right PIN waits until the window passes or the console sets a new PIN; plus the login lockout per network): no host yet → this name becomes (or is created as) the host, lobby only; a host exists → the device takes over the host's player (the rejoin rule in §9). Returns `{ token }`.
  - existing name, never claimed, status lobby → claim it, `{ token }`.
  - existing claimed name → `{ needsApproval: true, playerId }`; the phone then uses the normal join request, which the host approves on their phone.
  - new name → add (17.3 late-arrival rules), `{ token }`.
- `POST /api/play/host` (player token + device; the player must be the house host) body `{ action }` where action is one of `start {force?}`, `next`, `pause`, `resume`, `add_time`, `end_now`, `approve_rejoin`, `reject_rejoin`, `remove_player`. Response `PlayerActionResponse`.

### 17.8 Coach and timings

House checklist items: `source`, `rehearsal`, `lobby`, `host`, `roster`. Projection follows the house graph (eyes-down steps, eligibility 5, house finale units). Messages: `open-screen`, `rejoin:*`, `disconnected:*`, `late`, `after-game`; no traitor or briefing messages.

House budget, 7 players, defaults: lobby 120 + roles 60 + eyes down 3 × 45 + questions 11 × 90 + tables 1 and 2 (5 + 120 + 30 + reveal 26) × 2 + final vote (5 + 60 + 20 + 12) + finale (5 + 11 units × 10) = **1879 s ≈ 31:19**. Worst plausible (ties at both tables, banish at the final vote, three fewer finale beats) ≈ 32:45.

### 17.9 Storage

New SQL in `supabase/schema.sql` (run by the owner before this code is pushed):

```sql
alter table public.question_sets add column if not exists meta jsonb;
create table if not exists public.question_usage (
  question_id  text primary key,
  last_used_at bigint not null,
  uses         integer not null default 1
);
alter table public.question_usage enable row level security;
```

Store additions: `getQuestionUsage(): Promise<Record<string, Ms>>`, `recordQuestionUsage(ids, at)`. `QuestionSet.sealed` is persisted in `meta`. If the `meta` column or usage table is missing, house sessions still work: sealed sets fail with a clear `config` error and blind draws ignore history.

### 17.10 Author page

`/author` (public, no passcode): name the set, write 11 questions (text, four options, correct letter, knowable/unknowable, fun fact), save → code + edit link `/author/<CODE>?key=<editKey>` (only a hash of the key is stored). `POST /api/author/sets`, `GET/PUT /api/author/sets/[code]?key=`. Limits: 11 questions, field lengths as §14, request body ≤ 32 KB, at most 10 saves per minute per IP (in memory).

---

## 18. Modifications of 6 Dec 2026 (build notes)

Product list and the owner's choices: `docs/MODIFICATIONS.md`. Where this section differs from §1–17, it wins.

- **Catch bonus (1):** entering a TABLE_REVEAL `ROLE` beat for a banished traitor adds `settings.traitorCatchBonus` (default 150, teams only) to the team's pot and records `TeamTable.catchBonus`. Public from that beat (screen `tableReveal.teams[].catchBonus`, phone `verdict.result.catchBonus`). The rules gain "Catch a traitor and your team gets N bonus points." (left out when 0).
- **Recruit (2):** after a `ROLE` beat at table 1 or 2 that leaves no active traitor, `maybeRecruit` makes one active faithful player (on a team with 3+ living) a traitor, chosen by `hash32(botSeed:recruit:table:id)`; `Player.recruitedAt`. Nothing public changes: `publicTraitorCount` stays, the screen never names them. Round cards after tables 1 and 2 (teams) last `roleCheckSeconds` (8) and carry `nextUp.roleCheck` for every active player (own role, `recruited`, and for a recruit under advance briefings the remaining questions with answers via `remainingBriefing`). Setting `recruitWhenAllCaught` (default true).
- **Jury play (3):** banished players may answer (`Answer.jury = true`; never scored for the team; `JuryPanel.juryScore`). New input `jury_predict {table, target}` (kind `predict`, key `p<table>`), open from TABLE_DISCUSS through the main TABLE_VOTE of each later held table; a right guess (the named player banished at that table, or NOBODY when nobody was) adds 1 to that juror's detective `correct` (`predictionsCorrect`). `maxPicks` is never below 1 and excludes a juror who is an unrevealed traitor (11).
- **Eyes down in teams (4):** `settings.briefingMode: 'advance' | 'eyes_down'` (setup only, before the first publish). With eyes down, publish leaves roles null and START draws them; NEXT_UP(round r) is followed by EYES_DOWN(r); `eyesDownMarks` serves living traitors as in house parties. Choosing it moves the coach target from 32 to 35 minutes unless the host set their own (8 players: 34:41 nominal).
- **Question mix (5):** `questionKinds.ts` reads a kind from the wording; auto-fill and blind draws use at most 3 year questions, never two adjacent (blind draws: at most one per round), and spread kinds.
- **Rules text (7):** placeholders `{traitorSpread}` ("every team has exactly one" when every valid draw is forced), `{traitorKnowledge}` (advance vs eyes down) and `{catchBonusLine}`; an item that renders empty is dropped.
- **Awards and records (8, 9):** `FinalResults.awards` (most correct, most lone correct answers, most-voted faithful) at FINALE entry; a new `AWARDS` finale beat after WINNER (teams and house); `ended.awards`; `PlayerResultPublic.record` and a record sentence for anyone who did not win.
- **Round 3 discussion (10):** `round3DiscussSeconds` (teams 45, house 60).
- **Empty pool (13):** a team session created without a set gets the starter bank; auto-fill on an empty pool fails with a message.
- Default 8-player team run: 32:26 nominal (target 32 minutes).

---

## 19. Compulsory votes, successors, open answers (26 December)

Product rules: SPEC §2, §3, §9. Tests: `tests/engine-rules.test.ts`. No database change: a new input kind is just a value in the existing `player_inputs.kind` text column.

**Phases.** Three new ones, in both modes:

| Phase | Entered from | Length | Ends early | Next |
|---|---|---|---|---|
| VOTE_GRACE (`phase.voteStage` main or revote) | TABLE_VOTE or TABLE_REVOTE left with votes missing (timer, `next` or `end_now`) | `voteGraceSeconds` 20 | the last missing vote | `castMissingVotes`, then as the vote it belongs to |
| TABLE_SUCCESSOR | TABLE_REVEAL of table 1 or 2, if `openSuccessors` finds a banished traitor whose team is still at the vote floor (house: and no other living traitor) | `successorSeconds` 20 | every namer has chosen | `resolveSuccessors`, ROLE_CHECK |
| ROLE_CHECK | TABLE_REVEAL (table 1 or 2) or TABLE_SUCCESSOR | `roleCheckSeconds` 15 | never | the next round |

**Randomness.** The game vote, the second-tie draw and the unnamed successor use `draw(key, list)` in `rng.ts`: seeded by `botSeed`, so every re-derivation of the same state agrees. Never `Math.random` or `ctx.rng` inside a phase exit.

**Votes (`votes.ts`).** `NOBODY` is never offered. `requiredVoters` and `missingVoters` drive early exit, grace, live panel and coach. `Vote.byGame` marks a vote cast by the game; it is left out of a player's record and the most-suspected award. `TableOutcome.byDraw` marks a draw. Removing a player mid-vote voids votes for them (`dropFromVotes`) and those voters choose again. `{kind: 'nobody'}` survives for games saved before this change, and for a vote whose every candidate has left.

**Successor (`successor.ts`).** `TeamTable.successor` holds `{byId, chosenId, chosenAt, playerId, auto, effective}`; `Player.successorOf` and `recruitedAt` are set when `effective`. Input `name_successor {table, target}`, kind `successor`, key `s<table>`, locked once sent. `effective: false` (already a traitor) is shown only in the results. Each named successor adds one to jurors' `maxPicks`. A juror's pick of their own successor never scores.

**Answers.** `recordAnswer` accepts QUESTION_DISCUSS as well as QUESTION_ANSWER. `Answer.firstAt` keeps the first answer time: QUESTION_ANSWER ends early on the last *first* answer, so when everyone had already answered during the discussion the step runs in full. Host action `close_answers` (console and house host's phone) needs `everyoneIn(state)` and goes straight to QUESTION_REVEAL.

**Green tick.** `settings.traitorTick` (`always`, `hold`, `off`; absent = always) replaces `answerAid`. `aidCorrectIndex` and `aidMode` reach living traitors only. With the tick off and no eyes down, a successor's role check lists the answers still to come, because they had no briefing.

**Visibility.** The big screen learns who is being waited for, that a successor was named, and nothing else new. The projected finish never counts a successor step ahead of time: it would tell a playing host that the role about to be revealed is a traitor's. ROLE_CHECK cannot be undone.

**Projection.** Every vote costs a member, so later tables are projected with fewer teams at the floor. Team defaults: 30:13 for 8 players, 32:50 for 10, 34:18 for 14 or more; target 33 (eyes down 36). On time is from 3 minutes early to 1 minute late.

**CSV.** Two columns at the end: `successor_of`, `votes_cast_by_game`.
