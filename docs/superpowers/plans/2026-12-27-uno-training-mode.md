# Offline Training Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an offline solo Training mode where the player plays a single-round UNO match against a local bot, with no wallet points earned or lost and no network/server involvement.

**Architecture:** A local in-memory training room (`TrainingSocket implements RoomSocketLike`) runs `@uno/engine` on the phone and emits the same `RoomView`/`state` messages the server emits, plugging into a fresh `createSessionStore` whose wallet sync dependency is disabled. A `/training` route hosts the existing `GameScreen` with a `training` flag that hides online-only controls; Home gets a `Training` button.

**Tech Stack:** React Native/Expo (Expo Router), TypeScript strict, zustand, `@uno/engine`, `@uno/protocol`, Jest + React Native Testing Library, Reanimated (unchanged).

**Spec:** `docs/superpowers/specs/2026-12-27-uno-training-mode-design.md`

## Global Constraints

- Offline only: training never creates a WebSocket, fetch, or server connection; no protocol/server/engine changes.
- Wallet and recent room untouched: no `creditRound`, `applyPenalty`, `buyItem`, `consumeItem`, wallet storage write, or profile recent-room save in training; result sheet shows `Training match — no points are earned.`.
- Reuse engine rules/policy unchanged: `createMatch`, `reduce`, `toPlayerView`, `toPublicEvents`, `autoPlayActions`, engine `OFFICIAL_RULES`; one bot named `Bot`; human id `you`, bot id `bot`; synthetic code `TR4NNG`; bot thinking delay `800 ms`.
- Reuse existing `GameScreen` and sheets; online behavior/copy byte-identical when `training` is false/omitted.
- Pinned copy: `Training`; `Play offline against a bot. No points are earned or lost.`; `Leave training`; `Leave training?`; `Return to Home? Training progress is not saved.`; `Training match — no points are earned.`.
- TypeScript strict; no `any`/`@ts-ignore`/`@ts-expect-error`; no new dependencies; theme tokens only in new/changed UI; existing tests stay green (update fixtures only for new required `HomeView` prop); commits `[ACTION] short message` under 60 chars; never push; no destructive commands; run `pnpm -r test`, `pnpm -r typecheck`, and Android `expo export` before the final task commit.

## Review Focus

- **Offline with no network:** training starts, plays, rematches, and leaves with no fetch/WebSocket call even when no server exists; local `TrainingSocket` is the only transport. Tested in `trainingSocket.test.ts` / `trainingStore.test.ts` (no network mocks) and `TrainingScreen.test.tsx`.
- **Wallet & recent-room isolation:** winning/losing training, including a `matchOver` round result naming the human winner, leaves wallet points/inventory/`creditedRounds`/`appliedPenaltyIds` and recent room untouched with no wallet toast. Tested in `trainingStore.test.ts` via direct `handleServerMessage` matchOver frame.
- **Leaving/unmounting mid-bot-turn:** pending bot timer is cleared and no stale state/error message is emitted after dispose/leave; Leave navigates Home. Tested in `trainingSocket.test.ts` (dispose cancels timer) and `TrainingScreen.test.tsx` (Leave navigation, unmount cleanup).
- **Bot turn edges & timer discipline:** bot wild color/penalty/UNO/draw-then-play-or-pass, single timer, stop at `matchOver`, rematch resets to fresh match with empty events. Tested in `trainingSocket.test.ts` including a view-driven full-game helper to `matchOver` + rematch.
- **Online regression:** with `training` false/omitted, default session wallet sync, `MenuSheet`, `MatchResultSheet`, `GameScreen` leave copy, and Home actions behave exactly as before. Tested by existing suites plus new training-specific tests in `Results.test.tsx`/`GameScreen.test.tsx`/`session.test.ts`.

---

### Task 1: Injectable wallet sync in session store

**Files:**
- Modify: `apps/mobile/src/store/session.ts` (`SessionDeps`, `createSessionStore`, `handleServerMessage` joined/state paths)
- Test: `apps/mobile/src/store/session.test.ts`

**Interfaces:**
- Consumes: existing `syncWalletFromView(view: RoomView): number` from `@/store/wallet`.
- Produces: `SessionDeps` gains required `walletSync: (view: RoomView) => number`; `createSessionStore(overrides)` defaults it to `syncWalletFromView`; each `joined` and `state` message calls `deps.walletSync(message.view)` instead of the hardcoded import. Training store later passes an always-zero function.

