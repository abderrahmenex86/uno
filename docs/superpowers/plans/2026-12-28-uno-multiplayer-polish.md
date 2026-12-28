# UNO Online Fair-Play, Notifications, Sound & Table Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove online auto-play in favor of a 60s offline abort, add button-only forfeit with wallet awards, share wallet balances on the table, add local turn notifications, in-game sound effects with mute, a draw-deck attention cue, Back to lobby for everyone, and remembered last-used rules.

**Architecture:** Server stays authoritative: protocol/engine gain forfeit/wallet fields and helpers; server schedules offline aborts, handles forfeit outcomes/awards, stores reported wallet balances, and allows any seated player to return to lobby. Mobile adds session/wallet/rules plumbing, table UI updates, Reanimated draw cue, `expo-notifications` local turn alerts, and `expo-audio` SFX with a persisted mute store.

**Tech Stack:** Expo SDK 58 / React Native / TypeScript strict, `@uno/engine`, `@uno/protocol`, Cloudflare Workers Durable Object server, zustand, `expo-notifications`, `expo-audio`, Reanimated, Jest + RNTL.

**Spec:** `docs/superpowers/specs/2026-12-28-uno-multiplayer-polish-design.md`

## Global Constraints

- Rules: offline auto-play removed; online match waits at an offline current actor's turn up to 60s then aborts to lobby with everyone seated and no points changed (timer does not pause when all offline; backgrounding counts once server detects offline via socket close or 45s heartbeat stale). Forfeit only via button while playing; forfeiter wallet untouched; award = forfeiter current hand card points + 100: 2P ends match (`matchOver`, winner gets `roundPoints = handPoints + 100`), 3–4P removes forfeiter (host transfer; closed reason `forfeited`) and continues, every remaining player gets `handPoints + 100` via idempotent `walletAwards`. Training unchanged (offline, official rules, zero wallet sync, Rematch-only, no forfeit/notifications).
- Wallet points = local wallet balance; trust-based. Each app reports its balance (`wallet` message) so seats show `walletPoints`; own balance read locally. `syncWalletFromView` order: round credit → penalties (floor 0) → `walletAwards` (`creditRound('award:' + id, points)`); keep `walletSync` dependency injection.
- `RoomView.autoPlayInMs` is renamed to `offlineWaitInMs: number | null` everywhere (remove all auto-play server logic/copy). Protocol remains backward-tolerant only where implied by optional new fields; no server push notifications.
- Local notifications only (`expo-notifications`); in-app SFX only with persisted mute (`expo-audio`); draw cue only when `connected && playing && canDraw && playableCardIds.length === 0`, pulse scale ~1→1.06→1 and 2s haptic nudge; reduced motion disables pulse/haptic (existing haptic policy), sound independent of motion.
- Online result screen shows Rematch + Back to lobby for every player (server allows any seated player at roundOver/matchOver); Training hides Back to lobby. Last rules saved only from explicit host `updateSettings`, auto-applied only to newly created online rooms; joined rooms/host transfer/Training never overwrite saved rules.
- Pinned copy/values: `FORFEIT_BONUS_POINTS = 100`, `OFFLINE_ABORT_MS = 60_000`, notification title `UNO — your turn` body `derivePrompt(view)` channel `turn-alerts`, forfeit menu `Forfeit`, confirm title `Forfeit match?`, 2P message `You concede the match. ${opponentName} gets your hand points + 100.`, 3–4P message `You concede and leave the room. Every other player gets your hand points + 100.`, confirm `Forfeit`; offline prompt `${name} is offline — waiting for them (stops in ${s}s)` or `${name} is offline — waiting for them`, seat countdown `stops in ${s}s`; closed copy `You forfeited the match`; points text `${points} pts`; sound toggle labels `Sound` / `On` / `Off` with accessible labels `Sound on` / `Sound off`.
- TypeScript strict; no `any`/`@ts-ignore`/`@ts-expect-error`; no new deps beyond `expo-notifications` (Task 7) and `expo-audio` (Task 8) installed via `npx expo install`; theme tokens for all new/changed UI; tests non-vacuous; TDD RED→GREEN; commits `[ACTION] short`; never push during tasks; preserve Training tests/wallet isolation.

## Review Focus

- **Offline wait & abort state machine:** timer starts only when waiting on an offline current actor (including pending decisions), clears on reconnect/online actor/phase exit, persists across DO eviction, aborts to lobby with all seats kept and zero wallet/result changes when all seats are offline too; reconnecting before expiry resumes without losing turn state. Tested in Task 2 server tests (`presence`/new offline-wait tests) and Task 5 prompt/UI tests.
- **Forfeit points & idempotence:** 2P `roundPoints = handPoints + 100` incl. action/wild card values and existing scores; 3–4P every remaining player gets exactly one award (handPoints+100), forfeiter none, host transfer/pending cleanup/continuation; client applies awards/round credits once across replays/reconnects and in the pinned credit→penalty→award order. Tested in Tasks 1, 3, 4.
- **Wallet balance reporting trust path:** wallet reports update only the bound seat, persist across eviction, leave/removal don't leak, legacy snapshots default 0; app reporter resends on open/synced and point changes (round credits, penalties, awards, purchases), never reports from Training. Tested in Tasks 2, 4, 5.
- **No auto-play regressions:** server no longer advances turns for offline seats; TrainingSocket bot still works; all `autoPlayInMs` references/copy gone; `offlineWaitInMs` used correctly; no stale auto-play tests left. Tested in Tasks 1, 2, 5 + existing Training suite.
- **Notifications/SFX/draw cue lifecycle:** local notifications fire only while app not active, only for the local player's turn/decision, once per demand, no permission/API errors thrown, no training notifications; SFX respects persisted mute and never throws, mute toggle works in Home/Menu and survives reload; draw cue starts/stops cleanly with needsDraw/reduced motion/unmount and haptic ticks every 2s only while needed. Tested in Tasks 6, 7, 8.
- **Online defaults & rules memory:** non-host Back to lobby works via server and appears for all online results/menu; default online behavior unchanged otherwise; last rules survive app restart, auto-apply once to newly created rooms only, never overwritten by initial joined OFFICIAL view/host transfer/join/Training. Tested in Tasks 2, 4, 5.

