# UNO Shop, Points, Rules Simplification & Play Animations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the approved `2026-12-27-uno-shop-and-polish-design.md`: drop 7-0 and First-to-500 from the app surface, add a device-local UNO-points wallet earned by winning rounds, a Truth/Dare shop + lobby item flow with trust-based buyer confirmation and refusal penalties (−100 points, +7 extra starting cards next round), and a real card-play/draw/turn-highlight animation pass.

**Architecture:** Points/inventory stay device-local (`uno.wallet` in AsyncStorage via `src/storage/wallet.ts` + zustand `src/store/wallet.ts`); the server only brokers lobby items: `RoomSnapshot` gains `pendingItems`, `walletPenalties`, and per-seat `nextRoundExtraCards`; `RoomView` exposes them (optional fields in the protocol type so existing fixtures stay compatible; server always sends them). `@uno/engine`'s `createMatch`/`dealRound` accept optional `extraCardsByPlayer` applied by `startGame` before clearing seat flags. Mobile session handling calls `syncWalletFromView(view)` on `joined`/`state` to credit round wins (deduped by `${code}:${round}`) and apply unseen self `walletPenalties` (idempotent, floor 0). Mobile drops 7-0/First-to-500 UI, `SwapTargetSheet`, `RoundResultSheet`, `MATCH_MODE_OPTIONS`, `startNextRound` action/UI; it adds `ShopSheet`, `UseItemSheet`, wallet rows on Home/Lobby, lobby pending-item cards with buyer `Done`/`Didn't do it`, seat `Starts next round with N cards` hints, and Reanimated play/draw flights + sliding turn highlight (skipped under reduced motion). All existing dark-mode theme tokens apply to every new surface.

**Tech Stack:** Existing pnpm workspace — `@uno/engine`, `@uno/protocol` (zod 4), `@uno/server` (Cloudflare Worker + `RoomDO`, `@cloudflare/vitest-plugin`), `@uno/mobile` (Expo SDK 58, RN 0.88, Reanimated 4 mocked in Jest, jest-expo + RNTL 14, zustand 5, AsyncStorage). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-27-uno-shop-and-polish-design.md` (binding; amends `2026-12-25-uno-mobile-app-design.md` §5.3/§7.5). Design wins on behavior; this plan pins names/signatures/values/copy.

## Global Constraints

- TypeScript strict; no `any`/`@ts-ignore`/`@ts-expect-error`; **no new runtime deps**; never push; branch `feat/shop` (worktree `.worktrees/feat-shop`, base `main` `f52785a`); commits `[ACTION]` under 60 chars.
- **Trust model:** wallet/balances/inventory are client-side; server never verifies ownership. Refuse to add server-side wallet/account logic.
- **Exact constants (protocol):** `ITEM_IDS = ['truth', 'dare'] as const`, `ItemId`, `ITEM_PROMPT_MAX_LENGTH = 280`, `ITEM_REFUSAL_POINTS = 100`, `ITEM_REFUSAL_EXTRA_CARDS = 7`. Shop catalog (mobile): truth `Truth` `200` `"Ask any player a question they must answer honestly."`; dare `Dare` `700` `"Challenge any player to do something they cannot refuse."`.
- **Gate:** floor 0 always (`spend` rejects if insufficient; penalty `max(0, points - amount)`); `creditedRounds` dedupe key `${roomCode}:${round}`; `appliedPenaltyIds` dedupe penalty ids; cap both arrays to last 200 entries; all AsyncStorage failures swallowed; corrupt/missing wallet → default zero state.
- **Protocol (additive, optional RoomView fields for fixture compatibility):** `ClientMessage` adds `{t:'useItem', itemId: ItemId, targetId: string, prompt: string}` (prompt `z.string().trim().min(1).max(280)`) and `{t:'respondItem', pendingItemId: string, done: boolean}`; `RoomView.pendingItems?: PendingItemInfo[]`, `RoomView.walletPenalties?: WalletPenaltyInfo[]`, `RoomPlayerInfo.nextRoundExtraCards?: number`; `PendingItemInfo = { id, itemId: ItemId, buyerId, targetId, prompt }`; `WalletPenaltyInfo = { id, playerId, points }` (negative, e.g. `-100`). Server always populates all three; mobile treats missing as `[]`/`0`.
- **Server semantics:** `useItem` lobby-only (`wrong_phase` otherwise), target must be seated (`unknown_player`), target ≠ sender (`illegal_action`), creates pending with `crypto.randomUUID()`; `respondItem` lobby-only, pending must exist and sender must be its buyer (`illegal_action` otherwise); removes pending; on `done === false` adds `+7` to target seat's `nextRoundExtraCards` and appends `{id: randomUUID(), playerId: targetId, points: -100}` to `walletPenalties`; `startGame` passes `extraCardsByPlayer` for seats with extra > 0 to `createMatch`, resets all seat extras to 0, clears `pendingItems`; `removePlayer`/`leaveRoom` drop pending items involving the removed seat; every mutation follows persist → seq++ → broadcast; legacy snapshots default missing fields (`pendingItems ?? []`, `walletPenalties ?? []`, seat `nextRoundExtraCards ?? 0`).
- **Engine:** `CreateMatchInput.extraCardsByPlayer?: Record<string, number>`; validate keys are known player ids and values non-negative integers (throw otherwise); `dealRound` deals normal 7 to every player, then in `input.players` seat order deals extra cards via `takeCards` (reshuffle-aware), then flips the initial card/rules as before; 108-card conservation holds; `startNextRound`/dormant 7-0/to500 code untouched.
- **Mobile rules surface:** 8 visible toggles (drop `sevenZero` from `RuleToggleKey`/`RULE_TOGGLES`; keep full `RulesConfig` type with sevenZero false/matchMode single in `OFFICIAL_RULES`; `officialRulesPatch()` includes the 8 visible toggles plus `sevenZero: false, matchMode: 'single'`; `isOfficialRules` compares the 8 visible toggles; `rulesInPlay` returns enabled toggle labels only); delete `SwapTargetSheet.tsx` and `RoundResultSheet.tsx`; remove match-length segmented control, `SCORING_NOTE`, 7-0 swap-target sheet/flow (`handInteraction` context `{ hand, playableIds }`, sheets only `{ kind:'color', cardId }`, 7s play directly), `startNextRound` from `SessionState`/`GameScreen`; `MatchResultSheet` single-round only; `results.ts` `ResultSummary` drops `isSingleRound`/`matchWinnerId`; GameScreen shows `MatchResultSheet` at `matchOver` only and renders the table without overlay if `roundOver` ever arrives. Engine/server dormant features keep passing their tests.
- **New UI must use theme tokens** (`useTheme`/`useThemedStyles`, light/dark parity): neutral surfaces/text/borders/shadows/scrims/buttons from `colors`; yellow/on-color elements fixed `palette`; no `elevation`, no raw hex/rgba outside tokens (existing reconnect scrim token), body ≥15sp, touch targets ≥44–48dp, accessibility labels/roles/states on all controls; sheets use `backdrop: colors.scrim`, `PaperPanel`, `Modal animationType="none"` + Reanimated entering like existing sheets.
- **Copy (pinned):** item names `Truth`/`Dare`; shop title `Shop`; balance text `${points} pts`; shop buttons `Buy`, `Use`; buy accessibility labels `Buy ${name}` / `Use ${name}`; `UseItemSheet` title `Use ${name}`, target label `Target ${player.name}`, input label `Prompt`, placeholder `Type your truth or dare…`, buttons `Send`/`Cancel`; lobby pending card testID `pending-item-${id}`, row text `${buyerName} → ${targetName} · ${itemName}`, prompt text, buyer buttons `Done` and `Didn't do it`; seat hint `Starts next round with ${7 + extra} cards`; penalty toast `−${total} points — you start the next round with extra cards`; wallet points testID `wallet-points`.
- **Tests:** jest-expo + RNTL 14 async APIs; existing 412 mobile tests + engine 239 + protocol 54 + server 75 must remain green (update only where the ruled removals/fixtures force it, preserving unrelated assertions); pristine output; reset zustand stores (`useWalletStore`, `useThemeStore`) and AsyncStorage mocks between tests. Each task ends with its package test + typecheck green.

