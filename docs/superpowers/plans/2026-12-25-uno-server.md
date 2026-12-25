# UNO Realtime Server Implementation Plan (Sub-project 2 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `@uno/protocol` and `@uno/server`: the shared wire protocol (zod-validated client messages, room views, server message types) and the Cloudflare Worker + per-room Durable Object that runs private UNO rooms over hibernatable WebSockets with presence, heartbeats, alarms, host controls, auto-play, reconnect, and room expiry.

**Architecture:** A stateless Worker routes `/api/rooms/:code/ws` upgrades to `RoomDO` via `env.ROOM.getByName(roomObjectName(code))`. `RoomDO` extends `DurableObject<Env>`, accepts sockets with the Hibernation API (`ctx.acceptWebSocket`, per-socket attachment `{ playerId, connId }`), and keeps **no in-memory room cache**: every event handler loads a single JSON `RoomSnapshot` from DO storage (`ROOM_KEY = 'room'`), runs pure-ish helpers from `@uno/engine` (`createMatch`, `reduce`, `removePlayer`, `startNextRound`, `autoPlayActions`, `toPlayerView`, `toPublicEvents`), persists the next snapshot **before** broadcasting, reschedules one alarm for the next deadline, and sends each player a personalized `state` frame. Tests run inside the Workers runtime via `@cloudflare/vitest-plugin` (`cloudflareTest()`), using `env`/`exports` from `cloudflare:workers` and `runInDurableObject`/`runInDurableObjectAlarm`/`evictDurableObject` from `cloudflare:test`.

**Tech Stack:** TypeScript strict, pnpm workspace, `zod` (protocol), `@uno/engine` workspace package, Cloudflare Workers + SQLite-backed Durable Object (`new_sqlite_classes`), `wrangler`, `@cloudflare/vitest-plugin` (Vitest 5 compatible, 1.4+), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-uno-mobile-app-design.md` — §5.2 (rooms, host, tokens), §5.3 (settings), §6.8–6.10 (pending voiding, removal, auto-play), §7.3–7.5 (protocol, Worker/DO, wire protocol), §7.7 (failure modes), §8 (server tests). The design doc wins on behavior; this plan pins exact message/field names, error codes, storage shape, and test values.

**Consumes from `@uno/engine`** (landed on `feat/engine`, head `cd3d9d1`): `RulesConfig`, `OFFICIAL_RULES`, `GameState`, `EngineEvent`, `Action`, `PublicEvent`, `PlayerGameView`, `createMatch`, `reduce`, `removePlayer`, `startNextRound`, `autoPlayActions`, `toPlayerView`, `toPublicEvents`, `makeConfig` (tests), `playableCardIds` (tests if needed). No engine source changes are expected; if a real engine bug blocks the server, fix it with a focused engine test and a `[FIX]` commit and note it in the report.

## Global Constraints

- TypeScript strict; no `any`/ts-ignore escape hatches. `@uno/protocol` runtime deps: only `zod` + `@uno/engine` workspace. `@uno/server` runtime deps: only `@uno/engine` + `@uno/protocol` (plus workerd runtime). Dev deps: `wrangler`, `@cloudflare/vitest-plugin`.
- **Persist first, broadcast second.** Every state change loads `RoomSnapshot` from `ctx.storage.get('room')`, mutates the loaded copy, `await ctx.storage.put('room', next)`, updates the alarm, then broadcasts. No module-level or long-lived in-memory room state (handlers must survive hibernation/eviction); tests rely on storage as the single source of truth.
- **One `RoomDO` per room code**, addressed by `roomObjectName(code) = 'room:' + code`. Room codes come from the client (URL path) and are validated/normalized with `normalizeRoomCode` (`^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$`, no `0/O/1/I/L`).
- **Privacy:** never send tokens, token hashes, other players' hands, draw pile order, or challenge `guilty`/`sourceId` to anyone. Every outgoing view is `buildRoomView(room, viewerId, now)` (wrapping engine `toPlayerView(engine, viewerId)`), every outgoing engine event list is `toPublicEvents(viewerId, events)`. Tokens are random 32-byte base64url strings; storage keeps only their SHA-256 hex hash; raw token is sent once in `joined` for a new seat.
- **Message contract (final, pinned here and documented in the design doc §7.5 during Task 1):**
  - Client → server (`t` discriminator, all schemas `.strict()`):
    - `{ t: 'join', name?: string, token?: string, create?: boolean }`
    - `{ t: 'hb' }`, `{ t: 'sync' }`
    - `{ t: 'updateSettings', patch: RulesConfigPatch }` (patch keys: the 9 rule booleans + `matchMode`; unknown keys rejected)
    - `{ t: 'startGame' }`, `{ t: 'action', action: EngineAction }` (engine `Action` union: playCard `{cardId, chosenColor?, swapTargetId?}`, drawCard, passTurn, callUno, catchUno, acceptPenalty, challengeWild4, chooseColor `{color}`)
    - `{ t: 'startNextRound' }`, `{ t: 'rematch' }`, `{ t: 'backToLobby' }`
    - `{ t: 'removePlayer', playerId: string }`, `{ t: 'leaveRoom' }`, `{ t: 'closeRoom' }`
  - Server → client:
    - `{ t: 'joined', token?: string, seq: number, view: RoomView }` (`token` present only for a newly created seat)
    - `{ t: 'state', seq: number, view: RoomView, events: PublicEvent[] }`
    - `{ t: 'error', code: ErrorCode, message: string }`
    - `{ t: 'closed', reason: ClosedReason }` (followed by socket close)
  - `ErrorCode` = `'bad_message' | 'not_joined' | 'already_joined' | 'room_exists' | 'room_not_found' | 'room_full' | 'game_in_progress' | 'invalid_name' | 'bad_token' | 'not_host' | 'wrong_phase' | 'not_enough_players' | 'illegal_action' | 'unknown_player' | 'player_online'`. Engine reducer failures surface as `{ code: 'illegal_action', message: engineError.message }`.
  - `ClosedReason` = `'left' | 'removed' | 'host_closed' | 'expired' | 'replaced'`. Socket close codes: replaced `4001`, removed `4002`, left `1000`, host_closed `4000`, expired `4000`.
  - `RoomPhase` = `'lobby' | 'playing' | 'roundOver' | 'matchOver'` (engine `aborted` is mapped by the server back to `'lobby'` with `engine = null`).
  - `RoomView`: `{ code, phase, hostId, settings: RulesConfig, players: RoomPlayerInfo[], you: { id, name, isHost }, game: PlayerGameView | null, autoPlayInMs: number | null }`; `RoomPlayerInfo` = `{ id, name, isHost, online, cardCount, score }`. `game` is null in lobby. `autoPlayInMs` is the remaining ms until the server auto-plays for the current offline actor when at least one other player is online and `phase === 'playing'`, else null.
- **Timings:** server constants `HEARTBEAT_STALE_MS = 45_000`, `AUTOPLAY_DELAY_MS = 15_000`, `HOST_TRANSFER_MS = 30_000`, `ROOM_TTL_MS = 86_400_000`; protocol `HEARTBEAT_INTERVAL_MS = 20_000`, `MAX_FRAME_BYTES = 16_384`.
- **Name normalization:** replace control chars (`\u0000-\u001F`, `\u007F`) with a space, collapse whitespace runs to one space, trim; valid iff length 1–16, else `invalid_name`.
- **Room lifecycle:** rooms are created only by `join { create: true }` into a nonexistent (or expired) code; empty rooms are deleted immediately (`storage.deleteAll()` + `deleteAlarm()`); expired rooms (`expiresAt <= now`) behave as nonexistent on join and send `closed { reason: 'expired' }` + close on alarm/message. `expiresAt`/`lastActivityAt` refresh to `now + ROOM_TTL_MS` on every processed client message (including `hb`).
- **Join precedence:** `join` with `create: true` creates a room (even if `token` is also present); otherwise a non-empty `token` triggers rejoin; otherwise tokenless join. Join errors in order: `room_exists` (create) / `room_not_found` / `bad_token` / `game_in_progress` / `room_full` / `invalid_name`.
- **Phase rules:** tokenless `join` only in lobby with < 4 seats; token `join` (rejoin) allowed in any phase; `updateSettings`/`startGame` host-only & lobby-only; `startNextRound` any seated player when `roundOver`; `rematch` any seated player when `matchOver` (and ≥ 2 seats, else `not_enough_players`); `backToLobby` host-only when `roundOver`/`matchOver`; `removePlayer` host-only (unknown → `unknown_player`; self → `illegal_action`; lobby any seat; non-lobby phases only offline seats, online target → `player_online`); `leaveRoom` any seat; `closeRoom` host-only.
- **Host transfer:** next **online** seat in clockwise seat order after the current host; if none online: on explicit host leave pick the next seat in seat order, on offline timeout the host stays host until someone is online. Host offline `HOST_TRANSFER_MS` with another online → transfer on alarm.
- **Leave/remove mid-game:** call engine `removePlayer(engine, playerId)`; if its result phase is `aborted` → room becomes `lobby` with `engine = null` and remaining seats; otherwise phase mirrors engine. Removed/left seat is deleted from `room.seats`; its socket gets `closed { reason: 'removed' | 'left' }` then close.
- **Auto-play:** only while `phase === 'playing'`, at least one other player is online, and the actionable actor (`engine.currentPlayerId`, including pending responders/chooser) is offline with `offlineSince + AUTOPLAY_DELAY_MS <= now`; apply `autoPlayActions(state)` with the captured actor id in a loop until the next actionable actor is online/not due or the round ends (cap ~50 iterations per alarm). Game pauses (no auto-play) when everyone is offline.
- **Alarm:** one alarm per DO; `scheduleAlarm(room, now)` sets the earliest of: `expiresAt`, each online seat's `lastSeenAt + HEARTBEAT_STALE_MS`, offline host transfer deadline (when another online), and auto-play deadline (when applicable). `alarm()` handles due items in order: expiry → heartbeat staleness → host offline transfer → auto-play; persists/broadcasts if changed; always reschedules.
- Work on a feature branch `feat/server` (worktree), never push. Commit per task with `[ACTION] short message` under 60 chars (e.g. `[FEAT] Add protocol package and schemas`).
- Design doc update: Task 1 updates §7.5 protocol section (message names, error codes, closed reasons, socket close codes, `RoomView` fields, `autoPlayInMs`) and Task 6's task adds the final alarm/timing notes if needed.

## Review Focus

Inputs/failure modes the spec implies but whose tests are easy to forget — each pinned in the task named:

1. **Concurrent first-join races** (two clients trying `create:true` on the same code, or two clients joining the last free seat): DO serialization must accept exactly one and reject the other with `room_exists` / `room_full`; seat ids/tokens stay unique and consistent. Tests in Task 2.
2. **Stale socket close after replacement/reconnect**: when a newer socket has bound the same seat, a late `webSocketClose` from the old socket must NOT mark the player offline, clear `activeConnId`, or clear presence in views. Tests in Tasks 2, 3, 5.
3. **Malformed/adversarial frames**: bad JSON, unknown `t`, missing fields, unknown extra keys, > `MAX_FRAME_BYTES`, duplicate `join`, commands before joining, wrong-actor or wrong-shape actions — each yields an error frame (or clean ignore) with no snapshot/seq/engine mutation. Tests in Tasks 1, 2, 4, 7.
4. **Expired room accessed before its alarm fires** (join/action/sync/hb against `expiresAt <= now`): must act as nonexistent (`room_not_found` / create allowed) or send `closed { reason: 'expired' }` and delete storage — never resurrect or mutate stale state. Tests in Task 6.
5. **Auto-play boundary cases**: multiple consecutive offline actors run to completion in one alarm; nobody online means zero engine mutations; an online actor is never auto-played; auto-play stops when the round ends and broadcasts the round result. Tests in Task 6.

---

## File map

```
packages/protocol/
├── package.json / tsconfig.json
├── src/
│   ├── index.ts        # re-exports
│   ├── constants.ts    # room code + name rules, limits, timings, error codes, closed reasons, close codes
│   ├── client.ts       # zod schemas + parseClientMessage + ClientMessage types
│   └── views.ts        # RoomPhase, RoomPlayerInfo, RoomView, server message types
└── test/
    ├── constants.test.ts
    └── client.test.ts
