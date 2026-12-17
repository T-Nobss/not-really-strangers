# Not Really Strangers

A mobile-first, two-player question game. Each person plays on their own phone in a shared room joined by link, or both play on one phone in pass-the-phone mode. Three rounds (Perception, Connection, Reflection) and a closing, with a card-flip deck, passes, wildcards and kept cards.

> This is an unofficial fan-made game, not affiliated with We're Not Really Strangers. It uses its own name, styling and questions.

- **Stack:** Next.js 16 (App Router) + TypeScript, Supabase (Postgres + Realtime), plain CSS. Deploys to Vercel.
- **Package manager:** npm. **Node:** 20 or newer.

---

## Quick start (local, no Supabase needed)

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no Supabase env vars set, the server uses an **in-memory store** and clients poll once a second. That's enough to play a full online game between two browser windows (use a private window for the second player). The in-memory store is for development only and refuses to start on Vercel.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build (validates the question content first) |
| `npm test` | Unit and integration tests (Vitest) |
| `npm run e2e` | End-to-end tests (Playwright, two browser contexts). Builds and starts the app on port 3100. |
| `npm run typecheck` | TypeScript check |

For E2E, run `npx playwright install chromium` once, or point at an existing Chromium with `PW_CHROMIUM_PATH=/path/to/chrome npm run e2e`.

---

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the schema in [`supabase/migrations/`](supabase/migrations): run `npx supabase db push`, or paste the migration into **SQL Editor → New query** and run it. It's safe to run again. (The project `Not-Strangers-Database` already has it applied.)
3. In **Project Settings → API Keys**, copy the Project URL, the publishable key (`sb_publishable_…`) and the secret key (`sb_secret_…`). Legacy `anon` / `service_role` keys work too. If you connected Supabase through the Vercel integration, Vercel sets these for you.
4. In **Realtime → Settings**, make sure **public channels are allowed** (“Allow public access” / private-only turned off). Rooms use public broadcast channels named `room:<CODE>`.
5. Create `.env.local` from [`.env.example`](.env.example):

```
NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<sb_publishable_...>   # or NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SECRET_KEY=<sb_secret_...>                         # or SUPABASE_SERVICE_ROLE_KEY. Server-only.
CRON_SECRET=<any long random string>           # optional, protects /api/cron/cleanup
```

## Deploying to Vercel

1. Push this repo to GitHub and import it in Vercel. The framework (Next.js) is detected automatically.
2. Under **Settings → Environment Variables**, add the variables above.
3. Deploy. `vercel.json` registers a daily cron for `/api/cron/cleanup`, and Vercel sends `Authorization: Bearer $CRON_SECRET` automatically. Without `CRON_SECRET` the endpoint refuses every call; use the `pg_cron` option at the bottom of the migration instead if you prefer.

**Check the setup:** open `https://<your-site>/api/health` after deploying. `"ok": true` means the server found the Supabase settings and reached the database. If `ok` is false, the `env` and `database` fields say what's missing. Variable names with a prefix (e.g. `STORAGE_SUPABASE_URL`, from Vercel's Connect Project dialog) are recognized too.

Expired rooms (24h without activity) are also refused at read time, so cleanup is housekeeping, not a correctness requirement.

---

## Editing questions

All content lives in [`content/questions.ts`](content/questions.ts):

- Questions are written in the **asker's voice**, in sentence case. The UI uppercases them.
- Wildcards have **no** `WILDCARD:` prefix. The UI adds the tag.
- Blank-fill questions use `__________` (10 underscores).
- The closing draws 4 random `FINALE.questions`, then one random finale wildcard to end on.
- Each entry is in double quotes, so apostrophes need no escaping (`"What's your…",`).

`npm run build` runs `tests/content.test.ts` first. It checks that no round has duplicates or empty strings and that every round has at least 14 questions and 2 wildcards, so bad content fails the deploy.

> **Content:** the pool is the prototype's `questions.js`, migrated word for word, plus an extra set of original questions. Near-duplicates of the prototype's questions were left out. That gives about 100 questions and 16–19 wildcards per round, and 22 closing questions plus 3 closing wildcards.

---

## Architecture

```
Browser (phone A) ──intent──▶ Route Handler ──validate+apply──▶ Postgres (rooms row)
        ▲                          │
        └──── Realtime broadcast ◀─┘──▶ Browser (phone B)
```

- **Server-authoritative.** Clients send *intents* (`flip`, `done`, `next`, …) to Route Handlers. The server checks seat, phase and passes, applies the change with a **pure reducer**, and writes the row with an optimistic-concurrency check (`… where version = $expected`).
- **One row per game.** `rooms.state` (jsonb) holds the whole game, including SHA-256 hashes of the player tokens. Presence (`seen0`/`seen1`) has its own columns so heartbeats never conflict with game writes.
- **No direct DB access from browsers.** RLS is enabled with no policies and the anon role has no grants, so the anon key can't read rooms or enumerate codes. After each write, the server publishes the **public state** to the room's Realtime broadcast channel. The public state has no token hashes, no upcoming cards, and no card text until a card is revealed. Clients render from it.
- **Resilience.** If the socket drops, the client polls `GET /api/rooms/:code` every 3 seconds, and every 15 seconds even while connected. Heartbeats run every 20 seconds. A player unseen for 50 seconds shows as "dropped off" to the other player. Nothing is forfeited.
- **Pass-the-phone mode** runs the same reducer in the browser with `{ local: true }`. Seat checks and the "Done answering" gate are off, and progress is saved to `localStorage`. A small service worker caches `/play` and static assets so it works offline after the first visit.