## Review Focus

1. **Wallet idempotency & floor:** repeated `state`/`joined` frames or reconnects never double-credit a round (`${code}:${round}`) or re-apply a penalty (`appliedPenaltyIds`); balances never go below 0; storage read/write failures degrade to zero/default and in-memory actions still work; purchases fail cleanly when unaffordable; array caps hold. Tests in Task 5 (plus session integration).
2. **Lobby item state machine & cleanup:** invalid item uses/responds are rejected without mutating state (wrong phase, self target, unknown target, missing pending, non-buyer); done vs refused paths; stacked refusals add 7 each and separate penalty ids; `startGame` consumes extras + drops unresolved pending items; leave/remove drops pending items for buyer or target; legacy snapshot defaults; all persisted before broadcast. Tests in Task 3.
3. **Extra-card engine invariants:** hands are 7+N for penalized players, 108 cards conserved across hands/draw/discard, reshuffle-safe, initial-card rules still applied, invalid/unknown extras throw, `startNextRound` unaffected. Tests in Task 1.
4. **Rules simplification completeness:** no UI/session path can enable 7-0 or `to500` (8 toggles, no match-length/scoring note, no swap/round-result sheets, no `startNextRound` action/UI, single-round `MatchResultSheet`); `grep` for removed identifiers is clean; engine/server dormant tests unaffected; existing gameplay flows still pass. Tests in Task 4.
5. **Animation behavior & resilience:** flights use the correct origin (tapped hand card for self / opponent seat) and land at the discard pile; draw flights hit the affected player; sliding highlight tracks 2/3/4 seats; overlays are pointerEvents none and always clear (finish/cancel/unmount/state change); reduced motion and mocked Reanimated keep everything functional with no leaked overlays/timers; existing dark/light styles intact. Pure-helper tests in Task 7 + existing suite + device smoke.

---

## File map