---

### Task 1: Protocol and engine foundations

**Files:**
- Modify: `packages/protocol/src/constants.ts`, `packages/protocol/src/client.ts`, `packages/protocol/src/views.ts`
- Create: `packages/engine/src/forfeit.ts`, `packages/engine/test/forfeit.test.ts`
- Modify: `packages/engine/src/index.ts`
- Global rename: every `autoPlayInMs` occurrence in `packages/`, `apps/server/src`, `apps/server/test`, `apps/mobile/src`, `apps/mobile/app` → `offlineWaitInMs` (mechanical rename; server behavior/copy changes come in Tasks 2/5). Update mobile `game/errors.ts` closedReasonCopy switch for `'forfeited'` → `'You forfeited the match'`.
- Tests: `packages/protocol/test/constants.test.ts`, `packages/protocol/test/client.test.ts`, plus fixtures updated by rename.

**Interfaces:**
- Protocol constants: `FORFEIT_BONUS_POINTS = 100`; `CLOSED_REASONS` adds `'forfeited'`; `CLOSE_CODES.forfeited = 4003`.
- Client messages: `{ t: 'forfeit' }`; `{ t: 'wallet', points: number }` (zod strict, `z.number().int().nonnegative()`).
- Views: `WalletAwardInfo { id: string; playerId: string; points: number }`; `RoomPlayerInfo.walletPoints?: number`; `RoomView.offlineWaitInMs: number | null` (replaces `autoPlayInMs`); `RoomView.walletAwards?: WalletAwardInfo[]`.
- Engine: `FORFEIT_BONUS_POINTS = 100`; `ForfeitResult { state: GameState; events: EngineEvent[]; handPoints: number; remainingPlayerIds: string[] }`; `forfeitPlayer(state: GameState, forfeiterId: string, bonusPoints = FORFEIT_BONUS_POINTS): ForfeitResult` exported from `@uno/engine`.

- [ ] **Step 1: Write failing tests**

`packages/engine/test/forfeit.test.ts` (use existing engine test helpers/seed patterns):
- 2P: forfeiter hand containing e.g. 5 + wild (55 card points) → winner is other player, `handPoints=55`, `roundResult.roundPoints=155`, winner score +=155, forfeiter score unchanged, `hands` reveals forfeiter hand and `hands[winner]` empty, `phase='matchOver'`, `matchWinnerId=winner`, pending/uno/jump flags cleared, cards conserved; bonus override e.g. `bonusPoints=50` → 105.
- 3P/4P: returns computed `handPoints`, delegates removal (forfeiter removed, hand cards moved to draw pile, conservation, phase still `playing`, turn/pending adjusted like `removePlayer`), `remainingPlayerIds` = remaining ids, bonus works.
- Invalid: unknown id throws `Unknown player: <id>`; phase not `playing` throws.
Protocol tests: `forfeit` parses; `wallet` accepts 0 and positive ints, rejects -1/1.5/NaN/Infinity/string/extra keys; constants/closed reasons; `RoomView` fixture compile with renamed/new fields.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @uno/engine test && pnpm --filter @uno/protocol test` (or focused vitest) — expect failures/type errors for missing exports/fields/messages. Capture RED.

- [ ] **Step 3: Implement protocol and engine changes**

Per Interfaces: add constants/schemas/types; implement `forfeitPlayer` per design §4.2 (2P terminal matchOver result; 3–4P `removePlayer(state, forfeiterId)` with precomputed handPoints/remaining ids); export from engine index. Perform the mechanical `autoPlayInMs` → `offlineWaitInMs` rename across repo (grep to zero) keeping current behavior otherwise; update closed-reason copy. Ensure TrainingSocket view literal includes `offlineWaitInMs: null`, `walletAwards: []`, `walletPoints: 0` for seats (or compile with optional) and existing tests updated only mechanically.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm -r test && pnpm -r typecheck` — all green/pristine (serve autoplay tests still pass under renamed field; mobile still old copy).

- [ ] **Step 5: Commit**

```bash
git add packages apps
git commit -m "[FEAT] Add forfeit engine helper and wallet protocol fields"
```

---

### Task 2: Server — remove auto-play, 60s offline abort, wallet reporting, open Back to lobby