### Code map

| Path | |
|---|---|
| `lib/game.ts` | Pure game logic: seeded RNG, deck builder, reducer (`applyAction`), public view (`toPublic`) |
| `lib/server/service.ts` | Use cases: create, join, act, heartbeat, rematch, cleanup |
| `lib/server/store.ts` | `RoomStore` with Supabase and in-memory implementations |
| `lib/server/broadcast.ts` | Realtime broadcast via Supabase's REST endpoint |
| `app/api/rooms/**` | Route Handlers (thin wrappers around the service) |
| `app/r/[code]/RoomClient.tsx` | Online room: join, lobby, sync, presence, actions |
| `app/play/page.tsx` | Pass-the-phone mode |
| `components/GameView.tsx` | Shared UI: round intro, card screen, breath screen, end screen |
| `supabase/migrations/` | Table, RLS, cleanup function |

### API

All endpoints return `{ ok: true, … }` or `{ ok: false, error }`. Mutations take `{ token, version, idx?, round? }`.

| Endpoint | |
|---|---|
| `POST /api/rooms` | Create `{ name, length }` → `{ code, token, seat: 0 }` |
| `POST /api/rooms/:code/join` | `{ name, token? }` → `{ token, seat }`. A known token rejoins its seat. Otherwise `room_full` once both seats are taken. |
| `POST /api/rooms/:code/{start,startRound,flip,done,next,pass,keep,nextRound}` | Game intents |
| `POST /api/rooms/:code/heartbeat` | Presence |
| `POST /api/rooms/:code/rematch` | "Play again": new room, same players and tokens |
| `GET /api/rooms/:code` | Public state (header `x-player-token` also returns your seat) |
| `GET /api/health` | Setup check: which Supabase settings the server sees (yes/no only) and whether the database answers |
| `GET /api/config` | Public Realtime settings for the browser (URL + publishable key) |
| `GET /api/cron/cleanup` | Deletes rooms idle for 24h or more (requires `CRON_SECRET`) |

**Idempotency and concurrency.** Advance intents carry the `idx` (or `round`) the client was looking at. A repeat of an intent that already took effect is answered as a no-op, so a double-tapped Next moves exactly one card. A changing write based on an older `version` gets `stale_version`. The client then refetches and retries once with the same intent, which is safe because of the `idx`. "Keep" is a toggle, so it is never auto-retried.

---

## Decisions on open points

| PRD item | Choice |
|---|---|
| Realtime transport (§7.4) | Broadcast channel keyed by room code, published by the server. No public view: browsers never read the table, which also keeps codes from being enumerated. |
| Token storage (§7.2) | Token hashes live in `state.players[].tokenHash` and are stripped by `toPublic`. The table isn't readable by clients at all. |
| Rate limiting (§7.3) | In-memory, per instance: 20 creates and 60 joins per IP per 10 minutes. A speed bump, not a guarantee. Swap in Upstash if abuse appears. |
| Pass replacement (§3.6) | The passed card is removed. The next card in the deck slides in (same asker), and a random unused question from the round's pool is appended so the round keeps its length. If the pool is empty, the round can end early. |
| Passes in the closing | The closing also gets 2 passes per player (padding comes from the 2 unused finale questions). |
| Wildcard "Skip" | Either player, unlimited, no turn change, no replacement. |
| Play again | Creates a linked room with the same names and tokens. The other player sees "A new game is ready" and joins with one tap. |
| Answerer peeking | The public state omits a card's text until it's revealed. |
| Choosing rounds | At setup (online and pass-the-phone), players pick any of the three rounds. They always play in game order, and the closing always ends the game. Labels read "Round k of n" for the chosen set, and time estimates scale with it. "Play again" keeps the selection. |
| Write-your-own wildcard | Optional at setup (on by default). One "Write your own" wildcard is shuffled into a chosen round (never first). Each player types one question (up to 200 characters) or skips. The other only sees progress, never the text. Once both are in, the written questions come next, each asked by its author ("Written by Sam"), without using up a turn. They can be kept or passed (costs a pass, not replaced). On one phone, it prompts each player in turn. The typed text is stored in the room like the rest of the game, and deleted with it after 24 hours. |
| Resume vs. new (pass the phone) | "Pass the phone" opens `/play?new=1`, which always shows setup, and the saved game is only replaced when the new one starts. "Resume" opens `/play`, which continues the saved game. |
| Extra state fields | `discarded` (questions passed this game), `rematch` (follow-up room code) and `rounds` (chosen rounds; absent means all three, so older saved games still work) were added to `RoomState`. |

## Privacy

No analytics. The server stores only the room code, display names, game progress and kept card text, and deletes rooms 24 hours after the last activity. Names are rendered as React text (no `dangerouslySetInnerHTML`).

## Quality checks (last run)

- Unit and integration: 56 tests pass (deck builder, reducer, two simulated clients through a full game, wrong-seat/phase rejection, double-tap, stale writes, reconnect, room full, rejoin, expiry, Supabase HTTP contract).
- E2E: full short game across two browser contexts with kept cards on both end screens; refresh mid-game; pass limit; pass-the-phone full game offline; reduced motion.
- Lighthouse (mobile, local production build): Performance 96–100, Accessibility 100, Best Practices 100. First-load JS is about 137–146 KB gzipped (the realtime client loads lazily on the room page only). axe-core reports no violations on any game screen.