```
packages/engine/
├── src/setup.ts                       # CreateMatchInput/DealRoundInput extraCardsByPlayer
└── test/extra-cards.test.ts           # new
packages/protocol/
├── src/constants.ts                   # ITEM_IDS, ItemId, ITEM_PROMPT_MAX_LENGTH, ITEM_REFUSAL_POINTS, ITEM_REFUSAL_EXTRA_CARDS
├── src/client.ts                      # useItem / respondItem schemas
├── src/views.ts                       # PendingItemInfo, WalletPenaltyInfo, optional RoomView/player fields
├── test/client.test.ts                # + new schema tests
├── test/constants.test.ts             # + item constants
└── test/views.test.ts? (or type-only assertions in client/constants) 
apps/server/
├── src/room-state.ts                  # PendingItemState, WalletPenaltyState, snapshot/seat fields + defaults
├── src/room-do.ts                     # useItem/respondItem handlers, startGame extras, remove/leave cleanup, load defaults
├── src/views.ts                       # new RoomView fields
└── test/items.test.ts                 # new integration tests
apps/mobile/
├── src/game/rules.ts (+test)          # 8 toggles, no 7-0/to500
├── src/game/handInteraction.ts (+test)# remove sevenZero/playerCount/swapTarget
├── src/game/results.ts (+test)        # simplified ResultSummary
├── src/game/shop.ts                   # SHOP_ITEMS catalog
├── src/game/animation.ts (+test)      # flight/highlight pure helpers
├── src/storage/wallet.ts (+test)
├── src/store/wallet.ts (+test)        # + syncWalletFromView
├── src/store/session.ts (+test)       # wallet sync + useItem/respondItem; remove startNextRound
├── src/components/RulesPanel.tsx (+test)
├── src/components/sheets/ShopSheet.tsx (+test)
├── src/components/sheets/UseItemSheet.tsx (+test)
├── src/components/sheets/MatchResultSheet.tsx (+test)
├── src/components/sheets/MenuSheet.tsx (+test)
├── delete src/components/sheets/SwapTargetSheet.tsx, RoundResultSheet.tsx
├── src/screens/HomeScreen.tsx (+test) # wallet row + Shop sheet
├── src/screens/LobbyScreen.tsx (+test)# wallet/shop/use sheet, pending items, hint, item callbacks
├── src/screens/GameScreen.tsx (+test) # remove sheets/startNextRound; play/draw flights; TurnHighlight
├── src/components/{Seat,TableCenter,Hand}.tsx (+tests where needed) # highlight prop/measure callbacks, reduced-motion-safe animation tweaks
├── src/theme/dark-mode*.test.tsx       # update fixtures/assertions for removed components
├── app/_layout.tsx                    # hydrate wallet with theme/fonts before ready
└── README.md                          # +# Points & shop section, rules/animation notes
docs/superpowers/plans/2026-12-27-uno-shop-and-polish.md
```

---

### Task 1: Engine — extra starting cards

**Files:** Modify `packages/engine/src/setup.ts`; create `packages/engine/test/extra-cards.test.ts`.

**Interfaces:**
- `DealRoundInput` gains `extraCardsByPlayer?: Record<string, number>`; `CreateMatchInput` gains `extraCardsByPlayer?: Record<string, number>`.
- `dealRound`: after the standard 7-card dealing loops, iterate players in `input.players` order; for each id present in `extraCardsByPlayer` with `n > 0`, call `takeCards(piles, n)` and push the returned cards into that player's hand; then continue existing initial-flip/rules logic unchanged. Validate before dealing: unknown id → throw `Error('Unknown player in extraCardsByPlayer: <id>')`; `!Number.isInteger(n) || n < 0` → throw `Error('Invalid extra card count for <id>')`. `createMatch` forwards `input.extraCardsByPlayer` to `dealRound`. `startNextRound` unchanged.

- [ ] **Step 1:** Write `packages/engine/test/extra-cards.test.ts` (import `createMatch`, `startNextRound`, `makeConfig` via existing exports): 2P seed `12345` extras `{p1:7}` → p1 14 cards, p2 7, total hands+drawPile+discardPile = 108, phase playing; 3P `{a:7, c:3}` → 14/7/10 and 108 conserved; no extras/zero extras equals baseline hand sizes; initial-card pending/turn states remain coherent (e.g., skip/reverse/draw2/wild cases with extras assert `pending`/`currentPlayerId` exist as expected from state invariants); unknown id throws; negative/1.5 throws; `startNextRound` after a forced roundOver? (skip if heavy) and extras ignored there.
- [ ] **Step 2:** Run `pnpm --filter @uno/engine test -- test/extra-cards.test.ts` (RED expected: type/behavior absent).
- [ ] **Step 3:** Implement in `setup.ts`; run `pnpm --filter @uno/engine test && pnpm --filter @uno/engine typecheck`.
- [ ] **Step 4:** Commit `[FEAT] Support extra starting cards in engine matches`.

---

### Task 2: Protocol — item constants, messages, RoomView fields

**Files:** Modify `packages/protocol/src/constants.ts`, `packages/protocol/src/client.ts`, `packages/protocol/src/views.ts`; update `packages/protocol/test/client.test.ts`, `packages/protocol/test/constants.test.ts`.

**Interfaces:** as pinned in Global Constraints:
- `constants.ts`: `export const ITEM_IDS = ['truth', 'dare'] as const; export type ItemId = (typeof ITEM_IDS)[number]; export const ITEM_PROMPT_MAX_LENGTH = 280; export const ITEM_REFUSAL_POINTS = 100; export const ITEM_REFUSAL_EXTRA_CARDS = 7;` (`ItemId` re-exported via `export *` in index).
- `client.ts`: add to `clientMessageSchema`: `z.object({ t: z.literal('useItem'), itemId: z.enum(ITEM_IDS), targetId: z.string().min(1), prompt: z.string().trim().min(1).max(ITEM_PROMPT_MAX_LENGTH) }).strict()` and `z.object({ t: z.literal('respondItem'), pendingItemId: z.string().min(1), done: z.boolean() }).strict()` (import constants). `ClientMessage` infers both variants.
- `views.ts`: `PendingItemInfo`, `WalletPenaltyInfo` (fields above, `ItemId` import from `./constants`); `RoomPlayerInfo` adds `nextRoundExtraCards?: number`; `RoomView` adds `pendingItems?: PendingItemInfo[]; walletPenalties?: WalletPenaltyInfo[]` (comment: server always sends; optional for older fixtures/clients).