**Files:**
- Modify: `apps/server/src/timings.ts`, `views.ts`, `room-state.ts`, `room-do.ts`
- Modify/Add tests: `apps/server/test/presence.test.ts` (rewrite auto-play expectations), `apps/server/test/join.test.ts` (view field rename/walletPoints), `apps/server/test/reconnect.test.ts`, `apps/server/test/midgame.test.ts`, `apps/server/test/game-flow.test.ts`, `apps/server/test/e2e.test.ts`, `apps/server/test/room-lifecycle.test.ts`, `apps/server/test/helpers.ts`; add `apps/server/test/offline-wait.test.ts` and `apps/server/test/wallet-report.test.ts` if clearer.

**Interfaces:**
- `OFFLINE_ABORT_MS = 60_000` (replace `AUTOPLAY_DELAY_MS`).
- `RoomSnapshot.offlineAbortAt: number | null`; `SeatState.walletPoints: number` (default 0, normalize finite non-negative int).
- Handler `wallet` updates only bound seat's `walletPoints`; broadcast/persist when changed.
- `backToLobby` allowed for any bound seat at `roundOver`/`matchOver`.
- `RoomView.offlineWaitInMs` computed from `offlineAbortAt`; `RoomPlayerInfo.walletPoints` always populated.

- [ ] **Step 1: Write failing tests**

New/updated server tests:
- Offline wait: with a playing match, if current actor disconnects (socket close or heartbeat stale) `view.offlineWaitInMs` becomes non-null `>0 && <=60000`; engine/state does not advance before expiry; `triggerAlarm` after 60s aborts: `phase='lobby'`, `engine=null`, `matchId=null`, all seats still seated (offline seat present), `offlineWaitInMs=null`, no `roundResult`/wallet awards/penalties changes; reconnecting before expiry sets `offlineWaitInMs=null` and play continues; action moving turn to an offline next actor sets fresh 60s wait; all seats offline still aborts on deadline; legacy snapshot normalize `offlineAbortAt ?? null`, `walletPoints ?? 0`.
- Wallet report: bound seat sends `{t:'wallet', points: 250}` in lobby and while playing → all viewers see that seat's `walletPoints: 250`, seq increments only on change, persisted across DO eviction; invalid frames (`-1`, `1.5`, extra key) rejected/bad_message; unbound socket cannot report; legacy snapshot defaults 0.
- Back to lobby: non-host can send at `matchOver`/`roundOver` → phase lobby; rejected in `playing`/`lobby`; existing host test still passes.
- Update existing tests that relied on server auto-playing offline seats (presence/reconnect/midgame/game-flow/e2e/room-lifecycle helpers) to the new wait/abort semantics without weakening their unrelated coverage.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @uno/server test` — expect new wait/report/backToLobby tests fail (current auto-play behavior, host-only backToLobby, unknown wallet handler). Capture RED.

- [ ] **Step 3: Implement server changes**

Per design §4.3:
- Remove `autoPlayAt`/`computeAutoPlayInMs`/`runAutoPlay`/`AUTOPLAY_DELAY_MS`/`autoPlayActions` import from server. Add `OFFLINE_ABORT_MS`.
- Snapshot normalize/add fields (`offlineAbortAt`, seat `walletPoints`). `buildRoomView` computes `offlineWaitInMs`, sets `walletPoints` on all players.
- Add `refreshOfflineAbort(room, now)` helper: if phase playing/engine playing and current actor seat offline → set `now + OFFLINE_ABORT_MS` if null; else clear; call after close/join/heartbeat-stale/action/start/rematch/removal/abort/backToLobby. `nextDeadline` includes `offlineAbortAt`. In `handleAlarm`, expire deadline after heartbeat/host handling: abort match to lobby (engine null, phase lobby, matchId null, offlineAbortAt null, keep seats) with seq++/persist/broadcast state events `[]`; no wallet/result changes. Remove autoplay event flow.
- Handle `wallet` in bound message switch; strict schema already validated; update seat/persist/broadcast on change.
- Remove host check in `backToLobby` (any seated at roundOver/matchOver).
- Existing host transfer / heartbeat / TTL behavior unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/server test && pnpm --filter @uno/server typecheck && pnpm --filter @uno/protocol test` — green/pristine.

- [ ] **Step 5: Commit**

```bash
git add apps/server
git commit -m "[FEAT] Replace server auto-play with 60s offline abort"
```

---

### Task 3: Server — forfeit outcomes and wallet awards

**Files:**
- Modify: `apps/server/src/room-state.ts`, `views.ts`, `room-do.ts`
- Test: `apps/server/test/forfeit.test.ts` (new); update existing view/snapshot expectations (`join.test.ts`, `items.test.ts`, `helpers.ts` as forced).

**Interfaces:**
- `WalletAwardState { id: string; playerId: string; points: number }`; `RoomSnapshot.walletAwards: WalletAwardState[]` (normalize default `[]`); `buildRoomView` sends `walletAwards`.
- Server `forfeit` handler consumes engine `forfeitPlayer` + protocol `FORFEIT_BONUS_POINTS`; close reason `'forfeited'` (`CLOSE_CODES.forfeited`).

- [ ] **Step 1: Write failing tests**