- [ ] **Step 1: Write the failing test**

In `session.test.ts`, extend `HarnessOptions`/`createHarness` to accept optional `walletSync?: (view: RoomView) => number` and pass it to `createSessionStore`. In the `wallet sync` describe, add:

```ts
it('uses the injected wallet sync instead of crediting or penalizing the local wallet', () => {
  const h = createHarness({ walletSync: () => 0 });
  const socket = openRoom(h);
  socket.emitMessage({ t: 'state', seq: 2, view: roundOverView(40), events: [] });
  socket.emitMessage({
    t: 'state',
    seq: 3,
    view: basicPlayingView({
      walletPenalties: [{ id: 'pen-1', playerId: 'p1', points: -100 }],
    }),
    events: [],
  });
  expect(useWalletStore.getState()).toMatchObject({
    points: 0,
    inventory: { truth: 0, dare: 0 },
    creditedRounds: [],
    appliedPenaltyIds: [],
  });
  expect(h.store.getState().toasts).toHaveLength(0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @uno/mobile exec jest src/store/session.test.ts --runInBand`
Expected: FAIL because `walletSync` is not in `HarnessOptions`/`SessionDeps` (or wallet credits/penalty still apply). Existing tests still pass up to this new test.

- [ ] **Step 3: Implement `walletSync` dependency**

In `session.ts`:
- Add `walletSync: (view: RoomView) => number;` to `SessionDeps`.
- In `createSessionStore`, set `walletSync: overrides.walletSync ?? syncWalletFromView` in `deps`.
- Replace both `syncWalletFromView(message.view)` calls (joined and state branches) with `deps.walletSync(message.view)`. Keep the penalty toast logic unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile exec jest src/store/session.test.ts --runInBand`
Expected: PASS (all suite tests, existing default credit/penalty tests still pass).

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/store/session.ts apps/mobile/src/store/session.test.ts
git commit -m "[FEAT] Inject wallet sync dependency into session store"
```

---

### Task 2: Local training socket (engine + bot loop)

**Files:**
- Create: `apps/mobile/src/training/trainingSocket.ts`
- Test: `apps/mobile/src/training/trainingSocket.test.ts`

**Interfaces:**
- Consumes: `RoomSocketLike`, `RoomSocketOptions` from `@/net/RoomSocket`; `ClientMessage`, `RoomView`, `ServerMessage`, `normalizeDisplayName` from `@uno/protocol`; engine `autoPlayActions`, `createMatch`, `OFFICIAL_RULES`, `reduce`, `toPlayerView`, `toPublicEvents`, `type GameState`.
- Produces: constants `TRAINING_PLAYER_ID = 'you'`, `TRAINING_BOT_ID = 'bot'`, `TRAINING_BOT_NAME = 'Bot'`, `TRAINING_CODE = 'TR4NNG'`, `TRAINING_BOT_DELAY_MS = 800`; class `TrainingSocket implements RoomSocketLike` with constructor `(options: RoomSocketOptions, training?: { botDelayMs?: number; seed?: () => number })`.

- [ ] **Step 1: Write failing tests**

Create `trainingSocket.test.ts` using an engine oracle (`createMatch`/`reduce`/`autoPlayActions`/`toPlayerView`/`toPublicEvents` with the same deterministic seed) and Jest fake timers. Helper `makeSocket(seed, botDelayMs = TRAINING_BOT_DELAY_MS)` builds `RoomSocketOptions` with `url: 'local://TR4NNG'`, `getJoinMessage: () => ({ t: 'join', create: true, name: 'Aya' })`, `onMessage`, `onStatus` jest fns. Include tests:

```ts
it('connects into an official two-player playing match against Bot', ...)
// expects onStatus('open'), joined message seq 1, view.code 'TR4NNG', phase 'playing',
// hostId 'you', players ['you' Aya host online 7 cards, 'bot' Bot online 7 cards],
// you {id:'you', name:'Aya', isHost:true}, settings equals engine OFFICIAL_RULES,
// game equals toPlayerView(expectedEngine, 'you'), pendingItems [], walletPenalties [], autoPlayInMs null.

it('applies valid human actions and emits public state events', ...)
// choose a seed where expectedEngine.currentPlayerId === 'you' and pending === null;
// send {t:'action', action:{type:'drawCard'}} (or a playCard with chosenColor if wild),
// compute expected via reduce(expectedEngine, 'you', action); assert state seq 2 with
// view.game === toPlayerView(result.state, 'you') and events === toPublicEvents('you', result.events).

it('emits an error and keeps state for an illegal action', ...)
// send {t:'action', action:{type:'passTurn'}} before drawing / while not allowed ->
// error message code 'illegal_action', no new state frame, setState unchanged.

it('lets the bot act after the thinking delay and stops timers at matchOver', ...)
// choose seed where expectedEngine.currentPlayerId === 'bot'; before delay no state;
// jest.advanceTimersByTime(botDelay) emits state matching expected autoPlayActions batch
// (view === toPlayerView(expectedAfter, 'you'), events === toPublicEvents('you', events));
// bot drawCard schedules another tick; matchOver stops scheduling.

it('rematches from matchOver with a fresh match and empty events', ...)
// drive a full game with a view-driven human policy (handle chooseColor/penalty/callUno/
// play lowest playable with chosenColor red for wilds/draw/pass) and fake-timer bot ticks
// until matchOver; send {t:'rematch'}; assert new state frame phase 'playing',
// events [], fresh 7-card hands/round 1, old scores reset, match can be played again.

it('rejects rematch outside matchOver', ...) // error code 'wrong_phase'
it('ignores online-only commands', ...) // updateSettings/startGame/backToLobby/removePlayer/useItem/respondItem/closeRoom produce no frames
it('dispose clears the bot timer and late sends are rejected', ...)
// seed where bot is current; call dispose before delay, advance timers -> no new messages;
// send returns false; subsequent close/dispose idempotent.
```