- [ ] **Step 1:** Add tests first: constants exact values; `parseClientMessage` accepts valid `useItem` (with surrounding whitespace prompt → parsed prompt trimmed) and `respondItem`; rejects empty/whitespace-only prompt, prompt length 281 (accepts 280), bad `itemId`, missing fields, extra keys, non-boolean `done`, empty ids; ensure existing message tests still pass. Add type-level assertions (e.g., assign parsed messages to `ClientMessage`, construct `RoomView` both with and without new optional fields).
- [ ] **Step 2:** Implement constants/client/views; run `pnpm --filter @uno/protocol test && pnpm --filter @uno/protocol typecheck`; also run `pnpm -r typecheck` to confirm server/mobile still compile (optional new fields keep fixtures valid).
- [ ] **Step 3:** Commit `[FEAT] Add item messages and room view fields to protocol`.

---

### Task 3: Server — lobby item flow, penalties, extra-card start

**Files:** Modify `apps/server/src/room-state.ts`, `apps/server/src/room-do.ts`, `apps/server/src/views.ts`; create `apps/server/test/items.test.ts`; adjust existing server tests only where `RoomView`/`RoomSnapshot` shape assertions need the new fields/defaults.

**Interfaces:**
- `room-state.ts`: `SeatState.nextRoundExtraCards: number` (0 in `createLobbyRoom`); `PendingItemState { id: string; itemId: ItemId; buyerId: string; targetId: string; prompt: string }`; `WalletPenaltyState { id: string; playerId: string; points: number }`; `RoomSnapshot.pendingItems: PendingItemState[]`, `RoomSnapshot.walletPenalties: WalletPenaltyState[]` (both `[]` in `createLobbyRoom`). Export `applyRoomDefaults(room: RoomSnapshot): RoomSnapshot` (or normalize in place) that defaults missing `pendingItems`/`walletPenalties` to `[]` and seat `nextRoundExtraCards` to `0`; call it where the room is loaded from storage (`room-do.ts` `loadRoom` / before use, and `room-do.ts` initial `get<RoomSnapshot>` read) so pre-existing snapshots work.
- `views.ts` `buildRoomView`: include `pendingItems: room.pendingItems ?? []`, `walletPenalties: room.walletPenalties ?? []`, and per player `nextRoundExtraCards: seat.nextRoundExtraCards ?? 0`.
- `room-do.ts` new message cases (after existing cases; imports from `@uno/protocol`: `ITEM_REFUSAL_EXTRA_CARDS`, `ITEM_REFUSAL_POINTS`, `ItemId`; `crypto.randomUUID()`):
  - `useItem`: reject `wrong_phase` (`Items can only be used in the lobby`) unless `room.phase === 'lobby'`; target seat lookup → `unknown_player` (`That player is not in the room`); `targetId === seat.id` → `illegal_action` (`Choose another player`); push `{ id: crypto.randomUUID(), itemId: msg.itemId, buyerId: seat.id, targetId: msg.targetId, prompt: msg.prompt }`; `room.seq += 1; await this.persist(room, now); this.broadcastState(room, now, []);`.
  - `respondItem`: reject `wrong_phase` unless lobby; find pending by `msg.pendingItemId` → `illegal_action` (`That item is no longer pending`); if `pending.buyerId !== seat.id` → `illegal_action` (`Only the buyer can confirm that item`); remove from `room.pendingItems`; if `!msg.done`: target seat = find by `pending.targetId`; if found `target.nextRoundExtraCards = (target.nextRoundExtraCards ?? 0) + ITEM_REFUSAL_EXTRA_CARDS`; push `{ id: crypto.randomUUID(), playerId: pending.targetId, points: -ITEM_REFUSAL_POINTS }` to `room.walletPenalties`; `seq++`, persist, broadcast `[]`.
  - `startGame`: build `extraCardsByPlayer` from seats with `nextRoundExtraCards > 0`; pass it to `createMatch({ players, config, seed, ...(hasExtras ? { extraCardsByPlayer } : {}) })`; after engine creation set every seat `nextRoundExtraCards = 0` and `room.pendingItems = []`; then existing phase/seq/persist/broadcast.
  - `removePlayer` and `leaveRoom`: after removing the seat, filter `room.pendingItems = room.pendingItems.filter(p => p.buyerId !== removedId && p.targetId !== removedId)` (walletPenalties stay).