`forfeit.test.ts`:
- 2P: forfeiter sends `{t:'forfeit'}` while playing → both still seated, phase `matchOver`, winner (other player) has `roundResult.roundPoints === handPoints + 100` (verify card values incl. action/wild cards), winner score reflects it, forfeiter score unchanged; no `walletAwards` generated; `walletPenalties`/seat `walletPoints` unchanged; view `offlineWaitInMs` null; events include roundEnded (if helper returns it); wrong phase (lobby/matchOver) → `wrong_phase` error.
- 3P/4P: forfeiter removed from room, remaining seats continue `playing`; engine current/turn adjusted and hand cards back in draw pile (conservation); each remaining seat gets exactly one `walletAwards` entry `{playerId, points: handPoints + 100}`; forfeiter gets none; forfeiter socket receives `closed` reason `'forfeited'`; if forfeiter was host host transfers to an online remaining seat; pending items involving forfeiter dropped; `walletAwards` persisted across DO eviction and visible in views; replay/idempotent state doesn't duplicate awards.
- Update `structuralSnapshot`/view equality tests for `walletAwards: []`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @uno/server exec vitest run test/forfeit.test.ts` — expect failures (unknown message? schema exists from Task 1, server handler absent/no awards). Capture RED.

- [ ] **Step 3: Implement forfeit handler**

Add `walletAwards` to snapshot/normalize/view. In `room-do.ts` bound message switch add `case 'forfeit'`:
- Require `phase === 'playing'` and engine; else reject `wrong_phase` message `Forfeit is only allowed while playing`.
- Call `forfeitPlayer(room.engine, seat.id, FORFEIT_BONUS_POINTS)`.
- If `room.seats.length === 2`: `room.engine = result.state`, `room.phase = phaseFromEngine(result.state.phase)` (`matchOver`), `room.offlineAbortAt = null`, seq++, persist, broadcast state with `result.events`; keep both seats/connections.
- If `room.seats.length > 2`: compute `handPoints` from result; set engine to continuing `result.state`; append one award per remaining seat (`id: crypto.randomUUID(), playerId, points: handPoints + FORFEIT_BONUS_POINTS`); remove forfeiter seat & pending items involving them; transfer host if needed (prefer next online seat in rotation like leaveRoom); refreshOfflineAbort; seq++, persist; close forfeiter socket with `closed` reason `'forfeited'` + `CLOSE_CODES.forfeited`; broadcast state to remaining with `result.events`.
- No wallet writes for forfeiter. Snapshot persistence normalize defaults for legacy.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/server test && pnpm --filter @uno/server typecheck` — green/pristine.

- [ ] **Step 5: Commit**

```bash
git add apps/server
git commit -m "[FEAT] Handle forfeit outcomes and wallet awards on server"
```

---

### Task 4: Mobile — session actions, wallet sync, wallet reporter, rules memory

**Files:**
- Modify: `apps/mobile/src/store/session.ts`, `apps/mobile/src/store/wallet.ts`, `apps/mobile/src/game/errors.ts`, `apps/mobile/src/training/trainingSocket.ts`, `apps/mobile/app/_layout.tsx`
- Create: `apps/mobile/src/storage/rules.ts`, `apps/mobile/src/store/rules.ts`, `apps/mobile/src/components/WalletReporter.tsx`
- Tests: `apps/mobile/src/store/session.test.ts`, `store/wallet.test.ts`, `game/errors.test.ts` (if exists), `storage/rules.test.ts`, `store/rules.test.ts`, `components/WalletReporter.test.tsx`, `training/trainingSocket.test.ts` (new view fields).

**Interfaces:**
- `SessionState`: `forfeit(): boolean`; `reportWallet(points: number): boolean`; `createRoom(name: string, rules?: RulesConfig): void` (rules optional).
- `syncWalletFromView` applies round credit → penalties → awards (`creditRound('award:' + award.id, award.points)` for `view.you.id`); returns penalty total as before.
- `closedReasonCopy('forfeited')` → `'You forfeited the match'`.
- Rules storage `RULES_STORAGE_KEY = 'uno.rules.last'`, `loadLastRules(): Promise<RulesConfig | null>`, `saveLastRules(config: RulesConfig): Promise<void>`; `useRulesStore` (`lastRules`, `hydrated`, `hydrate()`, `setLastRules(config)`).
- `WalletReporter({ session?: SessionStore } = {})` renders null; when online session `status==='open' && synced`, calls `session.getState().reportWallet(walletPoints)` on open/synced and whenever `useWalletStore((s)=>s.points)` changes.
- `_layout.tsx`: hydrate rules alongside theme/wallet; ready requires `rulesHydrated`; render `<WalletReporter />`.

- [ ] **Step 1: Write failing tests**

- `session.test.ts`: `forfeit()`/`reportWallet(points)` send exact frames and return true when open+synced, false and no send otherwise; `closed` with reason `'forfeited'` sets terminal `'forfeited'`, view null, notice `You forfeited the match`; `updateSettings(patch)` as host in lobby merges patch into settings and persists to `useRulesStore.lastRules`, non-host does not persist; `createRoom(name, rules)` with saved rules differing from OFFICIAL sends `updateSettings` with rules after `joined` once, does not when equal/absent, and `joinRoom`/`rematch` never auto-send; `syncWalletFromView` applies awards idempotently (`award:<id>` in creditedRounds, other player ignored, replay no double, order round-credit then penalty then award: e.g. points 50 + round 20 + penalty 100 + award 150 → 150? compute exact documented result: start 50, round +20=70, penalty100 floor0, award150 → 150; assert; with start 300: 300+20=320-100=220+150=370).
- `storage/rules.test.ts` / `store/rules.test.ts`: defaults null, corrupt/partial/negative invalid → null, roundtrip, save/load rejection swallowed; store hydrate/setLastRules persist.
- `WalletReporter.test.tsx`: with fake socket session store and wallet store points, on open+joined reports current points; changing wallet points reports new value; no reports while idle/closed; Training never involved.
- `trainingSocket.test.ts`: view includes `walletPoints: 0` (both players), `walletAwards: []`, `offlineWaitInMs: null` (update expected view if exact).