Use a seed-search helper at test time for deterministic engine conditions rather than hard-coding fragile seeds. The view-driven full-game helper runs to `matchOver` and covers bot wild-color, penalty-acceptance, UNO-call, and draw/pass paths as they occur; assert every received state matches the engine oracle where deterministic, and assert explicit type checks for the initial joined/bot/human/rematch/error/dispose tests above.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @uno/mobile exec jest src/training/trainingSocket.test.ts --runInBand`
Expected: FAIL — module `@/training/trainingSocket` not found.

- [ ] **Step 3: Implement `trainingSocket.ts`**

Implement per design §4.1:
- `connect()`: mark open, emit `onStatus('open')`; read name via `options.getJoinMessage()` if it is a join with string name + `normalizeDisplayName` fallback `'Player'`; create engine `createMatch({ players: [{id:'you', name}, {id:'bot', name:'Bot'}], config: OFFICIAL_RULES, seed: seed() })`; emit `joined` (`{ t:'joined', seq: 1, view }`) with the pinned view shape (no token, no `matchId`); schedule bot if current player is bot.
- `buildView()` maps engine phase (`playing`/`matchOver`/`roundOver`/`aborted`→`lobby`), players/cardCount/score from engine, `nextRoundExtraCards: 0`, `online: true`, human host; `you`; `game: toPlayerView(engine, TRAINING_PLAYER_ID)`; `autoPlayInMs: null`; `pendingItems: []`; `walletPenalties: []`.
- `send(message)`: false when closed/disposed; `action` → `reduce`; error message `{t:'error', code:'illegal_action', message: result.error.message}` on failure; success updates engine, increments `seq`, emits state with `toPublicEvents(TRAINING_PLAYER_ID, result.events)`, schedules bot; `rematch` → only at matchOver, new `createMatch` fresh seed, increment `seq`, emit state with `events: []`, schedule bot; other messages ignored (except rematch wrong phase → `wrong_phase` error); return true.
- Bot timer: single `setTimeout` ref; on fire, if engine playing and current is bot: apply `autoPlayActions(engine)` actions sequentially collecting events (stop on failure); update engine, increment seq, emit state with `toPublicEvents(TRAINING_PLAYER_ID, events)`; reschedule if still bot's turn; clear timer at matchOver/close/dispose. Guard disposed/closed before emitting.
- `close`/`dispose`: clear timer, mark closed, idempotent; `setForeground` no-op.
- Default `seed = () => Math.floor(Math.random() * 0x1_0000_0000) >>> 0`; default `botDelayMs = TRAINING_BOT_DELAY_MS`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile exec jest src/training/trainingSocket.test.ts --runInBand && pnpm --filter @uno/mobile typecheck`
Expected: PASS and clean typecheck.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/training/trainingSocket.ts apps/mobile/src/training/trainingSocket.test.ts
git commit -m "[FEAT] Add offline training match socket with bot turns"
```

---

### Task 3: Training UI mode on GameScreen and sheets

**Files:**
- Modify: `apps/mobile/src/components/sheets/MenuSheet.tsx`, `apps/mobile/src/components/sheets/MatchResultSheet.tsx`, `apps/mobile/src/screens/GameScreen.tsx`
- Test: `apps/mobile/src/components/sheets/Results.test.tsx`, `apps/mobile/src/screens/GameScreen.test.tsx`

**Interfaces:**
- Produces: optional `training?: boolean` (default `false`) on `MenuSheetProps`, `MatchResultSheetProps`, and `GameScreenProps`.
- MenuSheet when training: hide room-code section/copy, offline/remove rows, `Back to lobby`, `Close room`; keep `Rules in play` + `Appearance`; leave button label `Leave training`.
- MatchResultSheet when training: hide `Back to lobby`; render `Training match — no points are earned.` below the score table; keep `Rematch` and `Menu`.
- GameScreen when training: pass `training` to both sheets; leave `ConfirmDialog` uses title `Leave training?` and message `Return to Home? Training progress is not saved.` (confirm label stays `Leave`); all defaults unchanged.

- [ ] **Step 1: Write failing tests**

In `Results.test.tsx`:
```ts
it('hides online-only menu controls and shows Leave training in training mode', async () => {
  // render MenuSheet training view=makeView({ phase:'matchOver', players:[host, offline guest] }) training
  // expect queryByText('K7M2QX') null, no 'Copy room code...', no 'Remove ...', no 'Close room',
  // no 'Back to lobby', no 'Leave room'; getByRole('button',{name:'Leave training'}) visible;
  // 'Rules in play' and 'Appearance' still visible; pressing Leave training calls onLeave.
});
it('shows the training note and hides Back to lobby on the result sheet', async () => {
  // render MatchResultSheet summary makeSummary() isHost training
  // expect getByText('Training match — no points are earned.') on screen;
  // queryByRole('button',{name:'Back to lobby'}) null; 'Rematch' button still present.
});
```
In `GameScreen.test.tsx` extend `renderGame(view, options?: { training?: boolean })` to pass `<GameScreen store={store} training={options?.training} />`; add:
```ts
it('uses training menu, leave-confirm, and result copy without online controls', async () => {
  // renderGame(matchOver view, { training: true }):
  // result sheet shows 'Training match — no points are earned.', no Back to lobby;
  // open result Menu -> 'Leave training' visible, no room code/Close room/Back to lobby;
  // press Leave training -> confirm title 'Leave training?', message 'Return to Home? Training progress is not saved.'.
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @uno/mobile exec jest src/components/sheets/Results.test.tsx src/screens/GameScreen.test.tsx --runInBand`
Expected: FAIL — new expectations (`Leave training`, note, hidden controls) not met; TS may flag unknown `training` prop in typecheck later.

- [ ] **Step 3: Implement training props**

Update `MenuSheet.tsx` (`training = false` destruct, conditional sections/actions, label), `MatchResultSheet.tsx` (`training = false`, hide Back to lobby, add muted note text using theme tokens e.g. `colors.inkMuted`, `fontSizes.body`, `testID="training-note"` optional), `GameScreen.tsx` (`training = false` prop default, pass to sheets, conditional leave confirm title/message). Keep default render exactly unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile exec jest src/components/sheets/Results.test.tsx src/screens/GameScreen.test.tsx --runInBand && pnpm --filter @uno/mobile typecheck`
Expected: PASS, clean typecheck.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/components/sheets/MenuSheet.tsx apps/mobile/src/components/sheets/MatchResultSheet.tsx apps/mobile/src/screens/GameScreen.tsx apps/mobile/src/components/sheets/Results.test.tsx apps/mobile/src/screens/GameScreen.test.tsx
git commit -m "[FEAT] Add training mode UI guards to game and sheets"
```

---

### Task 4: Training store, screen, and `/training` route

**Files:**
- Create: `apps/mobile/src/training/trainingStore.ts`, `apps/mobile/src/screens/TrainingScreen.tsx`, `apps/mobile/app/training.tsx`
- Test: `apps/mobile/src/training/trainingStore.test.ts`, `apps/mobile/src/screens/TrainingScreen.test.tsx`

**Interfaces:**
- Consumes: `createSessionStore`, `SessionStore` from `@/store/session`; `TrainingSocket`, `TRAINING_CODE` from `@/training/trainingSocket`; `GameScreen` with `training`; local `ToastHost` with `store` prop; `useProfile`; `expo-router` `useRouter`; zustand `useStore`.
- Produces: `createTrainingStore(name: string, options?: { botDelayMs?: number; seed?: () => number }): SessionStore` (started store with `createRoom(name)` already called); `TrainingScreen` component; Expo Router `/training` route.

- [ ] **Step 1: Write failing tests**

`trainingStore.test.ts`:
- Reset wallet store + AsyncStorage + profile store in beforeEach/afterEach.
- `starts an offline playing match without touching wallet or recent room`: set wallet points 120/inventory `{truth:1,dare:0}`, profile recent `SAVED_ROOM`; create store (`seed: () => 7`); expect view.phase `playing`, players Aya+Bot, status `open`, synced true, joining false; expect wallet unchanged and profile recent unchanged; `store.getState().reset()`.
- `never credits wallet points or toasts on a training win`: set wallet points 120; create store; call `handleServerMessage` with a synthetic `state` frame whose view has `phase:'matchOver'`, `game` copied with `roundResult: { round:1, winnerId:'you', roundPoints:42, scores:{you:42,bot:0}, hands:{you:[], bot:[red5]}, matchWinnerId:'you' }`; expect wallet points still 120, `creditedRounds` unchanged, toasts empty.
- `does not save or clear a recent room`: set profile recent to `SAVED_ROOM` (and separately null), create store, send the synthetic training-win `matchOver` frame, assert profile recent unchanged (no save/clear).

`TrainingScreen.test.tsx`:
- Mock `expo-router` with `useRouter` returning hoisted mocks (`back`, `replace`, `canGoBack: jest.fn(() => true)`); wrap in `SafeAreaProvider` with initialMetrics like `HomeScreen.test.tsx`; reset profile name `'Aya'`/wallet in beforeEach.
- `renders the offline training game against Bot`: `await render(<TrainingScreen />, { wrapper: SafeAreaWrapper })`; expect `getByTestId('table-center')`, `getByLabelText(/Bot, 7 cards, online/)`, `getByTestId('hand')` (no lobby/shop).
- `leaves training back to Home when navigation history exists`: press `Menu` button, press `Leave training`, press `Leave` confirm; expect `router.back` called once and `replace` not called.
- `replaces with Home when there is no navigation history to go back to`: set `canGoBack` to return false before rendering; perform the same leave sequence; expect `router.replace` called with `'/'` and `back` not called.
- `unmount disposes training timers` (fake timers): render, unmount, `jest.advanceTimersByTime(TRAINING_BOT_DELAY_MS * 3)` inside `act`; expect no errors and no state updates after unmount (spy on console.error not called / render doesn't throw).

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @uno/mobile exec jest src/training/trainingStore.test.ts src/screens/TrainingScreen.test.tsx --runInBand`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement store, screen, route**

`trainingStore.ts`:
```ts
export interface TrainingStoreOptions { botDelayMs?: number; seed?: () => number; }
export function createTrainingStore(name: string, options: TrainingStoreOptions = {}): SessionStore {
  const store = createSessionStore({
    createSocket: (socketOptions) => new TrainingSocket(socketOptions, options),
    generateCode: () => TRAINING_CODE,
    saveRecentRoom: () => {},
    clearRecentRoom: () => {},
    walletSync: () => 0,
  });
  store.getState().createRoom(name);
  return store;
}
```
`TrainingScreen.tsx`: name from `useProfile((s) => s.name) || 'Player'`; `const [store] = useState(() => createTrainingStore(name));`; subscribe `view`/`terminal`; cleanup effect `store.getState().reset()` on unmount; effect on `terminal !== null` → `router.canGoBack() ? router.back() : router.replace('/')`; render `<View style={{flex:1}}><GameScreen store={store} training /><ToastHost store={store} /></View>` when view non-null (return null otherwise). Route `app/training.tsx` exports `TrainingScreen` as default.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile exec jest src/training/trainingStore.test.ts src/screens/TrainingScreen.test.tsx --runInBand && pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`
Expected: PASS, full mobile suite + typecheck clean.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/training/trainingStore.ts apps/mobile/src/training/trainingStore.test.ts apps/mobile/src/screens/TrainingScreen.tsx apps/mobile/src/screens/TrainingScreen.test.tsx apps/mobile/app/training.tsx
git commit -m "[FEAT] Add offline training store, screen, and route"
```

---

### Task 5: Home Training entry

**Files:**
- Modify: `apps/mobile/src/screens/HomeScreen.tsx`
- Test: `apps/mobile/src/screens/HomeScreen.test.tsx`, `apps/mobile/src/theme/dark-mode.test.tsx`

**Interfaces:**
- `HomeViewProps` adds required `onStartTraining(name: string): void`.
- New Training `PaperPanel` after Join-room panel and before Wallet panel: heading `Training`, helper copy `Play offline against a bot. No points are earned or lost.`, `InkButton` `label="Training"`, `accessibilityLabel="Training"`, `testID="training-button"`, `variant="secondary"`, disabled while `joining`; press validates name with existing `normalizeDisplayName`/`NAME_ERROR` and calls `onStartTraining(normalized)` without touching online session.
- `HomeScreen` wiring: saves profile name (`void useProfile.getState().setName(name)`) then `router.push('/training')`.

- [ ] **Step 1: Write failing tests**

In `HomeScreen.test.tsx`, add `onStartTraining: jest.fn()` to `makeProps`, then:
```ts
it('renders the Training panel copy and starts training with the normalized name', async () => {
  const { props } = await renderHome();
  expect(screen.getByText('Play offline against a bot. No points are earned or lost.')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Your name'), '  Aya   Noor  ');
  await fireEvent.press(screen.getByRole('button', { name: 'Training' }));
  expect(props.onStartTraining).toHaveBeenCalledWith('Aya Noor');
});
it('rejects a blank name for Training and disables Training while joining', async () => { ... });
```
Update `dark-mode.test.tsx` `homeProps` with `onStartTraining: jest.fn()` and optionally assert the training panel button renders in the dark Home test.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @uno/mobile exec jest src/screens/HomeScreen.test.tsx src/theme/dark-mode.test.tsx --runInBand`
Expected: FAIL — Training button/copy missing, props type errors.

- [ ] **Step 3: Implement Home entry**

Add prop/panel/validation in `HomeScreen.tsx` (theme tokens for helper style; no raw colors); wire `HomeScreen` `handleStartTraining` to save profile name and `router.push('/training')`; do not call `useSession` actions. Update all `HomeView` fixtures (`HomeScreen.test.tsx`, `dark-mode.test.tsx`) with `onStartTraining`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile exec jest src/screens/HomeScreen.test.tsx src/theme/dark-mode.test.tsx --runInBand && pnpm --filter @uno/mobile typecheck`
Expected: PASS, clean typecheck.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/screens/HomeScreen.tsx apps/mobile/src/screens/HomeScreen.test.tsx apps/mobile/src/theme/dark-mode.test.tsx
git commit -m "[FEAT] Add Training entry on Home screen"
```

---

### Task 6: README docs and full verification

**Files:**
- Modify: `apps/mobile/README.md`

- [ ] **Step 1: Update README**

Add a concise **Training (offline)** section (near Points/shop or Play animations): Home `Training` button, offline vs `Bot`, official rules, single round + `Rematch`, `Leave training` returns Home, no network/server, no wallet points/inventory/penalties or recent-room changes, result note `Training match — no points are earned.`. Add a manual checklist item: enable airplane mode, start Training, play a full match against Bot (including bot wild color/penalty/UNO turns), use `Rematch`, leave via Menu → `Leave training`, verify Home wallet balance and recent room unchanged.

- [ ] **Step 2: Full verification**

Run from worktree root:
- `pnpm -r test` (engine 258, protocol 81, server 93, mobile 519+; known pre-existing flake `apps/server/test/midgame.test.ts` may require one server rerun)
- `pnpm -r typecheck`
- `pnpm --filter @uno/mobile exec expo export --platform android --output-dir /tmp/uno-mobile-export`
- `git status --short` (clean)

- [ ] **Step 3: Commit**

```bash
git add apps/mobile/README.md
git commit -m "[DOCS] Document offline training mode"
```
