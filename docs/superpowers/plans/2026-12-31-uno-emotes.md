# Quick Emotes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add nine free quick emotes (including middle finger) to online rooms with ephemeral seat/name bubbles, 2s send cooldown, and 2.5s visibility.

**Architecture:** Protocol adds strict emote messages; server broadcasts ephemeral `{t:'emote', playerId, emoteId}` to active bound sockets with per-seat cooldown without mutating persisted room state; mobile transport whitelists `emote`, session stores active emotes with expiry timers and local cooldown, and GameScreen/LobbyScreen render EmoteSheet + EmoteBubble near seats/names.

**Tech Stack:** TypeScript monorepo, zod, Vitest, Jest + React Native Testing Library, Zustand, Reanimated, Cloudflare Workers/Durable Objects, Expo/React Native 0.88.

**Spec:** `docs/superpowers/specs/2026-12-31-uno-emotes-design.md`

## Global Constraints

- Fixed nine emotes in order: `laugh` 😂, `cry` 😭, `angry` 😡, `cool` 😎, `clap` 👏, `handshake` 🤝, `gg` GG, `oops` Oops, `middle_finger` 🖕 (accessibility label "Middle finger").
- Free: no points/inventory; online rooms only; hidden in Training.
- Allowed in online lobby and match phases `playing`, `roundOver`, `matchOver` for bound connected seats.
- `EMOTE_VISIBLE_MS = 2_500`; `EMOTE_COOLDOWN_MS = 2_000` enforced both server-side and locally in session; one active bubble per player (newer replaces older/restarts timer).
- Emotes are ephemeral: never stored in `RoomSnapshot`/`RoomView`, never bump `seq`/broadcast state, never replayed on reconnect.
- No new sound/haptic cues; preserve existing Paper & Ink/dark-mode/reduced-motion/accessibility patterns.
- `RoomSocket.isServerMessage` must accept `'emote'` (transport regression test required).
- Existing protocols/behavior/backward-compatible fixtures preserved.
- Semantic commits under 60 chars; feature branch only; no push/merge/deploy until rollout step.

## Review Focus

- Transport whitelist: real `RoomSocket` must deliver `emote` frames, not just FakeSocket/session tests.
- Timer lifecycle: emote expiry/replace/leave/reset must not leak timers or leave stale bubbles.
- Cooldown: immediate repeat rejected server-side with no broadcast/seq change; local send guard returns false; allowed again after 2,000 ms.
- Broadcast targeting: reaches all active bound sockets including sender, excludes stale/unbound connections, mutates no persisted room state.
- UI mapping: bubbles appear at correct seat/player row for self and opponents; middle finger accessible label; hidden in Training/disconnected.

---

### Task 1: Protocol emote constants and messages

**Files:**
- Modify: `packages/protocol/src/constants.ts`, `packages/protocol/src/client.ts`, `packages/protocol/src/views.ts`
- Test: `packages/protocol/test/client.test.ts`, `packages/protocol/test/constants.test.ts`

**Interfaces:**
- Produces `EMOTE_IDS` ordered tuple + `EmoteId` type; `EMOTE_COOLDOWN_MS = 2000`.
- Produces client message `{ t:'emote', emoteId: z.enum(EMOTE_IDS) }` strict.
- Produces `EmoteMessage { t:'emote'; playerId: string; emoteId: EmoteId }` in `ServerMessage`.

- [ ] **Step 1: Write failing protocol tests** — exact `EMOTE_IDS` order/values and cooldown; parse valid emote message for all 9 ids; reject unknown/missing/extra fields; type compatibility for `EmoteId`/`EmoteMessage`.
- [ ] **Step 2: Run tests to verify RED** (`pnpm --filter @uno/protocol test`).
- [ ] **Step 3: Implement constants/schema/types** in constants/client/views.
- [ ] **Step 4: Run protocol tests + typecheck**.
- [ ] **Step 5: Commit** `[FEAT] Add emote protocol messages`.

### Task 2: Server emote broadcast and cooldown

**Files:**
- Modify: `apps/server/src/room-do.ts`
- Test: `apps/server/test/emotes.test.ts` (new)