- [ ] **Step 2: Run tests to verify they fail**

Run focused Jest on the new/changed test files — expect missing actions/stores/reporter failures. Capture RED.

- [ ] **Step 3: Implement**

Implement session actions (through `sendCommand`), closed reason handling, `updateSettings` host-save to rules store, `createRoom(name, rules?)` pending rules auto-apply after joined; wallet awards order; storage/store files; WalletReporter component; `_layout.tsx` hydration + `<WalletReporter />`; training view new fields. Ensure no `useRulesStore` writes on joins/host transfer/Training; root tests reset stores.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck && pnpm -r typecheck` — green/pristine.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile
git commit -m "[FEAT] Add wallet awards, balance reporting, and rules memory"
```

---

### Task 5: Mobile — table points, offline-wait UI, forfeit UI, Back to lobby for all

**Files:**
- Modify: `apps/mobile/src/components/Seat.tsx`, `apps/mobile/src/screens/GameScreen.tsx`, `apps/mobile/src/components/sheets/MenuSheet.tsx`, `apps/mobile/src/components/sheets/MatchResultSheet.tsx`, `apps/mobile/src/game/derive.ts`
- Tests: `apps/mobile/src/components/Seat.test.tsx`, `components/sheets/Results.test.tsx`, `screens/GameScreen.test.tsx`, `screens/HomeScreen.test.tsx` (MenuSheet props fixtures), `game/derive.test.ts`, `theme/dark-mode-game.test.tsx`, `theme/dark-mode.test.tsx`; any Lobby/Home tests constructing MenuSheet props.

**Interfaces:**
- `Seat`: `offlineWaitInMs` prop (already renamed in Task 1); points pill testID `seat-points-${player.id}` text `${player.walletPoints ?? 0} pts`; countdown testID `offline-stop-countdown`, text `stops in ${seconds}s`; accessible seat label adds `, ${walletPoints} points`.
- GameScreen self summary above PromptBar in `bottomArea` (or top of bottomArea): testID `self-status`, `self-card-count` (hand count), `self-wallet-points` (`${points} pts` from `useWalletStore((s)=>s.points)`), name/label `You`; theme tokens.
- `derivePrompt`: non-local offline actor → `${name} is offline — waiting for them (stops in ${s}s)` when timed/countdown given, else `${name} is offline — waiting for them`; GameScreen offlineDeadline from `view.offlineWaitInMs`, passes remaining ms.
- `MenuSheetProps` add required `onForfeit(): void`; show Forfeit only when `!training && view.phase === 'playing'`; label `Forfeit`; disabled when `disabled`.
- GameScreen forfeit confirm `ConfirmDialog` title `Forfeit match?`, confirm label `Forfeit`, destructive, message per player count (2P with opponent name vs 3–4P), onConfirm `store.getState().forfeit()`; menu closes when opening confirm.
- `MatchResultSheetProps` drop `isHost`; Back to lobby shown whenever `!training`; MenuSheet Back to lobby shown for all seated players at `matchOver` when `!training`.
- Copy/UI all theme tokens; dark tests updated.

- [ ] **Step 1: Write failing tests**

- Seat: renders wallet points pill next to count (`120 pts`, defaults `0 pts` when missing); accessibility label contains points; offline countdown shows `stops in 12s` (replace auto-play copy tests); dark token assertions for points pill.
- GameScreen: self summary shows current hand count & local wallet points (set wallet store points e.g. 250 → `250 pts`; changes when hand count/points change); opponent seat shows view walletPoints; offline opponent prompt uses waiting copy/countdown, countdown ticks and clears; no "auto-play"/"playing for them" text remains; forfeit: menu shows Forfeit only online playing (not training, not matchOver/lobby), pressing opens confirm with exact title/message for 2P (named opponent) and 3P, confirm calls `store.forfeit` (assert socket sent `{t:'forfeit'}`); Back to lobby shown at matchOver for non-host and host online, hidden in training; MenuSheet Back to lobby for non-host; training hides Forfeit/Back to lobby.
- `Results.test.tsx`: MatchResultSheet no isHost prop; Back to lobby visible for all online (disabled still works), hidden training, Rematch/Menu; MenuSheet Forfeit visibility/handler, Back to lobby for non-host at matchOver, training hides both; existing tests updated.
- derive tests updated for new prompt copy/timer.
- Dark-mode tests fixtures pass new MenuSheet/MatchResultSheet props and assert new surfaces tokens (points pills/self summary/forfeit confirm optional).

- [ ] **Step 2: Run tests to verify they fail**

Run focused Jest for changed tests — expect failures. Capture RED.

- [ ] **Step 3: Implement UI changes**

