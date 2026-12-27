# UNO Mobile — Offline Training Mode (design)

**Date:** 2026-12-27
**Status:** Approved 2026-12-27
**Amends:** `docs/superpowers/specs/2026-12-25-uno-mobile-app-design.md` (adds a solo offline training mode on the mobile app surface). Dark mode (`2026-12-27-uno-dark-mode-design.md`) and shop/points (`2026-12-27-uno-shop-and-polish-design.md`) amendments stay in force.

## 1. Intent

Add a **Training** mode on the Home screen where one player immediately plays a single-round UNO match against one bot entirely on the phone. Training works with no network/server, and never changes the local wallet: no points earned, no points lost, no shop/items.

## 2. Goals, non-goals, anti-goals

**Goals**
- One-tap entry from Home using the existing name field; the match starts immediately on-device.
- Full official UNO rules via the existing `@uno/engine` reducer; one bot opponent driven by the engine's existing `autoPlayActions` policy with a short visible thinking pause (~800 ms).
- Reuse the existing `GameScreen` (table, hand, sheets, animations, haptics, dark mode, result sheet); hide online-only controls in training.
- Rematch restarts a fresh single-round match; Leave returns Home.
- Works with airplane mode / Worker unavailable: no WebSocket, no fetch, no server call.
- Wallet and saved-room state are untouched: `points`, `inventory`, `creditedRounds`, `appliedPenaltyIds`, and recent room never change; no wallet toasts.

**Non-goals**
- Online bots, multiple bots, bot difficulty/strategy tuning, bot chat/names.
- Rules editor/toggles in training (always official rules), multi-round / First-to-500, match history/stats.
- Shop, Truth/Dare items, or party prompts in training.
- Pass-and-play or offline play of online rooms.
- Any protocol, server, or engine changes.

**Anti-goals**
- Do not mutate wallet state, wallet storage, or saved recent room from training.
- Do not require the server or network for training.
- Do not alter online room/session behavior (`training` defaults off everywhere).
- Do not fork or re-implement game rules; the engine stays the single source of truth.

## 3. Approaches

**Chosen — Local in-memory room behind the existing GameScreen (user picked approach 1, 2026-12-27).**
Run `@uno/engine` directly on the phone behind a local `RoomSocketLike` that emits the same `RoomView` / `state` messages the WebSocket server emits today. A fresh `createSessionStore` instance (with wallet sync disabled) feeds the existing `GameScreen`; a small `training` flag hides online-only UI. Reuses every table interaction, animation, sheet, UNO flow, and dark-mode style with no protocol/server changes. Cost: a local adapter owns match start, bot timing, rematch, and leave.

**Rejected — Dedicated TrainingScreen + separate local controller.**
Cleaner training-only UI without room-shaped messages, but it duplicates `GameScreen`'s hand/event/animation orchestration or requires extracting a shared table component first. Larger change and more regression risk for online play.

**Rejected — Server-hosted training room with a bot seat.**
Reuses server room logic, but violates the offline requirement (needs Worker + network) and requires protocol/server changes and redeploy.

## 4. Design

### 4.1 Training session adapter (`apps/mobile/src/training/`)

Pin constants in `trainingSocket.ts`:
- `TRAINING_PLAYER_ID = 'you'`, `TRAINING_BOT_ID = 'bot'`, `TRAINING_BOT_NAME = 'Bot'`
- `TRAINING_CODE = 'TR4NNG'` (synthetic room code; never shown)
- `TRAINING_BOT_DELAY_MS = 800`