- Tests (`apps/server/test/items.test.ts`, using existing `helpers.ts` create/join/connect/waitForSnapshot etc., unique valid room codes per test): cover Review Focus #2 explicitly — lobby `useItem` success broadcast with trimmed prompt & no engine events; rejects `wrong_phase` in playing, `unknown_player` for missing target, `illegal_action` for self target, `bad_message` for whitespace/oversize/bad item; `respondItem` done=true clears pending with no penalty; done=false clears pending, sets target `nextRoundExtraCards: 7`, appends `walletPenalties` `{ playerId: target, points: -100 }` with unique id; non-buyer & unknown-pending & non-lobby rejects; stacked refusals → extra 14 + two penalty records; `startGame` after refused penalty deals target 14 cards & others 7 in engine AND resets seat extras to 0, drops an unrelated unresolved pending item without penalty, view reflects card counts; pending cleanup when buyer leaves, target leaves, host removes target; legacy snapshot defaults (patch/put an old-shape snapshot via `runInDurableObject` or unit-test `applyRoomDefaults` if exported).
- [ ] Steps: write tests (RED), implement, run `pnpm --filter @uno/server test && pnpm --filter @uno/server typecheck`, also run `pnpm --filter @uno/protocol test` if needed, commit `[FEAT] Add lobby items and extra-card penalties to server`.

---

### Task 4: Mobile — drop 7-0 & First to 500 from the app

**Files:** Modify `src/game/rules.ts`, `src/game/handInteraction.ts`, `src/game/results.ts`, `src/components/RulesPanel.tsx`, `src/components/sheets/MatchResultSheet.tsx`, `src/components/sheets/MenuSheet.tsx`, `src/screens/GameScreen.tsx`, `src/screens/LobbyScreen.tsx`, `src/store/session.ts`, tests (`rules.test.ts`, `handInteraction.test.ts`, `results.test.ts`, `RulesPanel.test.tsx`, `Results.test.tsx`, `Sheets.test.tsx`, `GameScreen.test.tsx`, `LobbyScreen.test.tsx`, `session.test.ts`, `dark-mode.test.tsx`, `dark-mode-game.test.tsx`); delete `src/components/sheets/SwapTargetSheet.tsx`, `src/components/sheets/RoundResultSheet.tsx`.

**Behavior/Interfaces:**
- `rules.ts`: `RuleToggleKey` = 8 keys without `sevenZero`; `RULE_TOGGLES` 8 defs (remove the 7-0 row); remove `MATCH_MODE_OPTIONS`; `OFFICIAL_RULES` stays full frozen `RulesConfig` (`sevenZero:false, matchMode:'single'`); `isOfficialRules` compares the 8 visible toggles; `officialRulesPatch()` returns the 8 visible booleans + `sevenZero: false` + `matchMode: 'single'`; `rulesInPlay(config)` = enabled toggle labels only (no match label). Update `RulesPanel` to remove the match-length segmented control and its labels/tests; keep header, official pill, reset, 8 switches, disabled hint.
- `handInteraction.ts`: `HandSheet = { kind: 'color'; cardId: string }`; `HandEvent` = `tapCard | pickColor | dismissSheet`; `HandContext = { hand: Card[]; playableIds: readonly string[] }`; `PlayCommand = { type:'playCard'; cardId: string; chosenColor?: Color }`; remove `pickSwapTarget`/`sevenZero`/`playerCount`/swap branch (second tap on any 7 plays directly; wild/wild4 still open color sheet); `reconcileHandUi` unchanged semantics. Update `Hand.test`/`handInteraction.test` call sites.
- `results.ts`: `ResultSummary { winnerId; winnerName; roundPoints; rows: ResultRow[] }` (drop `isSingleRound`/`matchWinnerId`); `MatchResultSheet` single-round only: headline `${winnerName} wins!`, score column winner `roundPoints` / others `handPoints`, `Rematch` + host-only `Back to lobby`; remove `RoundResultSheet` everywhere (GameScreen/Results.test/dark-mode-game); `MenuSheet` host `Back to lobby` only at `matchOver` (not `roundOver`); `startNextRound` removed from `SessionState` and GameScreen (protocol/server keep it). GameScreen: remove swap-target sheet and round-result rendering; at `matchOver` show `MatchResultSheet`; if `view.phase === 'roundOver'` ever arrives render the table without result overlay (no crash).
- `LobbyScreen`: remove `SCORING_NOTE` and its render/tests.
- Tests: update all listed test files for the reduced API/copy; assert no `Single round`/`First to 500`/`7-0`/`Swap hands` UI; `handInteraction`: 7 with any playerCount plays directly (no swapTarget); `rules.test`: 8 toggles, `rulesInPlay` no match label, patch includes hidden defaults; `Results.test`: no RoundResultSheet; MatchResultSheet single-round; `GameScreen.test`: no roundOver Next round, 7 plays directly, single result sheet; session tests drop `startNextRound` command.
- [ ] Steps: update tests + implementation; `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`; grep `SwapTargetSheet|RoundResultSheet|MATCH_MODE_OPTIONS|SCORING_NOTE|startNextRound` under `apps/mobile/src` should show no live UI references (tests for removed things gone); commit `[FEAT] Simplify mobile rules: drop 7-0 and First to 500`.

---

### Task 5: Mobile — wallet foundation, catalog, and session wallet sync

**Files:** Create `src/game/shop.ts`, `src/storage/wallet.ts`, `src/store/wallet.ts`, tests `src/storage/wallet.test.ts`, `src/store/wallet.test.ts`; modify `src/store/session.ts` (+ `src/store/session.test.ts`) and `app/_layout.tsx`.