Implement Seat points + accessibility, GameScreen self status/wallet store/offline deadline/countdown/forfeit confirm/menu wiring, derivePrompt changes, MenuSheet props/Forfeit/Back-to-lobby-all, MatchResultSheet prop removal/Back-to-lobby-all; remove all leftover auto-play copy; format testIDs/copy exact; update fixtures across tests/dark-mode.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck` — green/pristine.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile
git commit -m "[FEAT] Add table wallet points, offline wait UI, and forfeit"
```

---

### Task 6: Mobile — draw-deck attention cue

**Files:**
- Modify: `apps/mobile/src/components/TableCenter.tsx`, `apps/mobile/src/game/haptics.ts`, `apps/mobile/src/screens/GameScreen.tsx`
- Tests: `components/TableCenter.test.tsx`, `game/haptics.test.ts`, `screens/GameScreen.test.tsx`

**Interfaces:**
- `TableCenterProps.needsDraw?: boolean` (default false); draw stack wrapped in Animated.View with scale pulse; testID `draw-pile-stack`.
- `HapticCue` adds `'nudge'` mapped in `haptic()` to `Haptics.selectionAsync()` (still reduced-motion guarded, errors swallowed).
- GameScreen: `needsDraw = connected && game?.phase === 'playing' && game.you.canDraw && game.you.playableCardIds.length === 0`; pass `needsDraw` to TableCenter; effect with 2000ms `setInterval` calling `haptic('nudge', reducedMotion)` while needsDraw && !reducedMotion; cleanup.

- [ ] **Step 1: Write failing tests**

