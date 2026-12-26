# The Traitors Quiz: games master's guide

You run the game from a laptop. You can't play, because your console shows every answer and every role.

You need three screens:

- **Your laptop** with the console at `/host`. Keep it where guests can't see it.
- **A TV or projector** showing the big screen. Everyone watches this.
- **Every guest's phone.** No app to install, just a link.

Use your game's public web address (the production address in Vercel, not the preview link, which only works for you).

## At least a day before the party

1. **Log in.** Go to `/host` and enter your passcode.
2. **Create a session.** Give it a name and choose "Start with questions from: Starter bank" (or one of your own saved sets).
3. **Roster.** Paste your guest list, one name per line. You need 8 to 24 players.
4. **Teams.** Choose two or three teams, name and colour them, then press shuffle or move people by hand. Every team needs at least four players.
5. **Questions.** Fill all 11 slots: four for round 1, four for round 2 and three for round 3 (round 3 is worth double). Put the hardest guesses in round 3. Check the tie-break question card too.
6. **Settings.** The defaults run about 31 minutes. Leave them unless you have a reason.
7. **Rehearse.** From the sessions list, create a rehearsal with 8 simulated players, press **Quick timings** and **Start**. Open **Big screen** and **Table view** from the header to watch every screen. It takes about 9 minutes and shows you the whole evening.
8. **Publish the briefings.** Press **Publish briefings** in your real session. This secretly picks the traitors and locks the questions.
9. **Send the links.** The Publish tab lists every player with **Copy link** and a ready-made message. Send each person their own link privately (text or WhatsApp works well). Everyone gets one, so receiving a message gives nothing away.

The console tells you how many links have been opened and shows "traitors briefed: 2 of 3" without saying who. Send a reminder to everyone if the traitors haven't opened theirs.

Need to change a question after publishing? Press **Unpublish**, edit, then publish again. The traitors stay the same unless you press **Redraw roles**, and their briefings will show a "questions changed" notice.

## On the night

### Setting up (10 minutes before)

1. Open your session on the laptop.
2. Press **Big screen** in the console header and put that tab on the TV (full screen). Click it once so sound can play.
3. The big screen shows a QR code and join code. Guests open the link you sent them; anyone who has lost it scans the QR code.
4. Watch the players list fill up. The **Your move** box at the top tells you who's missing.

### Running the game

**Follow the Your move box.** It sits at the top of the console:

- **Pulsing amber with a green button:** you need to do something. Press the green button.
- **Calm and grey:** nothing to do. The game runs itself and the box says what happens next.

Press **Start** once. After that every phase advances on its own timer.

**Read the "Say this" lines** in the coach panel aloud if you want a script. They only ever contain what the room can already see, so they can't give anything away. The "For your eyes only" box is private, for example who hasn't answered yet.

**Timer controls:** Pause, +15 s, End now and Undo. Undo only works before anything has been revealed to the room. Once an answer, vote result or role has been shown, it's greyed out and tells you why.

**Roles** show openly on your console. If someone is hovering behind you, press **Hide roles**, and then roles only show while you hold the button.

### Things that go wrong

| Problem | What to do |
|---|---|
| Someone's phone dies or they lose the link | They scan the QR code at the bottom of the big screen and pick their name. Approve them from the Your move box. It shows their phone type and whether that phone has played before. |
| Someone hasn't arrived at start time | The Your move box lists everyone missing. Wait, remove anyone who isn't coming, or press **Start anyway**: anyone you don't remove stays in their team and can join late from their link, scoring nothing until they do. |
| Someone arrives late | Add them as a late arrival. Before question 1 they play as a faithful; after that they can only watch. |
| Someone leaves | Remove them. They stop playing and their role is never revealed. |
| Someone doesn't vote | Nothing to do. The big screen names them for 20 seconds, then the game votes for them at random. The coach gives you a line to read. |
| Running late | The coach shows the projected finish and offers a one-tap timing fix. |

## How the game goes

1. **Briefing (2 minutes):** the big screen shows the rules.
2. **Roles:** everyone checks their role privately on their phone.
3. **Round 1:** four questions at 100 points. For each, teams talk for 30 seconds, then have 15 more to finish answering. Phones take answers from the start. Once every player has answered, your Next button turns into **Everyone is in. Next question?** One tap goes straight to the answer; leave it and the timer runs on. The screen shows the right answer, how many on each team got it right and how their answers were spread. It never shows who.
4. **Round table 1 (3 minutes):** each team argues, then votes to banish a teammate. Everyone has to vote, so somebody always goes. A second tie is settled by a random draw. The banished player's role is revealed. A banished traitor then has 20 seconds to name a **successor** in secret, and everybody checks their role for 15 seconds.
5. **Round 2** and **round table 2:** the same again.
6. **Round 3:** three questions at double points.
7. **Final vote:** each team with three or more players left debates for 2 minutes, then chooses to end the game or banish once more. A team that started with four is down to two by now, so it skips this.
8. **Finale:** team by team, any surviving traitor steals their team's whole pot. Then the leaderboard, the winner and best detective (the banished player who spotted the most traitors).
9. **A tie for first:** two or three tied parties play **split or steal** (argue for 75 seconds, choose in secret). A four-way tie uses a closest-number question instead.

## The traitors' green tick

During each question a small green tick marks the right answer on traitors' phones. If your guests will sit shoulder to shoulder, change **The traitor's green tick** in Settings to show only while a traitor holds the question, or turn it off.

## Afterwards

The **Results** tab shows every role, every answer and every vote. Press **Download CSV** to keep a copy, then delete the session if you don't need it.

Going again with the same people? Press **Replay with the same players** on the Results tab. It sets up a new game with the same teams, 11 new questions and a new traitor draw, and publishes the briefings. Each phone shows **Join the new game**. Give the traitors time to read their answers, then press **Open the lobby**. To change anything first, withdraw the briefings.
