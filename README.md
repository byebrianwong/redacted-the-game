# REDACTED

A party word game about clues, sabotage, and not being able to tell the difference.

One player sees a secret word and writes single-word clues for a teammate. Before the
Guesser sees anything, the opposing team gets to tamper with those clues — erase one,
swap one for a word of their own, reorder them, or do nothing at all. The Guesser is
told that tampering is possible and is never told whether it happened.

Built for phones, 4–10 players, in the same room. Rounds take two to three minutes.

```bash
npm install && npm run dev
```

It runs with no configuration at all. See [Deploying](#deploying) before putting it
anywhere real.

## Playing locally

Open `http://localhost:3000`, create a room, and share the four-letter code. To test on
one machine, open the room in several **tabs** — the seat is held in `sessionStorage`,
which is per-tab, so each tab is a different player.

### Playing every seat yourself

Press **Play all four seats** on the home page. It creates a room with the Practice
preset, seats Ana, Ben, Cara and Dan, and opens `/solo/CODE` with all four screens in
one tab.

- **Each panel is the real game screen** for one player, the same one a phone shows.
  You play by clicking and typing in the panels.
- **The panel that has to act has an amber header** that says what to do. The line at
  the top of the page names the same player.
- **All four panels show side by side** when the window is at least 1024px wide. Below
  1400px they are scaled down a little so nothing is cut off. Below 1024px you see one
  at a time. The buttons at the top switch player and mark who has to act.
- **Refreshing keeps all four seats.** Closing the tab loses them, because they are
  stored in that tab's `sessionStorage`.
- **Sounds play once**, not four times.

The Practice preset gives each phase ten minutes, except the one minute everyone gets to
read their role. It also waits fifteen minutes before it marks a quiet player as "Lost",
so you can look at another tab for a while. Browsers slow down timers in hidden tabs, and
under the Standard 45-second limit all four players could be marked Lost. That disables
the Start button, and roles are only given to connected players.

How it works: each panel is an iframe at `/solo/CODE/seat/1` to `/seat/4`. An iframe reads
its own seat from storage and pins it (`pinSeat` in `src/lib/client/session.ts`) before it
makes any request. Every request then carries that player's token, so the server sends each
panel only what that player may see. A panel tells the page its team, role, phase and next
action, and nothing about the word or the clues.

What this can and cannot tell you: solo play will show you confusing copy, dead ends and
flow problems. It is also a good way to practise writing clues that survive tampering. It
cannot tell you whether the guess rate is near the 60–70% target, because you have already
seen the secret word in another panel and cannot honestly guess.

## The secrecy model

This is the part worth understanding, because the whole game rests on it.

**Every payload is shaped per role on the server.** `src/lib/game/view.ts` is the only
module allowed to serialize a round for a client. Information is hidden by never being
put in the response, never by a client-side conditional. The integration test asserts
against the raw JSON body — the bytes on the wire — rather than a shaped object, because
it is the bytes that leak.

Three things it protects:

1. **The secret word.** Only the Clue-giver gets it, and only during DEAL and CLUES.
   Everyone gets it at REVEAL.
2. **The original clues and the tamper action.** The Guessing Team must not be able to
   tell a PASS from a SWAP. `originalText`, `wasErased`, `wasSwapped` and the action
   record never reach them before REVEAL.
3. **`slotIndex`.** The subtle one. Slot index is the Clue-giver's authoring order, so
   sorting the clue list by it reconstructs the original ordering exactly — which is
   precisely what a successful REORDER challenge is supposed to buy. Guessers therefore
   address clues by **display position** only, and the server maps position back to slot
   when resolving a challenge.

Underneath, every `redacted_*` table has RLS enabled with **no policies granted to
`anon` or `authenticated`**. That denies all direct client access. The only way in is a
route handler holding the service role key.

Live sync consequently does **not** use `postgres_changes`, which would require granting
clients `SELECT` on those tables. It uses Realtime **broadcast** to send a contentless
"this room changed" nudge, and each client refetches its own role-shaped view over HTTP.

Player identity is a signed token (`src/lib/session.ts`) binding a player id to a room
id. Knowing someone's player id is not enough to act as them.

## Architecture

```
src/config/gameConfig.ts   every tunable number in the game
src/data/words.ts          347 curated secret words, tagged easy/medium/hard
src/lib/game/              pure game logic — no I/O, directly testable
  view.ts                  THE SECRECY BOUNDARY (read this first)
  engine.ts                the state machine; every transition lives here
  matching.ts              guess matching with plural tolerance
  validation.ts            clue legality
  sabotage.ts              applying tamper actions
  scoring.ts               round scoring
src/lib/store/             storage behind one interface
  memory.ts                in-process; dev and tests
  supabase.ts              production
src/app/api/rooms/         route handlers — the only way state changes
supabase/migrations/       schema + RLS
```

**Phases:** `lobby → deal → clues → sabotage → guess → reveal → (next round | game_over)`

**Timers need no cron.** The `state` endpoint checks the current phase deadline against
the server clock on every read, so a steady client poll doubles as the game clock. A
client's countdown reaching zero is a hint; the server is the only judge.

**Races are handled by compare-and-set.** `updateRound(id, patch, guard)` conditions the
write on the current phase and the `*Submitted` flags, so two clients pinging "the
deadline passed" at the same instant cannot both advance the round, and a Lead Saboteur's
submit racing a timer expiry cannot both record an action. On Supabase the guard becomes
`eq(...)` clauses in the `WHERE` and Postgres arbitrates.

## Balance

Every gameplay number lives in `src/config/gameConfig.ts` and nothing outside it is
hard-coded. Rooms snapshot their config at creation, so a deploy never disturbs a game
in progress.

The target is **Guessers correctly guessing 60–70% of rounds**. Tampering is seasoning,
not the meal — the *threat* does most of the work. If playtests come in low, that file
documents which dials to turn and in what order. Notably, raising `tamperToolsPerRound`
above 1 is **not** the first dial; it is far too hard on Guessers and exists only for the
Cutthroat preset.

Three presets ship: Chill, Standard, Cutthroat.

## Tests

```bash
npm test
```

141 tests. Unit coverage for guess matching (including the plural cases named in the
spec), clue validation, tamper application, scoring, role rotation, and superlatives —
plus an integration suite that drives a full round through the **real route handlers**
with no database, asserting both the game outcome and that each role's raw response body
contains nothing it should not.

```bash
npm run typecheck
```

## Deploying

The in-memory store is dev and test only. On Vercel each function instance would get its
own empty copy, so production needs Supabase.

1. Run `supabase/migrations/0001_redacted_init.sql` against your project. Every object is
   prefixed `redacted_` and the migration is self-contained, so it is safe on an instance
   shared with other projects.
2. Set the variables in `.env.example`. `SUPABASE_SERVICE_ROLE_KEY` is server-side only.
3. Set `REDACTED_SESSION_SECRET` to a long random string (`openssl rand -base64 32`).
4. Deploy.

Abandoned rooms can be cleared with `select redacted_cleanup_old_rooms();`. No cron is
configured.

## Not in this version

Accounts, persistence between games, matchmaking with strangers, spectator links, in-app
chat (players talk in person), localization, native apps.