- `haptics.test.ts`: `'nudge'` calls `selectionAsync` once; returns early under reduced motion; swallows rejection/no selectionAsync when no function? (expo-haptics mock selectionAsync).
- `GameScreen.test.tsx`: fake timers; game with `canDraw: true` and `playableCardIds: []` → after 2000ms `haptic`/`selectionAsync` called, after 4000ms twice, stops when playable card present/phase changes/unmount; no nudges when `canDraw:false` or `playableCardIds` non-empty; no nudge (and no pulse requirement) when reduced motion enabled (mock `useReducedMotion`/AccessibilityInfo reduce motion).
- `TableCenter.test.tsx`: renders `draw-pile-stack`, accepts `needsDraw` true/false without changing draw behavior/accessibility; reduced-motion path renders static; (Reanimated mocked — verify prop wiring/cleanup doesn't crash).

- [ ] **Step 2: Run tests to verify they fail**

Run focused tests — expect `'nudge'` missing / no interval. Capture RED.

- [ ] **Step 3: Implement**

TableCenter: import `withRepeat`/`withSequence` (already withTiming/cancelAnimation/useSharedValue/useAnimatedStyle); add shared value `attentionScale`; effect on `[needsDraw, reducedMotion]`: if needsDraw && !reducedMotion -> `attentionScale.value = withRepeat(withSequence(withTiming(1.06,{duration:450}), withTiming(1,{duration:450})), -1, false)`; else cancel and set 1; wrap drawStack in `Animated.View style={[styles.drawStackWrap, attentionStyle]}` with inner View ref/measurement unchanged and testID `draw-pile-stack` (keep drawStack styles/measure). Add `nudge` cue; GameScreen needsDraw/haptic interval. Ensure cleanup on unmount; respect disabled/connected.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck` — green/pristine.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile
git commit -m "[FEAT] Pulse draw deck and nudge haptics when draw is required"
```

---

### Task 7: Mobile — local turn notifications

**Files:**
- Modify: `apps/mobile/package.json`, `pnpm-lock.yaml`, `apps/mobile/app.json`, `apps/mobile/app/_layout.tsx`, `apps/mobile/jest.setup.ts`
- Create: `apps/mobile/src/game/turn.ts`, `apps/mobile/src/game/turn.test.ts`, `apps/mobile/src/notifications/turnNotifications.ts`, `apps/mobile/src/notifications/turnNotifications.test.ts`, `apps/mobile/src/components/TurnNotificationBridge.tsx`, `apps/mobile/src/components/TurnNotificationBridge.test.tsx`
- Tests updated: `app/_layout` not usually tested; any fixtures using TurnNotificationBridge/store.

**Interfaces:**
- `localTurnKey(view: RoomView): string | null` (in `game/turn.ts`): non-null only when `view.game?.phase === 'playing'` and the local player is the actor/decision-maker (`game.currentPlayerId === view.you.id`, pending chooseColor `playerId === view.you.id`, pending penalty `responderId === view.you.id`, or `game.you.canCallUnoNow`); key encodes room code, round, current/pending ids, and relevant flags so repeated state frames for same demand share key and a new demand changes key.
- `turnNotifications.ts`: `TURN_CHANNEL_ID = 'turn-alerts'`, `NOTIFICATIONS_ASKED_KEY = 'uno.notifications.asked'`, `turnNotificationContent(view): { title; body } | null` using `localTurnKey` (title `UNO — your turn`, body `derivePrompt(view)`), `configureTurnNotifications(): Promise<void>` (Android channel `Turn alerts` importance HIGH default sound/vibration; request permission once if not asked, persist asked flag, swallow errors), `presentTurnNotification(view): Promise<boolean>` (no-op/false null content or permission denied; schedule immediate local notification with channel; swallow errors).
- `TurnNotificationBridge({ session?: SessionStore } = {})` renders null; tracks AppState (`AppState.currentState` + listener) and global session view/eventKey; when app state !== `'active'` and online view has non-null key different from last notified key → configure once/present; reset/dedupe; no notifications for training (uses only global session store).
- `app.json`: add `expo-notifications` plugin and Android notification permission (`POST_NOTIFICATIONS`) needed by SDK 58; install via `npx expo install expo-notifications`. `jest.setup.ts`: mock `expo-notifications` for tests.

- [ ] **Step 1: Write failing tests**

- `turn.test.ts`: localTurnKey null for lobby/not playing/other actor/other pending; non-null for current actor, own chooseColor, own penalty responder, canCallUnoNow; changes when turn/pending/round changes; stable across repeated identical frames.
- `turnNotifications.test.ts` (mock expo-notifications/AsyncStorage): channel config + permission requested once then flag stored; denied → present returns false no schedule; granted background presence schedule exact content (`UNO — your turn`, `derivePrompt(view)`); `localTurnKey` null → present false; errors swallowed.
- `TurnNotificationBridge.test.tsx` (mock expo-notifications, AppState, fake session store/global? use real `createSessionStore` with FakeSocket or optional session prop): foreground state → no schedule even on your turn; background state + your turn frame → schedule once with title/body; duplicate state/eventKey → no second schedule; new turn decision → schedules again; leaves room/no view → no schedule; permission/config errors don't throw; global training not involved.
- Run `npx expo install expo-notifications` first? TDD order: add dependency/config in implementation step after tests fail (tests can mock module virtual? `jest.mock('expo-notifications', factory)` works even if not installed? Babel resolution of module in source needs package to resolve at runtime even mocked? Jest mocking a nonexistent module still requires resolver unless virtual: true; likely need install package before running tests. Plan: install dependency in Step 1 before tests (or Step 3); if tests import source that imports expo-notifications, package must exist. Install first via `npx expo install expo-notifications`; add to package before writing tests (dependency addition is setup, not feature). Note in step.)

- [ ] **Step 2: Run tests to verify they fail**

Run focused tests — expect missing modules/selector behavior failures. Capture RED.

- [ ] **Step 3: Implement**

Install/config as above; implement `game/turn.ts`, `turnNotifications.ts` using expo-notifications API per installed types (channel + permission + schedule immediate; handle SDK 58 result shapes); `TurnNotificationBridge` with AppState listener and session subscription; mount `<TurnNotificationBridge />` in `_layout.tsx` inside SafeAreaProvider (after ToastHost); add jest.setup mock if needed; configure app.json plugin/permission. Verify `npx expo config --type prebuild` parses configuration (do not commit generated native dirs).

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck && pnpm -r typecheck` — green/pristine.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile pnpm-lock.yaml
git commit -m "[FEAT] Add local turn notifications"
```

---

### Task 8: Mobile — sound effects, mute setting, cue wiring

**Files:**
- Modify: `apps/mobile/package.json`, `pnpm-lock.yaml`, `apps/mobile/app/_layout.tsx`, `apps/mobile/jest.setup.ts`, `apps/mobile/src/screens/HomeScreen.tsx`, `apps/mobile/src/screens/GameScreen.tsx`, `apps/mobile/src/components/sheets/MenuSheet.tsx`
- Create: `apps/mobile/assets/sounds/{select,play,draw,turn,uno,win,warning}.wav` + `apps/mobile/scripts/generate_sounds.py`, `apps/mobile/src/storage/sound.ts`, `apps/mobile/src/store/sound.ts`, `apps/mobile/src/game/sounds.ts`, `apps/mobile/src/components/SoundToggle.tsx`
- Tests: `storage/sound.test.ts`, `store/sound.test.ts`, `game/sounds.test.ts`, `components/SoundToggle.test.tsx`, `screens/GameScreen.test.tsx`, `screens/HomeScreen.test.tsx`, `theme/dark-mode.test.tsx`/dark-mode-game, `components/sheets/Results.test.tsx` (MenuSheet Appearance).

**Interfaces:**
- Assets: seven short WAV files (mono 16-bit PCM, generated by `generate_sounds.py` using only Python stdlib; commit both script and WAVs).
- `storage/sound.ts`: `SOUND_MUTED_STORAGE_KEY = 'uno.sound.muted'`, `loadSoundMuted(): Promise<boolean>` (`'1'` true else false; errors → false), `saveSoundMuted(muted: boolean): Promise<void>` (swallow).
- `store/sound.ts`: `useSoundStore` `{ muted: boolean; hydrated: boolean; hydrate(): Promise<void>; setMuted(muted: boolean): Promise<void> }`.
- `game/sounds.ts`: `type SoundCue = 'select'|'play'|'draw'|'turn'|'uno'|'win'|'warning'`; `playSound(cue: SoundCue): void` — no-op when muted; lazy `expo-audio` players per cue; `seekTo(0)` + `play()`; swallows all errors; never throws.
- `SoundToggle({ testID, style }?)`: theme-token control with label `Sound`, options `On`/`Off` with accessibilityRole button, accessibilityLabel `Sound on`/`Sound off`, accessibilityState selected; toggles `useSoundStore.setMuted`.
- `_layout.tsx`: hydrate sound store in same effect; ready includes `soundHydrated`.
- UI: Home renders `<SoundToggle />` alongside/near ThemeToggle; MenuSheet Appearance section renders ThemeToggle + SoundToggle (unless training? Appearance still shown in training; allow sound in training too).
- GameScreen cue wiring:
  - select: `playSound('select')` in select branch beside `haptic('select')`.
  - events effect (new or existing eventKey effect): on each new frame with events, for `cardPlayed`/`cardStacked` play `'play'`; `cardsDrawn`/`penaltyAccepted` play `'draw'`; `unoCalled`/`unoCaught` play `'uno'`; only when connected; dedupe per `eventKey`.
  - win effect: `playSound('win')` beside win haptic; warning effect: `playSound('warning')` beside warning haptic (when shouldWarn).
  - turn effect: use `localTurnKey(view)` from Task 7; when connected & key non-null & key differs from previous key & previous non-null? play `'turn'` once per new local decision (avoid first mount? define: play on key change including initial local turn frame); cleanup/dedupe with ref; tests assert turn cue on your turn frame, not on opponent's.
- Tests:
  - storage/store: defaults, `'1'`→true, `'0'`/garbage/rejection→false, setMuted persists/updates, rejections swallowed.
  - sounds.test (mock `expo-audio` + reset sound store): calls createAudioPlayer lazily per cue, seekTo(0)/play on each call, skips entirely when muted, errors swallowed, all 7 cues mapped/exist.
  - SoundToggle: renders Sound/On/Off, selected state from store, pressing Off/On updates store & persists, accessible labels.
  - GameScreen: mock `@/game/sounds` or expo-audio; assert select/play/draw/uno/turn/win/warning cues triggered at right states/events, no cues when muted (real/ mock store), training still gets SFX? In training GameScreen connected simulation? If testing training prop with same store events, yes sounds should play if not muted; mute suppresses.
  - Home/MenuSheet/dark: SoundToggle present, dark token styling; fixtures for MenuSheet unchanged required props already Task5.
- Note: Install `expo-audio` via `npx expo install expo-audio` before tests (dependency setup), generate WAV assets in Step 1/3; add jest.setup mock for expo-audio.

- [ ] **Step 1: Write failing tests + generate assets**

Install `expo-audio`; create `generate_sounds.py` and run it to generate WAVs; add tests above; add mock in jest.setup as needed. Run focused tests for RED (modules missing/behavior). Capture RED.

- [ ] **Step 2: Run tests to verify they fail**

Run focused Jest tests — expect module-not-found/behavior failures. Capture RED.

- [ ] **Step 3: Implement**

Create storage/store/sounds/SoundToggle; hydrate in `_layout`; render SoundToggle in Home + MenuSheet; wire game cue effects/events/haptics; ensure audio API per installed expo-audio types; swallow errors; respect mute immediate; no sound when muted even if players loaded; update dark-mode tests/styles tokens.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck && pnpm -r typecheck` — green/pristine.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile pnpm-lock.yaml
git commit -m "[FEAT] Add game sound effects with persisted mute"
```

---

### Task 9: README docs and full verification

**Files:**
- Modify: `apps/mobile/README.md`

- [ ] **Step 1: Update README**

Update accurately (read README first):
- Remove auto-play claims; document offline wait: offline player's turn waits; stops in 60s → match aborts back to lobby with everyone seated, no points; reconnect resumes; background counts once server sees offline; host can still remove offline players.
- **Wallet points on table:** wallet balances shared trust-style by reporting to room; own balance local; opponents' last-reported; no server verification; points format `pts`.
- **Forfeit:** only button while playing; confirm copy; 2P ends match with winner getting forfeiter's hand points +100; 3–4P forfeiter leaves (host transfer) and every remaining player gets hand points +100 in wallet; forfeiter wallet untouched; offline timeout is not forfeit.
- **Back to lobby:** any player at round end online; Training stays Rematch-only.
- **Last-used rules:** saved from host rule edits and auto-applied when creating a new room; joins/rematches/host transfer/Training unaffected.
- **Notifications:** local turn/decision notifications when app not foregrounded; permission requested when entering online room; channel `Turn alerts`; only while app process/socket alive, not push when killed.
- **Sound:** 7 generated SFX; mute toggle `Sound` On/Off on Home and Menu; persisted; independent of reduce-motion (haptics/motion still respect reduce-motion).
- **Draw cue:** pulse + 2s haptic nudge when your turn and no playable card; reduce-motion disables pulse/haptic.
- Manual checklist: add item 16 covering offline wait abort (both players seated/no points), 2P forfeit reward/result, 3P forfeit awards/host transfer/continue, wallet points visible both sides, local notification (background, permission/channel), sound cues + mute persistence, draw pulse+haptic, non-host Back to lobby, last rules auto-apply on new room. Note device checks (Android notification permission/channel, audio).
- Check no stale "auto-play"/"playing for them" claims remain; keep Training docs consistent (no forfeit/notifications, official rules).

- [ ] **Step 2: Full verification**

Run from worktree root:
- `pnpm -r test` (engine, protocol, server, mobile all green; known pre-existing server midgame flake may need one rerun)
- `pnpm -r typecheck`
- `pnpm --filter @uno/mobile exec expo export --platform android --output-dir /tmp/uno-mobile-export`
- `npx expo config --type prebuild --json` from `apps/mobile` (or equivalent) to confirm app.json/plugin/permission config parses (no generated artifacts committed)
- `git status --short` clean

- [ ] **Step 3: Commit**

```bash
git add apps/mobile/README.md
git commit -m "[DOCS] Document online fair-play, notifications, sound, and table polish"
```