**Interfaces:**
- `src/game/shop.ts`: `ShopItemDef { id: ItemId; name: string; description: string; price: number }`; `SHOP_ITEMS: readonly ShopItemDef[]` with exact truth/dare catalog from Global Constraints; `export function shopItem(id: ItemId): ShopItemDef`.
- `src/storage/wallet.ts`: `WALLET_STORAGE_KEY = 'uno.wallet'`; `WalletData { points: number; inventory: Record<ItemId, number>; creditedRounds: string[]; appliedPenaltyIds: string[] }`; `emptyWallet()`; `loadWallet(): Promise<WalletData>` (missing/corrupt/error → `emptyWallet()`; partial/invalid fields default to 0/[]; negative/non-finite points/counts clamped to 0); `saveWallet(data): Promise<void>` (swallow errors).
- `src/store/wallet.ts`: `useWalletStore = create<WalletData & { hydrated: boolean; hydrate(): Promise<void>; creditRound(key: string, points: number): void; buyItem(itemId: ItemId): boolean; consumeItem(itemId: ItemId): boolean; applyPenalty(id: string, amount: number): void; reset(): void }>()(...)`:
  - `hydrate`: loads storage, sets hydrated true.
  - `creditRound(key, points)`: if `points <= 0 || creditedRounds.includes(key)` no-op; else `points + points`, append key (cap last 200), persist.
  - `buyItem(itemId)`: price from `shopItem`; if `points < price` return false; subtract, increment `inventory[itemId]`, persist, return true.
  - `consumeItem(itemId)`: if `inventory[itemId] <= 0` return false; decrement, persist, true.
  - `applyPenalty(id, amount)`: if `appliedPenaltyIds.includes(id) || amount <= 0` no-op; `points = max(0, points - amount)`, append id (cap 200), persist.
  - `reset()`: back to `emptyWallet()` + `hydrated: false` (tests).
  - Helper `export function syncWalletFromView(view: RoomView): number` (total newly applied penalty points for self): credit when `view.game?.roundResult` exists and `roundResult.winnerId === view.you.id`: `creditRound(`${view.code}:${roundResult.round}`, roundResult.roundPoints)`; for each `view.walletPenalties ?? []`, if `p.playerId === view.you.id` apply `Math.abs(p.points)` and accumulate if newly applied (need `applyPenalty` to return boolean or check `appliedPenaltyIds` before calling); returns newly applied total. Note: `applyPenalty` may be changed to return boolean; keep public signature returning `void`/`boolean` consistently (pin: returns `boolean` applied).
- `session.ts`: in `handleServerMessage`, after a `joined` or `state` sets the view, call `const penalized = syncWalletFromView(message.view); if (penalized > 0) get().toast(`−${penalized} points — you start the next round with extra cards`);` (push toast after state update; wallet sync also runs in tests). Ensure existing tests unaffected (their fixtures lack roundResult/walletPenalties; reset wallet store in session test `beforeEach` when adding wallet tests).
- `app/_layout.tsx`: hydrate wallet store alongside theme (`useWalletStore(s => s.hydrated)`/`hydrate`); `ready = fonts && themeHydrated && walletHydrated`; splash waits for wallet too.
- Tests: storage defaults/merges/rejection; store credit dedupe/cap, buy affordable/insufficient/floor, consume, penalty dedupe/floor, hydration; `syncWalletFromView`: credits winner round once across repeated views, ignores losers/aborted/null, applies self penalties once (ignores other players), combined multiple; session test: `state` with `roundResult` winner self credits wallet once across repeat frame; `walletPenalties` self applies + toast copy once.
- [ ] Steps: tests first (RED), implement, `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`, commit `[FEAT] Add local wallet with round rewards and penalties`.

---

### Task 6: Mobile — shop UI, use-item flow, lobby item cards

**Files:** Create `src/components/sheets/ShopSheet.tsx`, `src/components/sheets/UseItemSheet.tsx`, tests `src/components/sheets/ShopSheet.test.tsx`, `src/components/sheets/UseItemSheet.test.tsx`; modify `src/store/session.ts` (+test) adding `useItem`/`respondItem`; modify `src/screens/HomeScreen.tsx` (+test), `src/screens/LobbyScreen.tsx` (+test), `src/theme/dark-mode.test.tsx` fixtures as needed.