**Interfaces:**
- Consumes `emote` client message and server message from Task 1.
- Produces bound emote handler with in-memory cooldown map and active-socket broadcast.

- [ ] **Step 1: Write failing server tests**
  - Lobby emote from a bound seat broadcasts `{t:'emote', playerId, emoteId}` to all active bound sockets including sender; works during playing, roundOver, and matchOver; stale/unbound sockets excluded.
  - Immediate second emote from same seat within 2,000 ms is rejected with `illegal_action` (error message `Wait a moment before sending another emote`), no broadcast, no seq/view/snapshot change; after 2,000 ms allowed again.
  - Emote does not change seq, RoomView, persisted room snapshot, or add room fields; unknown emote id rejected at protocol parse before handler.
- [ ] **Step 2: Run tests to verify RED** (`pnpm --filter @uno/server exec vitest run test/emotes.test.ts`).
- [ ] **Step 3: Implement**
  - Add `private emoteReadyAt = new Map<string, number>()` to `RoomDO`.
  - In `handleBoundMessage` switch add `case 'emote'`: check cooldown using `Date.now()` (injectable/fake-timer friendly), reject via `rejectBoundCommand` or `sendError` with `illegal_action` and exact message; on success set readyAt, `touchRoom`, persist touch (no seq bump), broadcast to active bound sockets (same attachment/activeConnId filtering as `broadcastState`, including sender) with `{ t:'emote', playerId: seat.id, emoteId: msg.emoteId }`; delete cooldown entry when seat leaves/removed.
- [ ] **Step 4: Run focused + full server suite + server typecheck**.
- [ ] **Step 5: Commit** `[FEAT] Broadcast ephemeral room emotes`.

### Task 3: Mobile transport, emote catalog, and session state

**Files:**
- Modify: `apps/mobile/src/net/RoomSocket.ts`, `apps/mobile/src/store/session.ts`
- Create: `apps/mobile/src/game/emotes.ts`
- Test: `apps/mobile/src/net/RoomSocket.test.ts`, `apps/mobile/src/game/emotes.test.ts` (new), `apps/mobile/src/store/session.test.ts`

**Interfaces:**
- Produces `EMOTE_CATALOG: readonly { id: EmoteId; glyph: string; label: string }[]`, `emoteById(id): EmoteCatalogEntry`, `EMOTE_VISIBLE_MS = 2500`.
- Produces `ActiveEmote { id: number; playerId: string; emoteId: EmoteId }`; session state `emotes: ActiveEmote[]`, action `sendEmote(emoteId: EmoteId): boolean`.
- Transport `isServerMessage` accepts `'emote'`.

- [ ] **Step 1: Write failing tests**
  - `emotes.test.ts`: catalog exact nine ids/glyphs/labels/order; middle finger glyph/label; `emoteById` known + unknown fallback/throw as designed.
  - `RoomSocket.test.ts`: receives `{t:'emote',playerId,emoteId}` frame and delivers it; malformed/unknown emote shapes still ignored (`{"t":"emote"}`, unknown emote id not transport-validated beyond tag? at least tag delivery + unknown tags rejected).
  - `session.test.ts`: incoming emote adds active emote, auto-removes after 2,500ms; newer emote from same player replaces previous/reset timer; emotes from different players coexist; `sendEmote` sends `{t:'emote', emoteId}` when open+synced, false when closed/not synced/cooldown; local 2,000ms cooldown; join/leave/closed/error/reset clear emotes/timers/cooldown; existing state fixtures updated with `emotes: []`.
- [ ] **Step 2: Run focused tests to verify RED**.
- [ ] **Step 3: Implement catalog, transport whitelist, session timer/state/action** (closure timer map keyed by local emote id; replace same-player active emote clearing its timer; schedule expiry with `setTimeout`; clear all timers/emotes in every teardown; local cooldown `emoteReadyAt` checked with `deps.now()`).
- [ ] **Step 4: Run focused + full mobile suite + mobile typecheck**.
- [ ] **Step 5: Commit** `[FEAT] Add emote session and transport support`.

### Task 4: Mobile emote sheet, bubbles, and screen wiring