**`TrainingSocket implements RoomSocketLike`** (injected into `createSessionStore`; never imports or creates a WebSocket):
- `connect()`: emits `onStatus('open')`, reads the player name from `options.getJoinMessage()` (join/create `name`, fallback `'Player'`), creates the match, and emits `joined` with `view` (seq 1). No token is sent.
- Match setup: `createMatch({ players: [{ id: TRAINING_PLAYER_ID, name }, { id: TRAINING_BOT_ID, name: TRAINING_BOT_NAME }], config: OFFICIAL_RULES, seed })` using engine `OFFICIAL_RULES` (identical to the app's official rules: all toggles off except challengeWild4 + callUno, `matchMode: 'single'`, `sevenZero: false`). Default `seed()` returns a random uint32; tests inject a deterministic seed.
- `view` (`RoomView`): `code: TRAINING_CODE`, `phase` mapped from engine phase (`playing` → `playing`, `matchOver` → `matchOver`, `roundOver` → `roundOver`, `aborted` → `lobby`), `hostId: TRAINING_PLAYER_ID`, `settings: OFFICIAL_RULES`, `players`: human (`isHost: true`, `online: true`, live `cardCount` from engine hand, `score` from engine score, `nextRoundExtraCards: 0`) then bot (`isHost: false`, `online: true`, `nextRoundExtraCards: 0`), `you: { id, name, isHost: true }`, `game: toPlayerView(engine, TRAINING_PLAYER_ID)`, `autoPlayInMs: null`, `pendingItems: []`, `walletPenalties: []`. No `matchId`.
- Client `action`: `reduce(engine, TRAINING_PLAYER_ID, action)`; on `!result.ok` send an `error` message (`code: 'illegal_action'`, engine message) and keep state; on success replace engine, increment `seq`, emit `state` with `events: toPublicEvents(TRAINING_PLAYER_ID, result.events)`, then schedule the bot turn if the bot is now current.
- Bot turn: single timer (`TRAINING_BOT_DELAY_MS`). When it fires and engine is `playing` with `currentPlayerId === TRAINING_BOT_ID`, call `autoPlayActions(engine)` and apply its actions sequentially (same batching as server `runAutoPlay`: e.g. `playCard` + `callUno`), collecting events; stop on a failed action. Increment `seq`, emit `state` with `toPublicEvents(TRAINING_PLAYER_ID, events)`, then reschedule if the bot is still current (e.g. after `drawCard` the next tick plays or passes). No timer when `matchOver`/closed.
  - Bot policy is unchanged existing `autoPlayActions`: lowest-ranked legal card, most common color for wilds, calls UNO when playing to one card, draws then plays/passes, accepts penalties/chooses colors. It does not catch UNO, challenge +4, or stack penalties (same as offline auto-play today); no bot AI additions.
- `rematch`: when engine is `matchOver`, start a fresh `createMatch` with a new seed and same players/config; increment `seq`; emit `state` with `events: []`; schedule bot if it is current. Otherwise send `error` (`wrong_phase`).
- `leaveRoom`: nothing to emit (session store tears down and disposes the socket); `hb`, `sync`, `setForeground` are no-ops; online-only commands (`updateSettings`, `startGame`, `backToLobby`, `removePlayer`, `useItem`, `respondItem`, `closeRoom`) are ignored.
- `close()`/`dispose()`: clear the bot timer, mark closed, ignore late sends/callbacks. `send()` returns false unless connected. Guard against double-scheduling and stale timers.

**Session store dependency (`apps/mobile/src/store/session.ts`)**:
- Add optional `walletSync?: (view: RoomView) => number` to `SessionDeps`, defaulting to `syncWalletFromView`. Replace the two direct calls in `handleServerMessage` (`joined` and `state`) with `deps.walletSync`. Normal sessions behave identically; existing session tests unchanged.
- Training store injects `walletSync: () => 0`.

**`createTrainingStore(name, options?)`** (in `apps/mobile/src/training/trainingStore.ts`):
- Options: `{ botDelayMs?: number; seed?: () => number }` (defaults `TRAINING_BOT_DELAY_MS`, random uint32).
- Builds `createSessionStore({ createSocket: (socketOptions) => new TrainingSocket(socketOptions, options), generateCode: () => TRAINING_CODE, saveRecentRoom: () => undefined, clearRecentRoom: () => undefined, walletSync: () => 0 })` and starts it with `store.getState().createRoom(name)` before returning. A fresh store instance is created per training visit (never the global `useSession`).

### 4.2 Route and screen

- `apps/mobile/app/training.tsx`: route rendering `TrainingScreen`.
- `apps/mobile/src/screens/TrainingScreen.tsx`:
  - Reads player name from the profile (`useProfile((s) => s.name)` fallback `'Player'`).
  - Creates one store per mount (`useState(() => createTrainingStore(name))`); on unmount calls `store.getState().reset()` to dispose socket/timers.
  - Subscribes to `terminal`; when `terminal !== null` (after Leave), navigates back to Home (`router.canGoBack() ? router.back() : router.replace('/')`).
  - Renders `<View style={{ flex: 1 }}><GameScreen store={store} training /><ToastHost store={store} /></View>` (local ToastHost for training toasts; global ToastHost stays unaffected). While the view is null it renders nothing (the local `joined` view is delivered immediately).

### 4.3 Home entry

- `HomeViewProps` gains required `onStartTraining(name: string): void`.
- New `PaperPanel` between the Join-room panel and the Wallet panel:
  - Field/heading text: `Training`
  - Helper copy: `Play offline against a bot. No points are earned or lost.`
  - `InkButton` label `Training`, `accessibilityLabel="Training"`, `testID="training-button"`, `variant="secondary"`, disabled while `joining`.
  - Press validates the name field exactly like Create/Join (`normalizeDisplayName`; same `NAME_ERROR` `Enter a name (1–16 characters)` shown inline); on valid name calls `onStartTraining(normalized)` without touching online session state.
- `HomeScreen`: `handleStartTraining(name)` saves the profile name (`void useProfile.getState().setName(name)`) and pushes `/training` via `router.push('/training')`. It never calls `useSession.createRoom` or touches the online session store.
- Update Home/Lobby fixtures and dark-mode HomeView tests for the new required prop.

### 4.4 Training UI adjustments

- `GameScreen` gains optional `training?: boolean` (default `false`) and passes it through:
  - `MenuSheet` new optional `training?: boolean` (default `false`). When true: hide the room-code/copy section, hide offline/remove-player rows, hide `Back to lobby`, hide `Close room`; keep `Rules in play` and `Appearance`; leave button label becomes `Leave training`.
  - `MatchResultSheet` new optional `training?: boolean` (default `false`). When true: hide `Back to lobby`; show muted note `Training match — no points are earned.` below the score table; keep `Rematch` and `Menu`.
  - GameScreen leave-confirm copy when `training`: title `Leave training?`, message `Return to Home? Training progress is not saved.`, confirm label `Leave`.
- Online behavior and copy stay byte-identical when `training` is false/omitted.
- Bot seat renders as a normal online opponent named `Bot` (avatar initial `B`); prompt shows `Bot's turn` via existing `derivePrompt` (`autoPlayInMs: null`, `online: true` means no offline countdown). No shop/items/pending items/lobby UI is reachable in training.

### 4.5 Wallet, storage, and offline isolation

- Training store injects `walletSync: () => 0`: even when the human wins and `roundResult` names them winner, `syncWalletFromView` is never called. No `creditRound`, `applyPenalty`, `consumeItem`, or `buyItem`; wallet points/inventory/arrays and AsyncStorage `uno.wallet` are untouched. Result sheet note makes the no-points rule visible.
- `saveRecentRoom`/`clearRecentRoom` are no-ops in the training store, and `joined` has no token, so no recent-room entry is written/cleared.
- Training route has no WebSocket/fetch calls; `TrainingSocket` is the only socket. `@uno/engine` (`createMatch`, `reduce`, `toPlayerView`, `toPublicEvents`, `autoPlayActions`, `OFFICIAL_RULES`) is already a mobile dependency and Expo provides `structuredClone`. Works offline and with the Worker down.

## 5. Testing and verification

- **TrainingSocket unit tests (fake timers, deterministic seed):** joined playing view (2 players, 7 cards each, human host, Bot online, official rules, no pending/wallet fields); human action updates engine/seq and emits public events; illegal human action → error frame, state unchanged; bot plays after ~800 ms delay (one bot tick applies batched actions), bot draw then next tick play/pass, bot chooses color/accepts penalty/calls UNO as covered by policy; rematch at matchOver resets cards/round and emits empty events; dispose/close cancels pending bot timer; no action/state after dispose; non-training commands ignored.
- **Training store/session tests:** status open + synced, view playing; winning a training match leaves `useWalletStore` (`points`, `inventory`, `creditedRounds`, `appliedPenaltyIds`) unchanged; no profile recent saved; session dependency test confirms normal default still syncs wallet and injected `walletSync` overrides it.
- **TrainingScreen tests:** creates store and renders GameScreen (training flag) + local ToastHost; Leave sets terminal and triggers Home navigation; unmount resets store/disposes timers.
- **Home tests:** Training button validates name (same error), calls `onStartTraining`, HomeScreen saves name + pushes `/training` without calling online session `createRoom`; new props added to fixtures/dark-mode tests.
- **GameScreen/MenuSheet/MatchResultSheet tests:** `training` hides online-only menu rows/copy, shows `Leave training` + training confirm copy, hides result `Back to lobby`, shows `Training match — no points are earned.`, Rematch still sends; default `training` false keeps existing tests/copy.
- **Verification:** `pnpm --filter @uno/mobile test`, `pnpm -r test`, `pnpm -r typecheck`, Android `expo export`; README updated with a Training section and manual checklist step (start offline, rematch, leave, wallet unchanged). Device smoke on Pixel when connected.

## 6. Decisions and builder latitude

- **User-approved:** offline only; approach 1 (local room behind GameScreen); defaults: one bot, official rules, single-round with Rematch, no wallet/shop/items, Leave returns Home.
- **Pinned copy:** `Training`; `Play offline against a bot. No points are earned or lost.`; `Leave training`; `Leave training?` / `Return to Home? Training progress is not saved.`; `Training match — no points are earned.`; bot name `Bot`; §4.1 constants.
- **Builder latitude:** file placement within `src/training/`, exact helper names, test helpers/seeds, minor layout styling of the Home Training panel consistent with existing Paper & Ink panels and dark-mode tokens.