**Interfaces:**
- `session.ts`: `useItem(itemId: ItemId, targetId: string, prompt: string): boolean` → sends `{ t:'useItem', itemId, targetId, prompt }` via existing command gate (`status==='open' && synced`); `respondItem(pendingItemId: string, done: boolean): boolean` → sends `{ t:'respondItem', pendingItemId, done }`; both return send success (update `sendCommand` helper to return boolean or add a returning wrapper).
- `ShopSheet` props: `{ visible: boolean; canUse: boolean; points: number; inventory: Record<ItemId, number>; onBuy(itemId: ItemId): void; onUse(itemId: ItemId): void; onClose(): void }`. Modal (hidden → null), themed bottom sheet with `backdrop` (`colors.scrim`), title `Shop`, balance `${points} pts` (testID `wallet-points`), each `SHOP_ITEMS` row (testID `shop-item-${id}`): name, description, price `${price} pts`, `Owned: ${inventory[id] ?? 0}`, `Buy` button (`accessibilityLabel={`Buy ${name}`}`, disabled when `points < price`), `Use` button (`accessibilityLabel={`Use ${name}`}`, shown only when `canUse && (inventory[id] ?? 0) > 0`), `Close`; backdrop/onRequestClose → onClose.
- `UseItemSheet` props: `{ visible: boolean; item: ShopItemDef | null; targets: RoomPlayerInfo[]; onSend(targetId: string, prompt: string): void; onClose(): void }`. Modal sheet; hidden/null when `!visible || item === null`; title `Use ${item.name}`; target rows for each target (Pressable, `accessibilityRole="button"`, `accessibilityLabel={`Target ${name}`}`, `accessibilityState={{ selected }}`, selects one); multiline `TextInput` (`accessibilityLabel="Prompt"`, placeholder `Type your truth or dare…`, `maxLength={ITEM_PROMPT_MAX_LENGTH}`); `Send` button disabled unless a target is selected and `prompt.trim().length > 0`; `Cancel` + backdrop/onRequestClose → onClose; onSend passes `(targetId, prompt.trim())`; reset local target/prompt when opened or `item.id` changes (effect).
- `HomeView` props add `points: number; inventory: Record<ItemId, number>; onBuyItem(itemId: ItemId): void` (update existing Home tests/helper); render a wallet row below the Join panel above ThemeToggle: `<Text testID="wallet-points">{points} pts</Text>` + `Shop` `InkButton` (label `Shop`) opening `ShopSheet` with `canUse={false}`, `onBuy={onBuyItem}`, `onUse={()=>{}}`, `points`, `inventory`; connected `HomeScreen` reads `useWalletStore(s => s.points/inventory)` and passes `onBuyItem={(id) => { useWalletStore.getState().buyItem(id); }}`.
- `LobbyViewProps` add `points: number; inventory: Record<ItemId, number>; onBuyItem(itemId: ItemId): void; onUseItem(itemId: ItemId, targetId: string, prompt: string): void; onRespondItem(pendingItemId: string, done: boolean): void`.
  - LobbyView adds a compact wallet row (`{points} pts` testID `wallet-points` + `Shop` button) in the header/above players; opens `ShopSheet` (`canUse`, `onBuy`, `onUse` → closes shop and opens `UseItemSheet` with that item, targets = `view.players.filter(p => p.id !== view.you.id)`, `onSend` → `onUseItem(item.id, targetId, prompt)` and close). Hide/disable Shop/Use/pending actions when disconnected (`disconnectedText` non-null) like other controls.
  - Pending items: after the player list (before RulesPanel), render `view.pendingItems ?? []` as panels (testID `pending-item-${id}`): text `${buyerName} → ${targetName} · ${itemName}` (names from `view.players`, item name from `shopItem`), prompt text; when `pending.buyerId === view.you.id` render `Done` (`onRespondItem(id, true)`) and `Didn't do it` (`onRespondItem(id, false)`) buttons (accessible labels `Done`/`Didn't do it`, disabled when disconnected). Others see the card without buttons.
  - Player row hint: when `(player.nextRoundExtraCards ?? 0) > 0` render `Starts next round with ${7 + nextRoundExtraCards} cards` text.
  - Connected `LobbyScreen`: passes wallet `points`/`inventory`; `onBuyItem` → `useWalletStore.getState().buyItem(id)`; `onUseItem` → `if (store.getState().useItem(itemId, targetId, prompt)) useWalletStore.getState().consumeItem(itemId)`; `onRespondItem` → `store.getState().respondItem(id, done)`.
- Tests: `ShopSheet`: balance, buy buttons disabled when poor / call onBuy when affordable, owned counts, Use visibility (`canUse` + owned), close/backdrop; `UseItemSheet`: validation gating (no target / blank prompt disabled), select target rows, Send passes trimmed prompt, maxLength 280, Cancel/backdrop, reset on reopen; `session`: exact wire messages for useItem/respondItem, not sent when disconnected/not synced; `HomeView`: wallet row + Shop opens sheet + Buy calls onBuyItem; `LobbyView`: pending cards render buyer buttons only for buyer and call `onRespondItem(id,true/false)`, non-buyer has no buttons, extra-cards hint shows `Starts next round with 14 cards`, Shop/Use flow calls `onUseItem(itemId,targetId,prompt)`, `points` display; connected LobbyScreen integration with fake socket + wallet: useItem sends wire message & decrements inventory; respondItem done/not done sends; buy deducts points. Update existing Home/Lobby/dark test fixtures for new required props/functions.
- [ ] Steps: tests first, implement, `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`, run `expo export` optional here (final task runs it), commit `[FEAT] Add shop, item use flow, and lobby item cards`.

---

### Task 7: Mobile — play/draw card animations & sliding turn highlight

**Files:** Create `src/game/animation.ts`, `src/game/animation.test.ts`; modify `src/screens/GameScreen.tsx`, `src/components/TableCenter.tsx`, `src/components/Hand.tsx`, `src/components/Seat.tsx`, `src/components/CardView.tsx` only if a non-breaking prop is needed (prefer not); update tests only if existing assertions are affected (keep behavior/copy/labels).