**Files:**
- Create: `apps/mobile/src/components/EmoteBubble.tsx`, `apps/mobile/src/components/sheets/EmoteSheet.tsx`, tests `EmoteBubble.test.tsx`, `EmoteSheet.test.tsx`
- Modify: `apps/mobile/src/components/Seat.tsx`, `apps/mobile/src/screens/GameScreen.tsx`, `apps/mobile/src/screens/LobbyScreen.tsx`
- Test: `apps/mobile/src/components/Seat.test.tsx`, `apps/mobile/src/screens/GameScreen.test.tsx`, `apps/mobile/src/screens/LobbyScreen.test.tsx`, `apps/mobile/src/theme/dark-mode-game.test.tsx`, `apps/mobile/src/theme/dark-mode.test.tsx`

**Interfaces:**
- `EmoteSheet({ visible, onPick, onClose, disabled? })` renders all nine catalog buttons in 3×3 grid; `testID=emote-${id}`, accessibilityLabel catalog label, middle finger label `Middle finger`.
- `EmoteBubble({ playerId, playerName, emoteId })` renders glyph/text pill with `testID=emote-bubble-${playerId}`, accessible label `${playerName}: ${label}` (or equivalent), reduced-motion safe animation.
- `Seat` prop `activeEmote?: ActiveEmote | null` renders EmoteBubble near info/avatar avoiding sticker/catch.
- GameScreen: top-bar emote button (`accessibilityLabel="Emotes"`, `testID="emote-button"`) hidden/disabled in training/disconnected; opens EmoteSheet; onPick calls `store.getState().sendEmote(id)` and closes on true; passes active emote per opponent seat + renders self bubble near self status; training hides button/sheet/bubbles.
- LobbyScreen/LobbyView: props `emotes?: ActiveEmote[]` default `[]`, `onSendEmote?: (emoteId: EmoteId) => boolean` default falsey; compact Emote button near Shop (`accessibilityLabel="Emotes"`, `testID="lobby-emote-button"`), EmoteSheet, bubbles in each player row; connected LobbyScreen passes session emotes + `sendEmote`; disconnected disables.

- [ ] **Step 1: Write failing UI tests**
  - EmoteSheet grid nine buttons, labels incl Middle finger, onPick ids, close backdrop/requestClose/close button/disabled, dark theme tokens.
  - EmoteBubble glyph/label/testID/reduced motion/dark theme.
  - Seat renders bubble with `activeEmote` and not without.
  - GameScreen: button visible online/disabled offline/hidden training; opening sheet, selecting sends `{t:'emote',...}` and closes; bubbles render on opponent seat and self after incoming emote; session cooldown prevents second send; training no emote UI.
  - LobbyScreen: button/sheet sends emote and bubbles appear on player rows; disconnected disabled; existing fixture defaults keep old tests passing with minimal updates.
- [ ] **Step 2: Run focused tests to verify RED**.
- [ ] **Step 3: Implement components and wiring** using existing PaperPanel/modal/theme/reduced-motion patterns; keep layout no-shift bubbles.
- [ ] **Step 4: Run full mobile suite + typecheck**.
- [ ] **Step 5: Commit** `[FEAT] Add emote tray and player bubbles`.

### Task 5: Docs, verification, and rollout

**Files:**
- Modify: `apps/mobile/README.md` (features/emotes section), spec/plan cross-reference only if implementation clarifies; no historical doc rewrite needed.
- Assistant rollout: full verification (`engine`, `protocol`, `server`, `mobile` tests + `pnpm -r typecheck`), Android release bundle/build with Worker URL, commit docs, merge local `main`, deploy Worker first, build/publish `v1.0.9` APK, install on Pixel if connected.

- [ ] **Step 1: Update README** with emote set, timing/cooldown, lobby/match placement, Training exclusion.
- [ ] **Step 2: Run fresh full tests and typecheck**, report counts/results.
- [ ] **Step 3: Commit docs** `[DOCS] Document quick emotes`.
- [ ] **Step 4: Rollout** (controller/assistant): merge `main`, deploy Worker, build `uno-v1.0.9-arm64-v8a.apk`, install if connected, push `main`, publish GitHub release.