apps/server/
├── package.json / tsconfig.json / wrangler.jsonc / vitest.config.ts / worker-configuration.d.ts (generated)
├── src/
│   ├── index.ts        # Worker fetch router + RoomDO re-export
│   ├── room-state.ts   # ROOM_KEY, roomObjectName, SeatState, RoomSnapshot, snapshot factories
│   ├── room-do.ts      # RoomDO (all handlers, persistence, alarms, auto-play, broadcasting)
│   ├── views.ts        # buildRoomView, computeAutoPlayInMs
│   └── timings.ts      # HEARTBEAT_STALE_MS, AUTOPLAY_DELAY_MS, HOST_TRANSFER_MS, ROOM_TTL_MS
└── test/
    ├── env.d.ts        # ProvidedEnv augmentation for cloudflare:workers
    ├── tsconfig.json   # @cloudflare/vitest-plugin/types + worker-configuration include
    ├── helpers.ts      # TestClient, connect/createRoom/joinRoom, getRoom, patchRoom, triggerAlarm, drive helpers
    ├── worker.test.ts, join.test.ts, room-lifecycle.test.ts, game-flow.test.ts,
    ├── midgame.test.ts, reconnect.test.ts, presence.test.ts, e2e.test.ts
```

---

### Task 1: `@uno/protocol` package — constants, name rules, client message schemas, view types

**Files:**
- Create: `packages/protocol/package.json`, `packages/protocol/tsconfig.json`, `packages/protocol/src/constants.ts`, `packages/protocol/src/client.ts`, `packages/protocol/src/views.ts`, `packages/protocol/src/index.ts`
- Test: `packages/protocol/test/constants.test.ts`, `packages/protocol/test/client.test.ts`
- Modify: `docs/superpowers/specs/2026-12-25-uno-mobile-app-design.md` §7.5 (final message/error/closed lists, socket close codes, `RoomView` fields incl. `autoPlayInMs`)

**Interfaces:**
- `package.json`: name `@uno/protocol`, private, `type: module`, `main`/`types`/`exports["."]` → `./src/index.ts`, scripts `test: vitest run`, `typecheck: tsc --noEmit`; dependencies `zod` (latest v4-compatible; use `z.object`, `z.enum`, `z.discriminatedUnion`, `.strict()`, `safeParse`), `@uno/engine: workspace:*`. `tsconfig.json` extends `../../tsconfig.base.json`, includes `src` + `test`, `types: ["node"]`. Add via `pnpm --filter @uno/protocol add zod @uno/engine@workspace:*` style or by editing package.json then `pnpm install`.
- `src/constants.ts`:
  ```ts
  export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 31 chars, no 0 O 1 I L
  export const ROOM_CODE_LENGTH = 6;
  export function isValidRoomCode(value: string): boolean;
  export function normalizeRoomCode(raw: string): string | null; // trim + uppercase; valid ? code : null
  export const MIN_PLAYERS = 2; export const MAX_PLAYERS = 4; export const NAME_MAX_LENGTH = 16;
  export function normalizeDisplayName(raw: string): string | null;
  export const HEARTBEAT_INTERVAL_MS = 20_000;
  export const MAX_FRAME_BYTES = 16_384;
  export const CLOSE_CODES = { left: 1000, hostClosed: 4000, expired: 4000, replaced: 4001, removed: 4002 } as const;
  export const ERROR_CODES = ['bad_message','not_joined','already_joined','room_exists','room_not_found','room_full','game_in_progress','invalid_name','bad_token','not_host','wrong_phase','not_enough_players','illegal_action','unknown_player','player_online'] as const;
  export type ErrorCode = (typeof ERROR_CODES)[number];
  export const CLOSED_REASONS = ['left','removed','host_closed','expired','replaced'] as const;
  export type ClosedReason = (typeof CLOSED_REASONS)[number];
  ```
- `src/client.ts`:
  ```ts
  export const colorSchema = z.enum(['red', 'yellow', 'green', 'blue']);
  export const rulesConfigPatchSchema = z.object({ stackDraw2: z.boolean().optional(), stackDraw4: z.boolean().optional(), stackDraw4OnDraw2: z.boolean().optional(), stackDraw2OnDraw4: z.boolean().optional(), sevenZero: z.boolean().optional(), jumpIn: z.boolean().optional(), drawUntilPlayable: z.boolean().optional(), challengeWild4: z.boolean().optional(), callUno: z.boolean().optional(), matchMode: z.enum(['single', 'to500']).optional() }).strict();
  export type RulesConfigPatch = z.infer<typeof rulesConfigPatchSchema>;
  export const engineActionSchema: z.ZodType<Action>; // discriminatedUnion on 'type', strict objects: playCard { cardId: string.min(1), chosenColor?: color, swapTargetId?: string.min(1) }, drawCard, passTurn, callUno, catchUno, acceptPenalty, challengeWild4, chooseColor { color }
  export const clientMessageSchema; // strict union: join {name?: string, token?: string, create?: boolean}, hb, sync, updateSettings {patch}, startGame, action {action}, startNextRound, rematch, backToLobby, removePlayer {playerId: string.min(1)}, leaveRoom, closeRoom
  export type ClientMessage = z.infer<typeof clientMessageSchema>;
  export type ParseClientMessageResult = { ok: true; message: ClientMessage } | { ok: false; error: string };
  export function parseClientMessage(raw: string): ParseClientMessageResult; // JSON.parse + safeParse; never throws; on failure return a short error string (e.g. first issue message)
  ```
  The inferred `action` type must be directly assignable to the engine `Action` (keep the `z.ZodType<Action>` annotation or an `as` -free structural check; if zod v4 inference differs slightly, align the literal objects until `message.action` passes to `reduce` without casts).
- `src/views.ts`:
  ```ts
  import type { PlayerGameView, PublicEvent, RulesConfig } from '@uno/engine';
  import type { ClosedReason, ErrorCode } from './constants';
  export type RoomPhase = 'lobby' | 'playing' | 'roundOver' | 'matchOver';
  export interface RoomPlayerInfo { id: string; name: string; isHost: boolean; online: boolean; cardCount: number; score: number; }
  export interface RoomView { code: string; phase: RoomPhase; hostId: string; settings: RulesConfig; players: RoomPlayerInfo[]; you: { id: string; name: string; isHost: boolean }; game: PlayerGameView | null; autoPlayInMs: number | null; }
  export interface JoinedMessage { t: 'joined'; token?: string; seq: number; view: RoomView; }
  export interface StateMessage { t: 'state'; seq: number; view: RoomView; events: PublicEvent[]; }
  export interface ErrorMessage { t: 'error'; code: ErrorCode; message: string; }
  export interface ClosedMessage { t: 'closed'; reason: ClosedReason; }
  export type ServerMessage = JoinedMessage | StateMessage | ErrorMessage | ClosedMessage;
  ```
- `src/index.ts` re-exports all of the above.

- [ ] **Step 1: Write the failing tests**
  - `test/constants.test.ts`: `ROOM_CODE_ALPHABET` has length 31 and excludes `0 O 1 I L`; `isValidRoomCode('GHJKMN') === true`, `isValidRoomCode('ABCDEF') === true`, rejects `'ghjkmn'`, `'ABCDE'`, `'ABCDEFG'`, `'ABCDE0'`, `'ABCDEI'`, `'ABCDEL'`, `'ABCDEO'`, `'ABCDE1'`. `normalizeRoomCode('  ghjkmn ') === 'GHJKMN'`, invalid → null. `normalizeDisplayName`: `'  Aya   B '` → `'Aya B'`; `'Aya\nB'` → `'Aya B'`; `'Aya\u0000B'` → `'Aya B'`; `'Aya'` ok; `''`, `'   '`, `'x'.repeat(17)` → null; `'x'.repeat(16)` ok. Constants: `MIN_PLAYERS 2`, `MAX_PLAYERS 4`, `NAME_MAX_LENGTH 16`, `HEARTBEAT_INTERVAL_MS 20000`, `MAX_FRAME_BYTES 16384`; `ERROR_CODES` contains all 15 names; `CLOSED_REASONS` = `['left','removed','host_closed','expired','replaced']`; `CLOSE_CODES` = `{left:1000, hostClosed:4000, expired:4000, replaced:4001, removed:4002}`.
  - `test/client.test.ts`: every valid message parses (`parseClientMessage(JSON.stringify(m))` → `{ ok: true }` and `message` deep-equals `m`): join `{t:'join', name:'Aya'}`, `{t:'join', name:'Aya', create:true}`, `{t:'join', token:'tok'}`, `{t:'hb'}`, `{t:'sync'}`, `{t:'updateSettings', patch:{stackDraw2:true, matchMode:'to500'}}`, `{t:'startGame'}`, `{t:'action', action:{type:'playCard', cardId:'c1'}}`, playCard with chosenColor `'red'` & swapTargetId `'p2'`, `{type:'drawCard'}`, passTurn, callUno, catchUno, acceptPenalty, challengeWild4, `{type:'chooseColor', color:'green'}`, startNextRound, rematch, backToLobby, `{t:'removePlayer', playerId:'p2'}`, leaveRoom, closeRoom. Rejections (`ok:false`, non-empty `error`, never throws): `''`, `'not json'`, `'[]'`, `'null'`, `'{}'`, `{t:'bogus'}`, `{t:'join', name: 5}`, `{t:'join', token: 7}`, `{t:'join', name:'A', extra:1}`, `{t:'hb', extra:1}`, `{t:'updateSettings', patch:{unknownKey:true}}`, `{t:'updateSettings', patch:{stackDraw2:'yes'}}`, `{t:'action', action:{type:'playCard'}}`, `{t:'action', action:{type:'playCard', cardId:''}}`, `{t:'action', action:{type:'playCard', cardId:'c1', chosenColor:'purple'}}`, `{t:'action', action:{type:'fly'}}`, `{t:'action', action:{type:'drawCard', extra:1}}`, `{t:'removePlayer'}`, `{t:'startGame', extra:true}`.
- [ ] **Step 2: Run tests to verify they fail** — `pnpm install && pnpm --filter @uno/protocol exec vitest run` → FAIL (modules missing).
- [ ] **Step 3: Implement the protocol package** (files above) and update design doc §7.5 to the final message/error/closed lists, socket close codes, and `RoomView` fields.
- [ ] **Step 4: Run tests to verify they pass** — `pnpm --filter @uno/protocol test && pnpm --filter @uno/protocol typecheck` → PASS, tsc 0.
- [ ] **Step 5: Commit** — `git add packages/protocol pnpm-lock.yaml docs/superpowers/specs` and `git commit -m "[FEAT] Add protocol package and wire schemas"` (docs amend in same commit or a second `[DOCS]` commit).

---

### Task 2: Server scaffold, Worker routing, RoomDO WebSocket upgrade + create/join/rejoin lobby

**Files:**
- Create: `apps/server/package.json`, `apps/server/tsconfig.json`, `apps/server/wrangler.jsonc`, `apps/server/vitest.config.ts`, `apps/server/src/timings.ts`, `apps/server/src/room-state.ts`, `apps/server/src/views.ts`, `apps/server/src/room-do.ts`, `apps/server/src/index.ts`, `apps/server/test/env.d.ts`, `apps/server/test/tsconfig.json`, `apps/server/test/helpers.ts`, `apps/server/test/worker.test.ts`, `apps/server/test/join.test.ts`
- Generating: `apps/server/worker-configuration.d.ts` (via `wrangler types`)

**Interfaces:**
- `package.json`: name `@uno/server`, private, `type: module`, scripts `dev: wrangler dev`, `deploy: wrangler deploy`, `test: vitest run`, `typecheck: tsc --noEmit`; deps `@uno/engine: workspace:*`, `@uno/protocol: workspace:*`; devDeps `wrangler`, `@cloudflare/vitest-plugin` (latest; Vitest 5 needs plugin ≥ 1.4.0). If pnpm reports ignored build scripts for `workerd`/`esbuild`, approve them (`pnpm approve-builds` or add to `onlyBuiltDependencies` in `pnpm-workspace.yaml`) and commit.
- `wrangler.jsonc`:
  ```jsonc
  {
    "$schema": "node_modules/wrangler/config-schema.json",
    "name": "uno-server",
    "main": "src/index.ts",
    "compatibility_date": "2026-12-25",
    "durable_objects": { "bindings": [{ "name": "ROOM", "class_name": "RoomDO" }] },
    "migrations": [{ "tag": "v1", "new_sqlite_classes": ["RoomDO"] }],
    "observability": { "enabled": true, "traces": { "enabled": true } }
  }
  ```
- `tsconfig.json` extends `../../tsconfig.base.json`; compilerOptions `{ "types": ["@cloudflare/vitest-plugin/types"] }` (keep `strict`); include `["src", "test", "worker-configuration.d.ts", "vitest.config.ts"]`. Run `pnpm --filter @uno/server exec wrangler types` after deps install to generate `worker-configuration.d.ts` (Env with `ROOM: DurableObjectNamespace<RoomDO>` + runtime types). `test/env.d.ts`: `declare module "cloudflare:workers" { interface ProvidedEnv extends Env {} }` (adjust to whatever the generated types/plugin expect). `vitest.config.ts`:
  ```ts
  import { cloudflareTest } from '@cloudflare/vitest-plugin';
  import { defineConfig } from 'vitest/config';
  export default defineConfig({ plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' } })], test: { include: ['test/**/*.test.ts'] } });
  ```
- `src/timings.ts`: `export const HEARTBEAT_STALE_MS = 45_000; export const AUTOPLAY_DELAY_MS = 15_000; export const HOST_TRANSFER_MS = 30_000; export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;`
- `src/room-state.ts`:
  ```ts
  export const ROOM_KEY = 'room';
  export function roomObjectName(code: string): string; // `room:${code}`
  export interface SeatState { id: string; tokenHash: string; name: string; joinedAt: number; activeConnId: string | null; online: boolean; offlineSince: number | null; lastSeenAt: number; }
  export interface RoomSnapshot { code: string; createdAt: number; lastActivityAt: number; expiresAt: number; hostId: string; seq: number; phase: RoomPhase; settings: RulesConfig; seats: SeatState[]; engine: GameState | null; }
  export interface SocketAttachment { playerId: string | null; connId: string | null; }
  export function touchRoom(room: RoomSnapshot, now: number): void; // lastActivityAt = now; expiresAt = now + ROOM_TTL_MS
  export function createLobbyRoom(input: { code: string; name: string; tokenHash: string; now: number; id?: string }): { room: RoomSnapshot; seat: SeatState }; // host seat id = id ?? crypto.randomUUID(); phase 'lobby'; settings = clone(OFFICIAL_RULES); seq 1; engine null; expiresAt = now + ROOM_TTL_MS
  export function hashToken(token: string): Promise<string>; // SHA-256 hex via crypto.subtle.digest
  export function generateToken(): string; // 32 random bytes base64url (43 chars, no padding)
  ```
- `src/views.ts` (server): `export function computeAutoPlayInMs(room: RoomSnapshot, now: number): number | null` (Task 2: implement as a stub returning `null`; Task 6 implements `autoPlayAt` and the final formula) and `export function buildRoomView(room: RoomSnapshot, viewerId: string, now: number): RoomView`:
  - `players` from `room.seats` mapped with engine player lookup: `{ id, name, isHost: seat.id === room.hostId, online: seat.online, cardCount: enginePlayer?.hand.length ?? 0, score: enginePlayer?.score ?? 0 }`.
  - `you` from the viewer seat: `{ id, name, isHost }` (if viewer not seated, still return with name ''; server never broadcasts to unseated viewers).
  - `game`: `room.engine ? toPlayerView(room.engine, viewerId) : null`.
  - `settings`, `phase`, `hostId`, `code`, `autoPlayInMs: computeAutoPlayInMs(room, now)` (cloned).
- `src/index.ts` Worker:
  - `export { RoomDO } from './room-do'; export default { async fetch(request, env): Promise<Response> { ... } } satisfies ExportedHandler<Env>;`
  - Routes: `GET /health` → `Response.json({ ok: true })`; path matching `/api/rooms/:raw/ws`: non-GET → 405 `{ error: 'method_not_allowed' }`; `normalizeRoomCode(raw)` null → 400 `{ error: 'bad_room_code' }`; `request.headers.get('Upgrade')?.toLowerCase() !== 'websocket'` → 426 `{ error: 'upgrade_required' }`; else `return env.ROOM.getByName(roomObjectName(code)).fetch(request);` (if the installed types lack `getByName`, use `env.ROOM.get(env.ROOM.idFromName(roomObjectName(code)))`). Anything else → 404 `{ error: 'not_found' }`.
- `src/room-do.ts` `RoomDO extends DurableObject<Env>`:
  - `fetch(request)`: require `Upgrade: websocket` (else 426 JSON `{ error: 'upgrade_required' }`); `const [client, server] = Object.values(new WebSocketPair()); this.ctx.acceptWebSocket(server); server.serializeAttachment({ playerId: null, connId: null } satisfies SocketAttachment); return new Response(null, { status: 101, webSocket: client });`
  - Helpers: `send(ws, msg: ServerMessage)`, `sendError(ws, code, message)`, `closeWith(ws, reason, code)` (send `closed` then `ws.close(code, reason)`); `loadRoom()` = `this.ctx.storage.get<RoomSnapshot>(ROOM_KEY)`; `persist(room, now)` = `await this.ctx.storage.put(ROOM_KEY, room); await this.ctx.storage.setAlarm(room.expiresAt);` (Task 2 schedules only the room expiry; Task 6 replaces with `nextDeadline`).
  - `webSocketMessage(ws, message)`: reject non-string (`error bad_message`), `message.length > MAX_FRAME_BYTES` (`error bad_message`), parse via `parseClientMessage` (failure → error `bad_message`); read attachment via `ws.deserializeAttachment() as SocketAttachment | null`. If `attachment?.playerId == null`: only `join` is allowed (other message types → error `not_joined`); call `handleJoin(ws, message)`. Else call `handleBoundMessage(ws, attachment, message)` — Task 2 bound-message handling: `message.t === 'join'` → send `error { code: 'already_joined' }` (no state change); any other type → send `error { code: 'illegal_action', message: 'Unsupported message type' }` placeholder (later tasks replace it with the real handlers). No state mutation on bad frames.
  - `handleJoin(ws, msg)` (only for `join`, else no-op):
    - `now = Date.now()`; `room = await this.loadRoom()`; if `room && room.expiresAt <= now` → `await this.ctx.storage.deleteAll(); await this.ctx.storage.deleteAlarm(); room = undefined;`.
    - If `msg.create === true`: if `room` → error `room_exists`; else create token/hash/seat via `generateToken`, `hashToken`, `createLobbyRoom`; `connId = crypto.randomUUID()`; set seat `activeConnId = connId`, `online = true`, `offlineSince = null`, `lastSeenAt = now`; `ws.serializeAttachment({ playerId: seat.id, connId })`; `await this.persist(room, now)`; send `joined { token, seq: room.seq, view: buildRoomView(room, seat.id, now) }`.
    - Else if `typeof msg.token === 'string' && msg.token.length > 0`: if no `room` → `room_not_found`; `hash = await hashToken(msg.token)`; find seat with `seat.tokenHash === hash`; none → `bad_token`. Replacement: for each existing socket from `this.ctx.getWebSockets()` whose attachment has `playerId === seat.id` and `connId === seat.activeConnId` (and is not `ws`): send `closed { reason: 'replaced' }`, close `4001`. Set new `connId`, `activeConnId`, `online = true`, `offlineSince = null`, `lastSeenAt = now`, `touchRoom(room, now)`; if seat was not previously online: `room.seq += 1` (presence changed) and after persist broadcast `state` (events `[]`) to other bound sockets; `ws.serializeAttachment({ playerId: seat.id, connId })`; `await this.persist(room, now)`; send `joined { seq: room.seq, view }` (no `token` property).
    - Else (tokenless join): no room → `room_not_found`; `room.phase !== 'lobby'` → `game_in_progress`; `room.seats.length >= MAX_PLAYERS` → `room_full`; `name = normalizeDisplayName(msg.name ?? '')`, null → `invalid_name`; create new seat (token/hash/id/connId, online true), push to `room.seats`, `room.seq += 1`, `touchRoom`, serialize attachment, `await this.persist(room, now)`; send `joined { token, seq: room.seq, view }` to joiner; broadcast `state { seq, view (personalized), events: [] }` to every other bound socket (attachments with `playerId` and `connId === seat.activeConnId`).
  - `webSocketClose(ws, code, reason, wasClean)` in Task 2: only reply close handshake (`if (code >= 1000 && code < 5000 && ![1004,1005,1006,1015].includes(code)) ws.close(code, reason); else ws.close();`). Presence on close arrives in Task 3.
  - `webSocketError(ws)`: `try { ws.close(1011, 'error'); } catch {}`.
  - `alarm()` in Task 2: minimal (if `expiresAt <= now` delete storage; else reschedule); Task 6 implements fully.
- `test/helpers.ts` (test-side, uses `env` + `exports` from `cloudflare:workers`, `runInDurableObject` + `runDurableObjectAlarm` from `cloudflare:test`):
  ```ts
  export function roomStub(code: string); // env.ROOM.getByName(roomObjectName(code)) (or idFromName/get)
  export async function getRoom(code: string): Promise<RoomSnapshot | undefined>; // via runInDurableObject + storage.get(ROOM_KEY)
  export async function patchRoom(code: string, fn: (room: RoomSnapshot) => void): Promise<void>; // read, mutate, put
  export async function triggerAlarm(code: string): Promise<void>; // runDurableObjectAlarm(stub); if false, runInDurableObject(stub, (inst) => inst.alarm())
  export interface TestClient { ws: WebSocket; rawFrames: string[]; messages: ServerMessage[]; closed: Promise<CloseEvent>; send(msg: ClientMessage): void; sendRaw(text: string): void; next(pred?, timeoutMs?): Promise<ServerMessage>; waitForMessage(pred, timeoutMs?): Promise<ServerMessage>; close(code?): void; playerId: string; token?: string; view: RoomView; }
  export async function connect(code: string): Promise<TestClient>; // stub.fetch('https://room.test/ws', { headers: { Upgrade: 'websocket' } }); ws.accept(); listeners push parsed messages + rawFrames; resolve `closed` on close
  export async function createRoom(code: string, name: string): Promise<TestClient>; // connect + send join {create:true,name} + await joined; sets client.playerId/token/view
  export async function joinRoom(code: string, name: string): Promise<TestClient>; // connect + send join {name}
  ```
  `next(pred, timeoutMs = 2000)` waits for the next unconsumed message matching `pred` (cursor), failing with the message log on timeout. `waitForMessage(pred)` scans all messages without consuming. Tests use unique valid codes per test (e.g. `'ABCDEF'`, `'GHJKMN'`, `'PQRSTU'`, `'WXYZ23'`, `'345678'`, `'9ABCDE'` — all valid in the alphabet).

- [ ] **Step 1: Write failing tests**
  - `test/worker.test.ts`: `/health` via `exports.default.fetch('https://uno.test/health')` → 200 `{ ok: true }`; unknown `GET /nope` → 404 `{ error: 'not_found' }`; `GET /api/rooms/abc/ws` → 400 `{ error: 'bad_room_code' }`; `GET /api/rooms/ABCDE0/ws` → 400; `GET /api/rooms/GHJKMN/ws` without Upgrade → 426 `{ error: 'upgrade_required' }`; `POST /api/rooms/GHJKMN/ws` → 405 `{ error: 'method_not_allowed' }`; DO stub upgrade check: `await roomStub('ABCDEF').fetch('https://room.test/')` → 426; Worker WS upgrade end-to-end: `const res = await exports.default.fetch('https://uno.test/api/rooms/WXYZ23/ws', { headers: { Upgrade: 'websocket' } })` → status 101, `res.webSocket` present; accept, send `join {create:true,name:'Aya'}`, receive `joined` with `view.code 'WXYZ23'`, then close. (If `exports.default.fetch` does not surface `.webSocket` in this runtime, test Worker routing via the 101 status + keep DO-stub upgrade coverage, and note the deviation in the report.)
  - `test/join.test.ts`: create 'ABCDEF' host 'Aya' → `joined`: token matches `/^[A-Za-z0-9_-]{40,}$/`, `seq 1`, `view` `{ code:'ABCDEF', phase:'lobby', hostId: playerId, settings: OFFICIAL_RULES, players:[{ id: playerId, name:'Aya', isHost:true, online:true, cardCount:0, score:0 }], you:{ id: playerId, name:'Aya', isHost:true }, game:null, autoPlayInMs:null }`; stored snapshot: 1 seat, `tokenHash` is 64 hex chars and `JSON.stringify(snapshot)` does NOT contain the raw token, `activeConnId` non-null, `online true`, `expiresAt - createdAt === ROOM_TTL_MS`, `seq 1`. Second player 'Yacine' joins 'ABCDEF' → own token differs, `view.players` has 2 entries with Aya `isHost true`; Aya's client receives `state` with `seq 2`, view listing Yacine; Aya's `rawFrames` never contain Yacine's token. Create on existing code → `error { code:'room_exists' }`. Create invalid names `''`, `'   '`, `'x'.repeat(17)` → `error { code:'invalid_name' }` and no snapshot stored; create with `'  Aya   B '` → `view.you.name === 'Aya B'`. Join nonexistent 'GHJKMN' → `room_not_found`; token join on nonexistent → `room_not_found`; bad token on existing room → `bad_token`. Room full: 4 joins on 'PQRSTU' ok, 5th → `room_full`. Pre-join socket sending `hb`/`sync`/`startGame` → `not_joined`. Bad frames on fresh socket: `'not json'`, `'{"t":"bogus"}'`, `'{"t":"join","name":"A","extra":1}'`, `'x'.repeat(20_000)` → each `error { code:'bad_message' }`, then valid `join {name:'Zed'}` still works (no state mutated by bad frames: `getRoom` unchanged/undefined). Rejoin with token in lobby: new socket sends `join { token }` → `joined` without own `token` property, `view.you.id === playerId`, host stays Aya; replacing an open socket: second socket with Aya's token while first open → new gets `joined`; old receives `closed { reason:'replaced' }` and its `closed` promise resolves with code `4001`; snapshot seat stays online with `activeConnId` = new connId. Concurrent races: open two sockets and send `join {create:true, name}` on both to the same unused code before awaiting either reply → exactly one receives `joined` (seq 1) and the other `error { code:'room_exists' }`; snapshot has exactly one seat and `hostId` = that winner's id. Fill a room to 3 seats, open two more sockets and send `join {name}` on both concurrently for the last seat → exactly one `joined`, the other `error { code:'room_full' }`; snapshot has 4 seats with unique ids and unique `tokenHash` values.
- [ ] **Step 2: Run tests to verify they fail** — `pnpm --filter @uno/server exec vitest run test/worker.test.ts test/join.test.ts` → FAIL (module/config missing).
- [ ] **Step 3: Implement scaffold + Worker + RoomDO Task 2 behavior + views + test helpers.** Handle the `@uno/engine` TS-source resolution: Wrangler/Vite should resolve `@uno/engine` exports to `./src/index.ts`; if the workers pool cannot transform/import the TS source, add a minimal build for the engine package (tsc emit to `dist` + exports pointing there, plus a root build step) and note it in the report.
- [ ] **Step 4: Run tests to verify they pass** — `pnpm --filter @uno/server test && pnpm --filter @uno/server typecheck` → PASS, tsc 0 (also run `pnpm --filter @uno/engine test` once to confirm untouched).
- [ ] **Step 5: Commit** — `git add apps/server pnpm-lock.yaml pnpm-workspace.yaml packages/engine` (only if fallback build needed) and `git commit -m "[FEAT] Add server Worker, RoomDO, and room join"`.

---

### Task 3: Lobby commands, presence basics (close / hb / sync), host transfer on explicit leave

**Files:**
- Modify: `apps/server/src/room-do.ts`
- Test: `apps/server/test/room-lifecycle.test.ts`

**Interfaces:**
- Complete `handleBoundMessage(ws, attachment, msg)` for bound sockets (validation order): load room; missing → send `closed { reason: 'expired' }` + close 4000; `room.expiresAt <= now` → expire storage/alarm + send closed expired + close 4000 to all bound sockets; seat with `seat.id === attachment.playerId` missing → send `closed { reason: 'removed' }` + close 4002; `seat.activeConnId !== attachment.connId` → send `closed { reason: 'replaced' }` + close 4001. Then update `seat.lastSeenAt = now`, `touchRoom(room, now)`; if `!seat.online` set `online = true`, `offlineSince = null` and mark presence changed.
- Task 3 commands (non-lobby phases return `wrong_phase` for `updateSettings`/`removePlayer`/`leaveRoom`/`closeRoom`; `startGame`/`action`/`startNextRound`/`rematch`/`backToLobby` temporarily return `error { code: 'illegal_action', message: 'Unsupported message' }` until Task 4):
  - `hb`: persist touched timestamp (and presence-restore change); broadcast `state` with events `[]` only when presence changed (then bump `seq` once); otherwise no broadcast and no seq change. No reply frame.
  - `sync`: persist; if presence changed bump `seq` once and broadcast `state []` to everyone (requester receives it too); otherwise send requester a `state { seq, view: buildRoomView(room, seatId, now), events: [] }` frame directly (no broadcast, seq unchanged).
  - `updateSettings`: host only (`not_host`); lobby only (`wrong_phase`); `room.settings = { ...room.settings, ...patch }`; changed → seq++, persist, broadcast `state []` (to all bound sockets including sender).
  - `removePlayer`: host only; target seat exists (`unknown_player`); target is host → `illegal_action`; lobby only (`wrong_phase` for now; Task 5 extends); remove target seat; send target's bound socket (if any) `closed { reason: 'removed' }` + close 4002; if no seats remain → deleteAll + deleteAlarm; else seq++, persist, broadcast `state []` to remaining; persist order: storage first, then socket closes/broadcast.
  - `leaveRoom`: lobby only (`wrong_phase` for now; Task 5 extends); any seat. Capture old seat index; remove seat. If leaving seat is host and seats remain: new host = scan remaining seats clockwise from the removed seat's old index (`start = oldIndex % remaining.length`, walk `i = 0..remaining.length-1`), pick the first **online** seat; if none online pick `seats[start]`. If no seats remain → send leaver `closed { reason: 'left' }` + close 1000, deleteAll + deleteAlarm, return. Otherwise seq++, persist, send leaver `closed { reason: 'left' }` + close 1000, broadcast `state []` to remaining (host change visible).
  - `closeRoom`: host only (`not_host`); send every bound socket `closed { reason: 'host_closed' }` + close 4000; deleteAll + deleteAlarm.
- `webSocketClose(ws, code, reason)`: load room (if missing/expired do nothing but reply close handshake); attachment `{ playerId, connId }`; if seat exists and `seat.activeConnId === connId`: set `activeConnId = null`; if `seat.online` → `online = false`, `offlineSince = now`; seq++, persist, broadcast `state []` to remaining bound sockets (closed socket skipped because its seat's `activeConnId` no longer matches). If seat missing or `activeConnId !== connId` (stale/replaced socket) → no room mutation. Always reply close handshake: `if (code >= 1000 && code < 5000 && ![1004,1005,1006,1015].includes(code)) ws.close(code, reason); else ws.close();`.
- Generic flow for bound commands: validate + mutate loaded room; if error → only persist touch/presence-restore if needed (bump seq & broadcast others only if presence changed) and send `error` to requester; if success → bump `seq` once if presence changed or command changed (not twice), persist before any send/broadcast, then send `closed`/`error` frames and broadcast `state { seq, view, events }` (events `[]` for Task 3).
- Broadcast helper: iterate `this.ctx.getWebSockets()`; include only sockets whose attachment has a non-null `playerId`, whose seat exists, and whose `attachment.connId === seat.activeConnId`; skip an excluded socket if given.

- [ ] **Step 1: Write the failing test** — `apps/server/test/room-lifecycle.test.ts` (fresh valid room code per test, e.g. `ABCDEF`, `GHJKMN`, `PQRSTU`, `WXYZ23`, `345678`, `9ABCDE`, `234567`, `89ABCD`, `CDEFGH`, `JKMN23`, `PQRS78`, `TUVWXY`, `Z23456`, `789ABC`):
  - settings: A host + B on `ABCDEF`; B `updateSettings {patch:{stackDraw2:true}}` → error `not_host`; A `updateSettings {patch:{stackDraw2:true, matchMode:'to500'}}` → both receive `state` seq 3, `view.settings` equals `{...OFFICIAL_RULES, stackDraw2:true, matchMode:'to500'}`; snapshot settings match. B sends raw `{"t":"updateSettings","patch":{"bogus":true}}` → error `bad_message`, seq unchanged.
  - removePlayer lobby: A host, B, C on `GHJKMN`: B `removePlayer C` → `not_host`; A `removePlayer 'zz'` → `unknown_player`; A `removePlayer` self → `illegal_action`; A `removePlayer C` → C receives `closed {reason:'removed'}`, C's closed code 4002; A & B receive `state` seq+1, players `[A,B]`; snapshot seats `[A,B]`.
  - host leave prefers online: A host, B, C on `PQRSTU`; `patchRoom` sets B `online=false`; A `leaveRoom` → A gets `closed {reason:'left'}` + close code 1000; B & C get `state` hostId `C`, players `[B,C]`; C view `you.isHost true`, A absent. Non-host leave keeps host: A host, B, C on `WXYZ23`; B leaves → A & C state hostId `A`, players `[A,C]`.
  - last seat leave: A alone on `345678` sends `leaveRoom` → closed left + close 1000; `getRoom` undefined; fresh client can `create:true` on `345678` again.
  - closeRoom: A host + B on `9ABCDE`: B `closeRoom` → `not_host`; A `closeRoom` → both get `closed {reason:'host_closed'}` and close code 4000; `getRoom` undefined; fresh client can create on `9ABCDE`.
  - socket close offline + reconnect: A + B lobby on `234567`; B's socket closes (1000) → A receives `state` seq+1 with B `online:false`; snapshot B `online false`, `activeConnId null`, `offlineSince` number. B reconnects with token (`connect` + `join {token}`) → `joined` without `token` property, view B `online:true`; A receives `state` with B `online:true`; snapshot B `online true`, `offlineSince null`.
  - stale close after replacement is a no-op: A + B on `89ABCD`; B2 opens with B's token while B's first socket is still open → B1 gets `closed {reason:'replaced'}` + close 4001; after B1's `closed` promise resolves, snapshot B still `online true`, `activeConnId` = B2's conn, seq unchanged by the stale close (no extra state broadcast to A).
  - hb & sync: A on `CDEFGH`; record snapshot; A sends `hb` → snapshot `lastSeenAt` increased, `seq` unchanged, `expiresAt` refreshed; no `state` message broadcast (A's messages contain no state frame after a short settle). A sends `sync` → receives `state` with `seq` current, `view.you.id === A.playerId`, `events: []`; snapshot seq unchanged. Patched-offline restore: `patchRoom` sets A `online=false`, `offlineSince=now`; A sends `hb` → snapshot A `online true`, `offlineSince null`, `seq` +1 (presence change broadcast if another client is present; use a room with A+B for that assertion).
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/server exec vitest run test/room-lifecycle.test.ts` → FAIL (handlers unsupported).
- [ ] **Step 3: Implement the Task 3 handlers, presence-on-close, and broadcast helper in `room-do.ts`.**
- [ ] **Step 4: Run tests to verify they pass** — `pnpm --filter @uno/server test && pnpm --filter @uno/server typecheck` → PASS, tsc 0.
- [ ] **Step 5: Commit** — `git add apps/server && git commit -m "[FEAT] Add lobby commands, presence, and host transfer"`.

---

### Task 4: Start game, reducer actions, round flow, rematch, back to lobby, event broadcasting + privacy

**Files:**
- Modify: `apps/server/src/room-do.ts` (replace Task 3 placeholders; event-carrying broadcasts), `apps/server/src/index.ts` only if needed
- Test: `apps/server/test/game-flow.test.ts`; extend `apps/server/test/helpers.ts` with `driveToResults`, `waitForSnapshot`, `waitForClientSeq`, `assertStatePrivacy` (details below)

**Interfaces:**
- Engine helpers used only in the DO: `createMatch`, `startNextRound`, `reduce`, `autoPlayActions` (not in DO), `toPlayerView`, `toPublicEvents`.
- `phaseFromEngine(phase: GameState['phase']): RoomPhase`: `'playing' → 'playing'`, `'roundOver' → 'roundOver'`, `'matchOver' → 'matchOver'`, `'aborted' → 'lobby'` (callers set `engine = null` when aborted).
- Commands:
  - `startGame`: host only (`not_host`); lobby only (`wrong_phase`); `seats.length < MIN_PLAYERS` → `not_enough_players`; random seed = `crypto.getRandomValues(new Uint32Array(1))[0]`; `room.engine = createMatch({ players: room.seats.map(s => ({ id: s.id, name: s.name })), config: room.settings, seed }); room.phase = 'playing'`; changed → seq++, persist, broadcast `state { events: [] }`.
  - `action`: requires `room.engine && room.phase === 'playing'`, else `wrong_phase`; `result = reduce(room.engine, seat.id, msg.action)`; failure → `error { code: 'illegal_action', message: result.error.message }` with no engine/seq change (touch/presence only); success → `room.engine = result.state`, `room.phase = phaseFromEngine(result.state.phase)`, seq++, persist, broadcast `state` with `events: result.events` (sanitized per recipient in the broadcaster: `toPublicEvents(recipientSeatId, engineEvents)`).
  - `startNextRound`: requires `room.phase === 'roundOver' && room.engine`, else `wrong_phase`; any seated player; fresh random seed; `room.engine = startNextRound(room.engine, seed); room.phase = 'playing'`; seq++, persist, broadcast `state { events: [] }`.
  - `rematch`: requires `room.phase === 'matchOver' && room.engine`, else `wrong_phase`; any seated player; `seats.length < MIN_PLAYERS` → `not_enough_players`; fresh seed; `room.engine = createMatch({ players: seats.map(...), config: room.settings, seed }); room.phase = 'playing'`; seq++, persist, broadcast `state { events: [] }`.
  - `backToLobby`: host only (`not_host`); phase must be `'roundOver'` or `'matchOver'` (else `wrong_phase`); `room.engine = null; room.phase = 'lobby'`; seq++, persist, broadcast `state { events: [] }`.
- Broadcast sends to every bound active socket: `{ t: 'state', seq: room.seq, view: buildRoomView(room, seat.id, now), events: toPublicEvents(seat.id, engineEvents) }`; `toPlayerView` and `toPublicEvents` are the only path from engine state to wire (no raw engine state, other hands, `guilty`/`sourceId`, or unredacted draw/reveal events).
- `buildRoomView(room, viewerId, now)` must include `game: room.engine ? toPlayerView(room.engine, viewerId) : null` and `autoPlayInMs: computeAutoPlayInMs(room, now)` (null in this task's tests except when an offline actor exists).
- Test helpers added to `apps/server/test/helpers.ts` (import `autoPlayActions` from `@uno/engine`):
  - `waitForSnapshot(code, pred, timeoutMs = 2000): Promise<RoomSnapshot>` — polls `getRoom(code)` every 5ms until `room && pred(room)`, else throws.
  - `waitForClientSeq(client, seq, timeoutMs = 2000)` — polls `client.messages` until a `state`/`joined` message with `seq >= seq` exists, returns that message.
  - `frameForSeq(client, seq): string` — the raw frame text whose parsed message has that seq (helpers keep `messages` and `rawFrames` aligned).
  - `driveToNonPlaying(code, clientsByPlayerId): Promise<RoomSnapshot>` — loop while current snapshot phase is `'playing'`: `actions = autoPlayActions(room.engine!)`, `client = clientsByPlayerId.get(room.engine!.currentPlayerId)!`, for each action: `before = (await getRoom(code))!.seq; client.send({ t: 'action', action }); await waitForSnapshot(code, r => r.seq > before);` then loop; returns snapshot once phase is `roundOver` or `matchOver`.
  - `driveRoundWithPrivacyChecks(code, clientsByPlayerId)`: same loop but after each action's seq bump: wait for every client to receive that seq (`waitForClientSeq`), then for each client run the privacy assertions on `frameForSeq(client, seq)` and the post-action snapshot: while snapshot phase is `'playing'` and snapshot.engine exists — for every engine player other than the viewer, none of that player's current hand card ids appear as `"<id>"` in the viewer's frame; the viewer's own hand (if non-empty) has at least one of its card ids present in the viewer's frame; parsed `state.events` for that frame: every `cardsDrawn` event has `'cards' in event` iff `event.playerId === viewerId`; every `challengeResolved` event has `'revealedHand' in event` iff `event.challengerId === viewerId`. Return final snapshot.
- [ ] **Step 1: Write the failing tests** — `apps/server/test/game-flow.test.ts` (fresh valid room codes per test):
  - start & errors: A host + B on `ABCDEF`: B `startGame` → `not_host`; A `startGame` → both receive `state` phase `'playing'`, `seq 3`, `game` non-null for both; for each client: `view.game.you.hand.length === view.game.players.find(p => p.id === me).cardCount`, all cardCounts ≥ 7 and sum ∈ {14, 16}, `view.game.topCard` non-null; if `view.game.pending?.kind === 'chooseColor'` then `view.game.activeColor === null` and `view.game.you.playableCardIds` is `[]` (for the chooser and non-chooser); else `view.game.activeColor` non-null. A `startGame` again → `wrong_phase`; `action` sent from a non-current client (pick other player from snapshot.engine.currentPlayerId; sample action from `autoPlayActions(engine)[0]`) → error `illegal_action` and snapshot `seq`/`engine` unchanged; current actor sends raw `{"t":"action","action":{"type":"fly"}}` → `bad_message`; current actor sends `{t:'action', action:{type:'playCard', cardId:'not-in-hand'}}` → `illegal_action`, snapshot unchanged. In a lobby room, host sends `action` → `wrong_phase`.
  - full 2P single-round match with privacy checks: A host + B on `GHJKMN`; A `startGame`; `end = await driveRoundWithPrivacyChecks('GHJKMN', map)`; expect `end.phase === 'matchOver'`, `end.engine.phase === 'matchOver'`, `roundResult.matchWinnerId` defined and in `players`, sum of `roundResult.scores` === `roundResult.roundPoints`, winner score === `roundResult.roundPoints`. Each client's latest state message: `view.phase === 'matchOver'`, `view.game.roundResult.hands` has entries for both players, scores match. Across all parsed `state` messages of both clients: event types include `cardPlayed`, `turnChanged`, `roundEnded`; every `cardsDrawn` event seen by the non-drawer has no `cards` key; every `challengeResolved` seen by the non-challenger has no `revealedHand` key.
  - rematch: continue from a matchOver state (or fresh room `PQRSTU` driven to matchOver): non-host B sends `rematch` → both receive `state` phase `'playing'`, `view.game.round === 1`, all players' `score === 0`, cardCounts ≥ 7 (sum 14 or 16), seq +1; snapshot `engine.round === 1`, all scores 0.
  - to500 multi-round flow: A host + B on `WXYZ23`; A `updateSettings {patch:{matchMode:'to500'}}`; A `startGame`; loop: `s = await driveToNonPlaying(code, map)`; while `s.phase === 'roundOver'`: assert `s.engine.roundResult.matchWinnerId === undefined`, `view.game.roundResult` present with scores sum > 0; B (non-host) sends `startNextRound` → both receive `state` phase `'playing'`, `view.game.round === s.engine.round + 1`, scores preserved (sum equal to previous cumulative), dealer id changed from `s.engine.dealerId`, then re-drive (cap 30 rounds; must reach `matchOver`); at `matchOver`: winner score ≥ 500 and `matchWinnerId` set. Then B `backToLobby` → `not_host`; A `backToLobby` → both receive `state` phase `'lobby'`, `game === null`, `view.players` still 2 with `cardCount 0`, `score 0`, `view.settings.matchMode === 'to500'`; snapshot `engine null`, `phase 'lobby'`. B sends `startNextRound` / `rematch` in lobby → `wrong_phase`. Separate small room: `startNextRound` while playing → `wrong_phase`; `rematch` while `roundOver` → `wrong_phase`; `backToLobby` while playing → `wrong_phase`.
- [ ] **Step 2: Run tests to verify they fail** — `pnpm --filter @uno/server exec vitest run test/game-flow.test.ts` → FAIL.
- [ ] **Step 3: Implement startGame, action, startNextRound, rematch, backToLobby and event-carrying broadcasts; add the helpers.**
- [ ] **Step 4: Run tests to verify they pass** — `pnpm --filter @uno/server test && pnpm --filter @uno/server typecheck` → PASS, tsc 0.
- [ ] **Step 5: Commit** — `git add apps/server && git commit -m "[FEAT] Add game actions, round flow, and redacted broadcasts"`.

---

### Task 5: Mid-game leave/remove, reconnect, socket replacement, hibernation persistence

**Files:**
- Modify: `apps/server/src/room-do.ts` (extend `removePlayer`/`leaveRoom` beyond lobby; engine `removePlayer` integration), `apps/server/test/helpers.ts` if needed
- Test: `apps/server/test/midgame.test.ts`, `apps/server/test/reconnect.test.ts`

**Interfaces:**
- `removePlayer` (host only) in non-lobby phases (`playing`, `roundOver`, `matchOver`): target must exist (`unknown_player`), not the host (`illegal_action`), and be **offline** (`seat.online === false`, else error `player_online`). Apply:
  - Store phase before removal. If `room.phase === 'playing'`: `{ state, events } = removePlayer(room.engine, targetId)`; if `state.phase === 'aborted'` → `room.engine = null; room.phase = 'lobby'`; else `room.engine = state; room.phase = phaseFromEngine(state.phase)`. If prior phase was `roundOver`/`matchOver`: `{ state, events } = removePlayer(room.engine, targetId); room.engine = state` (phase unchanged).
  - Remove target from `room.seats`. If `room.seats.length === 0` → delete storage/alarm (and close target socket if bound). Otherwise seq++ (once, combined with presence), persist, send target's bound socket (if any) `closed { reason: 'removed' }` + close 4002, broadcast `state` with `events` (the engine `playerRemoved`/`turnChanged`/`roundAborted` events sanitized per recipient) to remaining bound sockets.
- `leaveRoom` in any phase: any seat. Capture old index; remove seat. If engine exists and old phase !== `'lobby'`: `{ state, events } = removePlayer(room.engine, seatId)`; if `state.phase === 'aborted'` → `room.engine = null; room.phase = 'lobby'`; else `room.engine = state; room.phase = phaseFromEngine(state.phase)` (for results phases, phase unchanged). If the leaver was host and seats remain → host = choose-new-host (same rule as Task 3: first online scanning clockwise from removed index, else next seat at that index). If no seats remain → send leaver `closed { reason: 'left' }` + close 1000, deleteAll + deleteAlarm, return. Else seq++, persist, send leaver `closed { reason: 'left' }` + close 1000, broadcast `state` with `events` to remaining. Note the host-leaver socket is closed and no longer broadcast to.
- Reconnect with token works in every phase (Task 2 join): when a seat was marked offline by socket close (Task 3), rejoining restores `online = true`, `offlineSince = null`, bumps seq once, persists, sends `joined { seq, view }` (no `token`) to the returning socket and broadcasts `state []` to others. If a live socket holds the seat, it gets `closed { reason: 'replaced' }` + close 4001 before rebinding; the replaced socket's later `webSocketClose` must be ignored (`attachment.connId !== seat.activeConnId`).
- Eviction/hibernation: handlers must keep working after `evictDurableObject(roomStub(code))` (storage reload each event; sockets hibernate and remain usable).
- [ ] **Step 1: Write the failing tests**
  - `test/midgame.test.ts`:
    - non-current leave 3P: A host, B, C on `ABCDEF`; A `startGame`; snapshot actor = `engine.currentPlayerId`; choose a leaver client whose id !== actor (e.g. pick first non-actor) and remaining map; leaver sends `leaveRoom` → leaver `closed { reason: 'left' }` + close 1000; remaining two receive `state` phase `'playing'`, `players` = the two remaining, `engine.players` ids match seats and exclude leaver; parsed state events for the broadcast include `playerRemoved`; the game continues: drive to non-playing completes (`driveToNonPlaying` returns `matchOver`).
    - host leaves mid-game: A host, B, C on `GHJKMN` playing; A sends `leaveRoom` → B & C receive `state` with `hostId` in `[B,C]` (the next online after A), players `[B,C]`, A closed left; snapshot hostId matches.
    - 2P leave aborts to lobby: A host + B on `PQRSTU` playing; B `leaveRoom` → A receives `state` phase `'lobby'`, `game null`, `players [A]`, `hostId A`; snapshot `engine null`, `phase 'lobby'`; B closed left. A `startGame` → `not_enough_players`.
    - remove offline mid-game: A host, B, C on `WXYZ23` playing; B closes socket → A receives `state` with B offline; A `removePlayer B` → remaining A & C receive `state` players `[A,C]`, `seq` +1, events include `playerRemoved`; snapshot `engine.players` excludes B; if B was current actor, snapshot `engine.currentPlayerId` is a remaining seat. B token join → `bad_token`. (If removal leaves 2 seats including host only, phase remains `playing`.)
    - remove online mid-game → error `player_online`, snapshot unchanged.
    - host removing the last other player in 2P: A host + B playing on `345678`; B closes socket (offline); A `removePlayer B` → A receives `state` phase `'lobby'`, `game null`, players `[A]`; snapshot `engine null`.
    - remove in roundOver: A host + B on `9ABCDE` with `matchMode:'to500'`; start; drive to `roundOver`; B closes socket; A `removePlayer B` → A state `phase 'roundOver'`, players `[A]`, `view.game.roundResult.scores`/`hands` have no B key; snapshot engine.roundResult keys exclude B; `startNextRound` by A → ok (state playing, round+1) — exercises engine's dealer removal handling if B was dealer.
  - `test/reconnect.test.ts`:
    - reconnect mid-game: A host + B on `234567`; start; B closes socket → A state B offline; B reconnects with token → `joined` has no `token` key, `view.you.hand` card ids equal snapshot `engine.players` hand for B, `view.game.you.id === B.playerId`; A receives state B online; snapshot B online true. If current actor is B, B sends `autoPlayActions(snapshot.engine)[0]` as action → succeeds (state advances).
    - replace socket mid-game: B opens second socket with token while first open → first gets `closed { reason: 'replaced' }` close 4001; second's `joined` view hand equals B's snapshot hand; after first socket closed promise resolves, snapshot B online true with `activeConnId` = second attachment's conn (compare snapshot B online/offlineSince null and A's messages contain no state with B offline); B acts via second socket when it's B's turn (or simply sends `sync` → receives state).
    - eviction survives: A host + B on `89ABCD`; start; snapshot engine seq; `await evictDurableObject(roomStub(code))`; current actor's client sends `autoPlayActions(engine)[0]` action; wait snapshot seq+1; `waitForClientSeq` both clients see seq+1; engine advanced (state differs / current changed or phase results); send a second action or `sync` to confirm sockets still alive.
    - removed seat token invalidated: A host, B on `CDEFGH` playing; B closes socket; A `removePlayer B`? (2P → lobby with A); B reconnect token → `bad_token` (or `room_not_found` if room deleted; here room still exists with A → `bad_token`); B tokenless join while A in lobby → allowed as new seat with new token & new id (old B id gone).
- [ ] **Step 2: Run tests to verify they fail** — `pnpm --filter @uno/server exec vitest run test/midgame.test.ts test/reconnect.test.ts` → FAIL.
- [ ] **Step 3: Implement non-lobby `removePlayer`/`leaveRoom`, presence/seq bookkeeping for reconnects, and verify hibernation-safe storage reads.**
- [ ] **Step 4: Run tests to verify they pass** — `pnpm --filter @uno/server test && pnpm --filter @uno/server typecheck` → PASS, tsc 0.
- [ ] **Step 5: Commit** — `git add apps/server && git commit -m "[FEAT] Add mid-game leave, remove, and reconnect"`.

---

### Task 6: Presence deadlines, alarms, offline auto-play, host offline transfer, room expiry

**Files:**
- Modify: `apps/server/src/room-do.ts` (scheduling, `alarm()`, expiry checks on join/messages, auto-play runner), `apps/server/src/views.ts` (`computeAutoPlayInMs` final formula)
- Test: `apps/server/test/presence.test.ts`; add `getAlarm(code)` to `apps/server/test/helpers.ts`

**Interfaces:**
- `views.ts`:
  ```ts
  export function autoPlayAt(room: RoomSnapshot): number | null; // null unless room.phase==='playing' && engine && engine.phase==='playing'; actor = seat of engine.currentPlayerId; return actor.offlineSince + AUTOPLAY_DELAY_MS only when actor exists, actor.online===false, actor.offlineSince!==null, and at least one other seat is online; else null
  export function computeAutoPlayInMs(room: RoomSnapshot, now: number): number | null; // autoPlayAt === null ? null : Math.max(0, autoPlayAt(room) - now)
  ```
- `room-do.ts`:
  - `nextDeadline(room, now)`: minimum of `room.expiresAt`; for each seat `online && activeConnId !== null` → `lastSeenAt + HEARTBEAT_STALE_MS`; host transfer (`host seat offline && offlineSince !== null && some other seat online`) → `host.offlineSince + HOST_TRANSFER_MS`; `autoPlayAt(room)` when non-null. Return the minimum timestamp (always finite because `expiresAt` exists).
  - `persist(room, now)` = `await storage.put(ROOM_KEY, room); await storage.setAlarm(nextDeadline(room, now));` (replaces Task 2's expiry-only alarm scheduling everywhere, including close/hb/sync/join/commands).
  - `alarm()`: load room; if absent return; `now = Date.now()`. If `room.expiresAt <= now` → `expireRoom(room)` (send `closed { reason: 'expired' }` + close 4000 to every bound socket, then `deleteAll()` + `deleteAlarm()`), return. Otherwise:
    1. **Heartbeat staleness:** each seat with `online && activeConnId !== null && lastSeenAt + HEARTBEAT_STALE_MS <= now` → `online = false`, `offlineSince = now` (keep `activeConnId` so a later message from the still-open socket can restore presence), changed.
    2. **Host offline transfer:** host seat offline with `offlineSince !== null && offlineSince + HOST_TRANSFER_MS <= now` and at least one other seat online → `room.hostId = firstOnlineAfter(room, host.id)` (scan seats clockwise after the host index, wrap), changed.
    3. **Auto-play:** `runAutoPlay(room, now)` (below); if it applied any action, append its engine events, changed.
    4. If changed: `room.seq += 1; await if (persist)` then broadcast `state { seq, view, events }` (engine events sanitized per recipient; `[]` if only presence/host changed). If unchanged: `await storage.setAlarm(nextDeadline(room, now))` (reschedules after a manual/early trigger). Always reschedule (`persist` does it when changed).
  - `runAutoPlay(room, now): EngineEvent[] | null`: loop up to 50 iterations: continue only while `room.phase === 'playing' && room.engine?.phase === 'playing'`; let `actorId = room.engine.currentPlayerId`; find actor seat: `offline && offlineSince !== null && offlineSince + AUTOPLAY_DELAY_MS <= now`; require at least one other seat online (if none → break, game pauses); `actions = autoPlayActions(room.engine)`; if `actions.length === 0` break; apply every action with `reduce(room.engine, actorId, action)` (all must be ok; on an unexpected error, stop and log), accumulating `events`, keeping `actorId` fixed for the whole sequence (e.g. `playCard` + trailing `callUno`); update `room.engine`; if `room.engine.phase !== 'playing'` → `room.phase = phaseFromEngine(room.engine.phase)` (if `'aborted'` → `engine = null; phase = 'lobby'`) and break after recording that actions were applied. Return accumulated events when ≥1 action applied, else null. (Multiple consecutive offline actors are handled by the loop in the same alarm; an online actor is never auto-played.)
  - **Expiry before the alarm fires:** in `handleJoin` and `handleBoundMessage`, when a loaded room has `expiresAt <= now`: for `handleJoin` delete storage + alarm and treat the room as nonexistent (so `create: true` succeeds and tokenless/token joins get `room_not_found`/can recreate); for bound messages call `expireRoom(room)` (closes all sockets with `closed { reason: 'expired' }`).
  - Note: closing a socket (`webSocketClose`, set offline at `now`) and reconnecting (join or hb/sync restoring online) already go through `persist`, which now schedules/removes the auto-play deadline automatically. When an offline actor reconnects before the deadline, `offlineSince` becomes null so `autoPlayAt` returns null and the scheduled alarm changes.
- Test helper: `getAlarm(code): Promise<number | null>` via `runInDurableObject(roomStub(code), async (_i, state) => state.storage.getAlarm())`.

- [ ] **Step 1: Write the failing test** — `apps/server/test/presence.test.ts` (fresh valid room codes per test; use `patchRoom`, `triggerAlarm`, `waitForSnapshot`, `getAlarm`):
  - offline on close sets countdown + alarm: room 2P on `ABCDEF`, start; find actor seat from snapshot; close actor's socket (1000); the other client receives `state` with actor `online:false` and `view.autoPlayInMs` a number with `0 < autoPlayInMs <= AUTOPLAY_DELAY_MS`; snapshot actor seat `online false` and `offlineSince` a number near now; `getAlarm(code)` is `<= offlineSince + AUTOPLAY_DELAY_MS + 50` (deadline scheduled). While actor is online (`autoPlayInMs === null`) before closing.
  - auto-play after grace: same 2P start on `GHJKMN`; actor socket closes; `patchRoom` sets actor `offlineSince = Date.now() - (AUTOPLAY_DELAY_MS + 50)`; `triggerAlarm`; `waitForSnapshot` until seq increased; snapshot assertions: either `phase === 'matchOver'` or `engine.currentPlayerId === onlinePlayerId` (auto-play loop finished its turn(s) and stopped at the online player); the online client received a `state` with `seq` matching; events include at least one engine event (e.g. `cardDrawn`/`cardPlayed`/`turnChanged`/`roundEnded`); if still `playing`, `view.autoPlayInMs` on the online client is `null` (current actor is online).
  - pause when all offline & resume: 2P start on `PQRSTU`; both sockets close (wait for both `closed` promises); record `engine` JSON; patch current actor `offlineSince = Date.now() - (AUTOPLAY_DELAY_MS + 50)`; `triggerAlarm`; snapshot `engine` deep-equals recorded JSON and `seq` unchanged (no auto-play without an online watcher). Now the non-actor player reconnects with token (`connect` + `join {token}`) → `joined` view shows `autoPlayInMs !== null` (0 if grace already elapsed); call `triggerAlarm`; `waitForSnapshot` until `phase === 'matchOver'` or `engine.currentPlayerId === reconnectedId`; reconnected client gets the resulting `state` frame; snapshot seq increased.
  - multiple consecutive offline actors: 4P start on `CDEFGH`; read snapshot `engine.currentPlayerId` and the next seat in turn order; via `patchRoom` mark both that current actor and its next seat `online=false` with `offlineSince = Date.now() - (AUTOPLAY_DELAY_MS + 50)` (leave the other two seats online); `triggerAlarm`; after `waitForSnapshot` seq advanced: either `phase === 'matchOver'` or the current player's seat is online (auto-play never leaves a due offline actor as current while someone else is online); the state broadcast received by an online client carries ≥1 engine event (e.g. `cardPlayed`/`cardsDrawn`). Also: while a connected online actor is current, `triggerAlarm` mutates nothing (`engine` deep-equal, `seq` unchanged).
  - auto-play ends the round: 2P start on `JKMN23`; via `patchRoom` replace the current actor's hand with a single Wild card `{ id: 'test:wild', kind: 'wild', color: null, value: null }` and set that seat `online=false`, `offlineSince = Date.now() - (AUTOPLAY_DELAY_MS + 50)` (other seat stays online); `triggerAlarm` → snapshot `phase === 'matchOver'`, `engine.roundResult.matchWinnerId` = the offline actor's seat id; the online client receives `state` with `view.phase 'matchOver'`, `view.game.roundResult` non-null, and `events` containing `roundEnded` (auto-play ran chooseColor if needed, played the Wild, finished the round, and stopped).
  - stale heartbeat: 2P start on `WXYZ23`; actor stays connected; `patchRoom` sets its seat `lastSeenAt = Date.now() - 1000`; `triggerAlarm` → actor still `online true` (not yet stale). `patchRoom` sets `lastSeenAt = Date.now() - (HEARTBEAT_STALE_MS + 50)`; `triggerAlarm` → snapshot actor `online false`, `offlineSince` number; other client receives `state` with actor offline; actor's own socket is still open; actor sends `hb` → `waitForSnapshot` actor `online true` and `offlineSince null`, seq incremented, other client receives `state` with actor online.
  - host offline transfer: lobby on `345678` with A host + B online; A closes socket; patch A seat `offlineSince = Date.now() - (HOST_TRANSFER_MS + 50)`; `triggerAlarm` → snapshot `hostId === B.playerId`; B receives `state` with `you.isHost true`, A `isHost false`, `hostId B`. A reconnects with token → `joined` view `hostId B`, `you.isHost false` (host stays B). Alone case: room `9ABCDE` with A alone; A closes socket; patch `offlineSince` past `HOST_TRANSFER_MS`; `triggerAlarm` → `hostId` still A (no other online). Then B joins tokenless (lobby) → B online; `triggerAlarm` → `hostId === B.playerId` (host was offline & due while another is online); B receives state host B.
  - expiry: lobby on `234567` with A + B; patch room `expiresAt = Date.now() - 1`; `triggerAlarm` → both sockets receive `closed { reason: 'expired' }` and close code 4000; `getRoom` undefined; a fresh client can `create:true` on `234567` (old storage gone). Pre-alarm expiry: room on `89ABCD` with A; patch `expiresAt = Date.now() - 1`; A sends `sync` → A receives `closed { reason: 'expired' }` and closes (code 4000), `getRoom` undefined; fresh `create:true` on `89ABCD` succeeds.
- [ ] **Step 2: Run tests to verify they fail** — `pnpm --filter @uno/server exec vitest run test/presence.test.ts` → FAIL.
- [ ] **Step 3: Implement `autoPlayAt`/`computeAutoPlayInMs`, `nextDeadline`, `alarm()`, `runAutoPlay`, `expireRoom`, and expiry checks.**
- [ ] **Step 4: Run tests to verify they pass** — `pnpm --filter @uno/server test && pnpm --filter @uno/server typecheck` → PASS, tsc 0.
- [ ] **Step 5: Commit** — `git add apps/server && git commit -m "[FEAT] Add alarms, presence deadlines, and offline auto-play"`.

---

### Task 7: Hardening, Worker end-to-end WebSocket test, and deploy dry-run verification

**Files:**
- Modify: `apps/server/src/room-do.ts` / `apps/server/src/index.ts` only for gaps the new tests expose
- Test: `apps/server/test/e2e.test.ts`

- [ ] **Step 1: Write tests** — `apps/server/test/e2e.test.ts`:
  - Worker end-to-end WebSocket flow: `const res = await exports.default.fetch('https://uno.test/api/rooms/ABCDEF/ws', { headers: { Upgrade: 'websocket' } });` expect status 101 and `res.webSocket` present; accept; send `join {create:true, name:'Aya'}` → `joined` with `view.code 'ABCDEF'`, `view.you.name 'Aya'`; second connection through Worker for `'Yacine'`; Aya starts; snapshot phase `'playing'`; Aya/Yacine receive game views; at least one legal action (first of `autoPlayActions(snapshot.engine)` sent by the current actor through the Worker socket) produces a `state` with `seq` incremented. If this runtime/path does not expose `res.webSocket` for `exports.default.fetch`, keep the 101 status assertion, test WS protocol through the DO stub (already covered), and report the deviation in the report.
  - Hardening (fresh valid codes per test): bound socket sending `join` again → `error { code: 'already_joined' }` and state unchanged; bound socket with a valid token but bound seat replaced? covered; current actor sends raw `{"t":"action","action":{"type":"drawCard","extra":1}}` → `bad_message` with engine/seq unchanged; oversized string frame (> `MAX_FRAME_BYTES`, e.g. `'x'.repeat(16_385)`) → `bad_message`; non-host `closeRoom` → `not_host`; `removePlayer` after token removal → `unknown_player` / host self-removal → `illegal_action`; rematch with one seat left at matchOver: 2P single-round match driven to `matchOver`, B's socket closed & removed by host A (allowed offline in matchOver) → seats `[A]`; A sends `rematch` → `error { code: 'not_enough_players' }` (engine not recreated); `sync` during `roundOver` returns `state` with `view.phase 'roundOver'`, `view.game.roundResult` non-null.
- [ ] **Step 2: Run the new test** — `pnpm --filter @uno/server exec vitest run test/e2e.test.ts`; fix any gaps it exposes.
- [ ] **Step 3: Run full verification**
  - `pnpm --filter @uno/server test` → all server test files pass, output pristine.
  - `pnpm --filter @uno/protocol test && pnpm --filter @uno/protocol typecheck` → pass/clean.
  - `pnpm --filter @uno/engine test && pnpm --filter @uno/engine typecheck` → still 17 files / 239 tests (engine untouched unless a `[FIX]` was needed and reported).
  - `pnpm --filter @uno/server typecheck` → clean.
  - `pnpm --filter @uno/server exec wrangler deploy --dry-run --outdir dist` → exits 0 and bundles `@uno/engine` + `@uno/protocol` (dry run, no upload/auth). Note any resolution step needed for workspace TS packages in the report; ensure `dist/` is not committed (root `.gitignore` ignores `dist/`).
  - `git status --short` → clean after commit.
- [ ] **Step 4: Self-review the branch** — confirm: every message type in the Global Constraints list is handled; every `ErrorCode` and `ClosedReason` is reachable in code or tests; all socket sends go through `buildRoomView`/`toPublicEvents`; `RoomSnapshot` persists via storage before broadcast; alarm reschedules on every mutation; no in-memory room cache; no `any`/ts-ignore; no server code mutates engine state directly (all via engine exports).
- [ ] **Step 5: Commit** — `git add apps/server && git commit -m "[FEAT] Add server e2e coverage and hardening"`.

---

## Done criteria for sub-project 2

- `packages/protocol`: `pnpm --filter @uno/protocol test` and `typecheck` pass; exports constants/name utils, `parseClientMessage`, `ClientMessage`/`RulesConfigPatch`, `RoomView` + server message types.
- `apps/server`: `pnpm --filter @uno/server test` passes all 8 test files (`worker`, `join`, `room-lifecycle`, `game-flow`, `midgame`, `reconnect`, `presence`, `e2e`), `pnpm --filter @uno/server typecheck` exits 0, and `pnpm --filter @uno/server exec wrangler deploy --dry-run --outdir dist` exits 0.
- Engine suite still 17 files / 239 tests green (or more with reported `[FIX]` regressions).
- Behavior matches the Global Constraints and design doc §5.2–5.3, §6.8–6.10, §7.3–7.5, §7.7: room codes/names validated, token hashing and privacy, host powers/transfer, settings & match modes, event redaction, presence close/hb/sync/staleness, offline auto-play with pause when all offline, expiry before/at alarm, reconnect/replace/eviction safety.
- Work committed on `feat/server` with semantic prefixes; nothing pushed; design doc §7.5 updated to final protocol in Task 1.
- Next: Sub-project 3 (`apps/mobile` Expo Android app) gets its own plan built on the protocol package and server URL; the app implements the Paper & Ink + Offset Press UI, Home/Lobby/Table/Results, sheets, heartbeat/reconnect client, and EAS APK build.