**Interfaces / behavior:**
- `src/game/animation.ts`:
  ```ts
  export interface Point { x: number; y: number }
  export interface Rect { x: number; y: number; width: number; height: number }
  export const PLAY_FLIGHT_MS = 280;
  export const DRAW_FLIGHT_MS = 240;
  export const HIGHLIGHT_SLIDE_MS = 220;
  export interface PlayEventInfo { playerId: string; card: Card }
  export function findPlayEvent(events: readonly PublicEvent[]): PlayEventInfo | null; // last cardPlayed/cardStacked event (uses event.card, playerId)
  export interface DrawEventInfo { playerId: string; count: number }
  export function findDrawEvent(events: readonly PublicEvent[]): DrawEventInfo | null; // last cardsDrawn ({playerId,count}) or penaltyAccepted ({playerId,count})
  export function arcPoint(from: Point, to: Point, progress: number, arcHeight?: number): Point; // p in [0,1]; x linear, y = from.y+(to.y-from.y)*p - arcHeight*4*p*(1-p), default arcHeight 36
  ```
  Tests: findPlayEvent returns last play (including cardPlayed jumpIn/stacked), null when none/non-play events; findDrawEvent handles cardsDrawn public shape (`{type:'cardsDrawn', playerId, count}`) and penaltyAccepted, returns last; arcPoint( from,to,0/0.5/1 ) exact values (`p=0` → from, `p=1` → to, midpoint y minus arcHeight with default). 
- **GameScreen measurement + overlays (Reanimated, skipped when `useReducedMotion()`):**
  - Ref/measure support: root container ref measured in window coords; TableCenter accepts optional callbacks `onDiscardRect?(rect: Rect | null)`, `onDrawPileRect?(rect: Rect | null)` reported from `measureInWindow` on layout (null on unmount); Hand accepts optional `onCardPlayStart?(cardId: string, rect: Rect | null)` called in the same handler that emits a `playCard` command (measures the pressed card via `measureInWindow`, guarded); Seat container in GameScreen tracked per player id (`seatRects` via refs/`onLayout` + `measureInWindow`).
  - **Play flight:** maintain last handled `eventKey`; when a new frame's `events` yield `findPlayEvent` (and not already handled), determine origin: if `event.playerId === view.you.id` use the captured tapped-card rect (clear it) else the player's measured seat rect; destination = discard rect center; spawn overlay `PlayFlight` (absolute, `pointerEvents="none"`, testID `play-flight`) rendering `CardView card={card} size="discard"` (or hand scaled by 1.1875) animated via shared value progress 0→1 `withTiming(PLAY_FLIGHT_MS, easing)` using `arcPoint` (translateX/translateY from origin to destination in root-relative coords) + rotate interpolate to `-4deg` + scale; on finish clear. Fallback when rects unavailable: skip flight (instant). Existing `CardFlight` draw animation: refine to use measured draw-pile origin and destination (hand center / seat rect by `event.playerId`) with `findDrawEvent`; clear on cancel/unmount/reduced flip; keep `CardBack size="mini"` faces (public info).
  - **Turn highlight:** `Seat` gains optional `showHighlight?: boolean` (default true) to suppress its inline highlight; GameScreen renders a single `TurnHighlight` overlay behind seats positioned at `seatRects[game.currentPlayerId]` (fallback: known slot coordinates if unmeasured), animating translate/opacity between rects with `withTiming(HIGHLIGHT_SLIDE_MS)`; first mount positions without animation; hidden when reduced motion still renders static position; Seat's `isCurrent` continues to drive labels/on-yellow text styling.
  - Preserve all existing behavior/tests: overlays never block touches, all timers/animations cleanup on unmount/state change, reduced motion path does no flights/highlight animation, no changes to pinned copy/labels/testIDs.
- [ ] Steps: write `animation.test.ts` first (RED), then implement helpers + components; run `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck && pnpm --filter @uno/mobile exec expo export --platform android --output-dir /tmp/uno-mobile-export`; existing 400+ tests green; commit `[FEAT] Add card play, draw, and turn-highlight animations`.
- [ ] Manual/Pixel verification happens in Task 8 controller follow-up.

---

### Task 8: Docs + final verification

**Files:** Modify `apps/mobile/README.md` (add **Points, shop & items** section: local wallet from round wins, Truth 200 / Dare 700, free-text prompt, lobby-only use on another player, buyer Done/Didn’t do it, refusal → −100 points + 14 cards next round, floor 0, trust model, no account; update Rules section removing 7-0 & First-to-500, 8 switches, single-round only; mention card play animations/animation behavior); clean up any stale references.

- [ ] **Step 1:** Update README accurately; grep `apps/mobile` docs for `7-0`, `First to 500`, `to500`, `RoundResult`, `SwapTarget` to remove stale user-facing claims (keep dormant engine/server references only where appropriate).
- [ ] **Step 2: Full verification:** `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`; `pnpm -r test && pnpm -r typecheck` (engine, protocol, server, mobile all green); `pnpm --filter @uno/mobile exec expo export --platform android --output-dir /tmp/uno-mobile-export`; `git status --short` clean.
- [ ] **Step 3:** Commit `[DOCS] Document shop items, points, and animations`.
- [ ] **Controller follow-up (outside subagent tasks):** rebuild release APK with `EXPO_PUBLIC_SERVER_URL=https://uno-server.abderrahmene-uno.workers.dev`, copy to `~/Downloads`, install on Pixel 8a (when connected), and smoke: buy/use Truth & Dare in lobby with a second client, Done vs Didn't do it (−100 points toast/balance, 14-card start next round verified in game hand count), card-play/draw/turn-highlight animations, dark mode surfaces for new sheets.
