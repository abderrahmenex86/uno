# More Shop Items Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Seer, Shield, one-game Special Boost, and Permanent Boost shop items with server-authoritative engine/server behavior and confirmation-based local inventory consumption.

**Architecture:** Engine owns boosted deck creation, always-pending penalties, and `useShield`; protocol adds item IDs and messages; server owns seat boost flags and private Seer responses; mobile wallet stores local inventory/permanent flag and consumes new items only after server confirmation. Existing Truth/Dare flow stays lobby-only.

**Tech Stack:** TypeScript monorepo, pnpm, Vitest (engine/protocol/server), Jest + React Native Testing Library (mobile), Cloudflare Workers/Durable Objects, Expo/React Native 0.88, React Native Reanimated.

**Spec:** `docs/superpowers/specs/2026-12-31-uno-more-shop-items-design.md`

## Global Constraints

- Wallet is local/trust-style: server never verifies inventory, prices, or balances.
- New items consume only after server confirmation; Truth/Dare keep consume-on-send.
- Seer cards are sent only to the requesting player; other clients must never receive them.
- Special Boost deck: 48 specials / 108 cards (60 numbers, 36 action cards, 12 wilds), exactly 50% more special probability; includes wild/wild4; table-wide.
- Shield cancels any pending draw penalty (single +2/+4 or stacked total), leaves top card/color unchanged, and gives the shielded responder their normal turn.
- All non-winning +2/+4 plays create a pending penalty; Take +N is always available; Training bots still accept automatically.
- Permanent boost is reported synchronously via `join` and updated via `wallet`; one-game boosts do not survive `startGame`; permanent survives rematches/lobby returns.
- No Seer/Shield/boost activation in Training; existing dark mode/theme tokens and accessibility roles/labels maintained.
- Semantic commits under 60 chars; feature branch only; never push main without explicit release flow.

## Review Focus

- Simultaneous Special Boost activations: exactly one consumes; loser gets no consumption.
- Seer privacy: non-requesters' raw WebSocket frames never contain opponent card IDs from a seer response.
- Permanent Boost visibility: join message carries hydrated flag; host's latest permanent purchase is reported before start/rematch.
- Always-pending penalty interactions: 2P/4P stack chains, challengeable +4, UNO window closure, offline wait, Training bot auto-accept.
- Boosted deck invariants: unique IDs, 108 cards, wild4 initial-flip/reshuffle safety, startNextRound retains boost.

---

### Task 1: Engine boosted deck

**Files:**
- Modify: `packages/engine/src/deck.ts`, `packages/engine/src/setup.ts`, `packages/engine/src/types.ts`
- Test: `packages/engine/test/deck.test.ts`, `packages/engine/test/setup.test.ts`

**Interfaces:**
- Produces: `createDeck(options?: { specialBoost?: boolean }): Card[]`
- Produces: `CreateMatchInput.specialBoost?: boolean`; `GameState.specialBoost?: boolean`
- Produces: boosted `createMatch`/`startNextRound` behavior.

- [ ] **Step 1: Write failing tests**
  - `createDeck({ specialBoost: true })`: length 108, unique IDs, 60 number cards (no 8/9), 36 colored action cards (`skip`/`reverse`/`draw2` copy `c` per color), 6 `wild` + 6 `wild4` (ids `wild:5/6`, `wild4:5/6`), total 48 non-number cards.
  - Default `createDeck()` remains 108 / 32 specials / 76 numbers.
  - `createMatch({ ..., specialBoost: true })` sets `state.specialBoost === true`; default omits/false; `startNextRound(statesWithBoost, seed)` keeps boosted composition; unboosted next round stays standard.
- [ ] **Step 2: Run tests to verify failure** (`pnpm --filter @uno/engine exec vitest run test/deck.test.ts test/setup.test.ts`).
- [ ] **Step 3: Implement**
  - In `createDeck`, when `specialBoost` is true: build numbers 0–7 only (remove 8/9 copies), add copy `c` for each color/action kind, add wild numbers 5 and 6; return standard deck unchanged otherwise.
  - Add optional `specialBoost` to `CreateMatchInput`/`GameState`; `createMatch` calls `createDeck({ specialBoost: input.specialBoost === true })` and includes `specialBoost: true` only when true. `startNextRound` uses `createDeck({ specialBoost: state.specialBoost === true })`.
- [ ] **Step 4: Run tests and engine full suite** (`pnpm --filter @uno/engine test`).
- [ ] **Step 5: Commit** `[FEAT] Add boosted special-card deck`.

### Task 2: Engine always-pending penalties and Shield

**Files:**
- Modify: `packages/engine/src/types.ts`, `packages/engine/src/reduce.ts`
- Test: `packages/engine/test/challenge.test.ts`, `packages/engine/test/stacking.test.ts`, `packages/engine/test/action-cards.test.ts`, `packages/engine/test/view.test.ts`, `packages/engine/test/autoplay.test.ts`, `packages/engine/test/simulation.test.ts`, `packages/engine/test/shield.test.ts` (new)

**Interfaces:**
- Produces: `Action` variant `{ type: 'useShield' }`
- Produces: `EngineEvent` variant `{ type: 'shieldUsed'; playerId: string; count: number; topKind: 'draw2' | 'wild4' }`
- Produces: every non-winning `draw2`/`wild4` play and stack creates `pending` for responder instead of auto-accepting.

- [ ] **Step 1: Write failing tests in `packages/engine/test/shield.test.ts` and update existing auto-accept expectations**
  - +2 with no stacking/challenge: pending `{kind:'penalty', responderId, count:2, topKind:'draw2'}`; `acceptPenalty` still draws/skips; `useShield` clears pending, leaves hands/draw pile/activeColor/top unchanged, current stays responder, `turn` reset, emits `shieldUsed {count:2, topKind:'draw2'}`, closes open unoWindow/jump-in flags.
  - Stacked +2+2+4: final responder `useShield` cancels count 8; actor then can play/draw normally.
  - Challengeable fresh +4: `useShield` cancels +4 without drawing/challenge.
  - Invalid `useShield`: no pending, chooseColor pending, or wrong actor → `{ok:false}` (`not_pending`/`not_your_turn`) and state unchanged.
  - Stack final responder without stack card now gets pending instead of auto-accept; `autoPlayActions` still returns `acceptPenalty`; simulation completes.
- [ ] **Step 2: Run targeted tests to verify failure** (`pnpm --filter @uno/engine exec vitest run test/shield.test.ts test/challenge.test.ts test/stacking.test.ts`).
- [ ] **Step 3: Implement**
  - `playCard` non-winning `draw2`/`wild4`: always create pending penalty (challenge metadata only for fresh challengeable wild4), emit `penaltyCreated`, set `currentPlayerId` to responder, reset turn, emit `turnChanged`.
  - Stack branch: always create pending for new responder (with `challengeable: false`), no auto `applyPenaltyAccept`; remove unused `hasStackableCard` if no longer referenced.
  - Add `useShield` reducer case: validate penalty pending/responder, `beginAction`, `draft.pending=null`, `draft.currentPlayerId=actorId`, `draft.turn=resetTurn()`, emit `shieldUsed`.
  - Update existing engine tests expecting auto-accept to assert pending then call `acceptPenalty` (or bot flow), preserving outcome expectations.
- [ ] **Step 4: Run full engine suite** (`pnpm --filter @uno/engine test`).
- [ ] **Step 5: Commit** `[FEAT] Add shield and pending penalties`.

### Task 3: Protocol constants, messages, and views

**Files:**
- Modify: `packages/protocol/src/constants.ts`, `packages/protocol/src/client.ts`, `packages/protocol/src/views.ts`
- Test: `packages/protocol/test/client.test.ts`

**Interfaces:**
- Produces constants: `ITEM_IDS = ['truth','dare','seer','shield','boost'] as const`; `ItemId`; `SOCIAL_ITEM_IDS = ['truth','dare'] as const`; `SocialItemId`; `PERMANENT_BOOST_ID = 'permanent_boost' as const`; `SHOP_ITEM_IDS = [...ITEM_IDS, PERMANENT_BOOST_ID] as const`; `ShopItemId`.
- Produces client messages: `join` optional `permanentSpecialBoost?: boolean`; `useItem.itemId` enum `SOCIAL_ITEM_IDS`; `{ t:'useSeer' }`; `{ t:'activateBoost' }`; `wallet` optional `permanentSpecialBoost?: boolean`; action schema includes `{ type:'useShield' }`.
- Produces server message: `SeerPlayerHand { playerId: string; name: string; cards: Card[] }`; `{ t:'seer'; players: SeerPlayerHand[] }`.
- Produces `RoomPlayerInfo.specialBoost?: boolean`, `permanentSpecialBoost?: boolean`.

- [ ] **Step 1: Write failing protocol tests**: parse valid new messages/actions/flags; reject `useItem` with `seer`/`shield`/`boost`/unknown; reject non-boolean permanent flag; reject unknown extra fields; verify constants/order/prices not in protocol.
- [ ] **Step 2: Run tests to verify failure** (`pnpm --filter @uno/protocol test`).
- [ ] **Step 3: Implement constants/types/schemas** exactly above (strict zod; `ServerMessage` union includes seer).
- [ ] **Step 4: Run protocol tests + typecheck** (`pnpm --filter @uno/protocol test && pnpm --filter @uno/protocol typecheck`).
- [ ] **Step 5: Commit** `[FEAT] Extend protocol for new shop items`.

### Task 4: Server boost flags, activation, and validation

**Files:**
- Modify: `apps/server/src/room-state.ts`, `apps/server/src/views.ts`, `apps/server/src/room-do.ts`
- Test: `apps/server/test/items.test.ts` (new), update existing server tests/fixtures for new `SeatState` fields and pending penalties.

**Interfaces:**
- Consumes protocol messages/fields from Task 3 and engine Shield/boost behavior.
- Produces seat fields `specialBoost: boolean`, `permanentSpecialBoost: boolean` (defaults false, normalize on load), view fields always sent.

- [ ] **Step 1: Write failing server tests (`apps/server/test/items.test.ts`)**
  - create/join with `permanentSpecialBoost:true` sets seat flag/view; rejoin with flag updates; legacy join without flag defaults false.
  - `wallet` with permanent flag change updates seat + broadcasts seq; unchanged no seq bump.
  - `activateBoost`: host/guest in lobby sets own `specialBoost` true, seq++; rejected in playing; rejected when any seat permanent or specialBoost active.
  - `startGame`: passes boost to engine (total special cards across hands+draw+discard = 48 if any seat boosted; 32 otherwise) and clears one-game `specialBoost` while retaining permanent.
  - `rematch`: permanent seat yields boosted deck; one-game boost not carried.
  - `backToLobby`: permanent flag remains shown, one-game cleared.
- [ ] **Step 2: Run targeted tests to verify failure** (`pnpm --filter @uno/server exec vitest run test/items.test.ts`).
- [ ] **Step 3: Implement**
  - Add seat fields/defaults + normalization; update `buildRoomView` player fields.
  - Apply join permanent flag on create/new join/rejoin; update wallet handler; add `activateBoost` case with lobby/active-boost validation; update startGame/rematch createMatch inputs and clear one-game flags.
  - Update affected server tests from always-pending rules.
- [ ] **Step 4: Run server tests** (`pnpm --filter @uno/server test`).
- [ ] **Step 5: Commit** `[FEAT] Add server support for special boosts`.

### Task 5: Server Seer private reveal and Shield/Wallet flow

**Files:**
- Modify: `apps/server/src/room-do.ts`
- Test: `apps/server/test/items.test.ts`, `apps/server/test/helpers.ts`, other affected server flow tests.

**Interfaces:**
- Consumes `useSeer` client message, `seer` server message, `useShield` engine action.
- Produces private Seer delivery only to requesting socket; Shield broadcast event via normal action flow.

- [ ] **Step 1: Write failing tests**
  - `useSeer` during playing sends `{t:'seer', players:[{playerId,name,cards}]}` with every other player's current hand card IDs/names only to requester; others receive no `seer` message; their raw frames never contain requester-observed opponent card IDs from that response; seq/engine state unchanged.
  - `useSeer` in lobby / non-playing rejected `wrong_phase`.
  - `action {type:'useShield'}` accepted only from pending penalty responder (send +2 then shield): broadcast `shieldUsed`, pending null, no draws; non-responder rejected.
  - 3-4 player Seer returns all opponents except requester.
- [ ] **Step 2: Run tests to verify failure** (`pnpm --filter @uno/server exec vitest run test/items.test.ts`).
- [ ] **Step 3: Implement `useSeer` handler** (phase/engine guard, clone current hands excluding requester, `this.send(ws, { t:'seer', players })`, persist touch without seq/broadcast); Shield flows through existing `action` handler; update helpers privacy assertions carefully for intentional Seer-private test.
- [ ] **Step 4: Run full server suite** (`pnpm --filter @uno/server test`).
- [ ] **Step 5: Commit** `[FEAT] Add private seer reveal to server`.

### Task 6: Mobile wallet, storage, shop catalog

**Files:**
- Modify: `apps/mobile/src/storage/wallet.ts`, `apps/mobile/src/store/wallet.ts`, `apps/mobile/src/game/shop.ts`
- Test: `apps/mobile/src/storage/wallet.test.ts`, `apps/mobile/src/store/wallet.test.ts`, `apps/mobile/src/game/shop.test.ts`

**Interfaces:**
- Produces `WalletData.permanentSpecialBoost: boolean` and inventory keys for all `ItemId`s (truth/dare/seer/shield/boost).
- Produces `ShopItemDef { id: ShopItemId; name; description; price; kind: 'social'|'ingame'|'boost'|'permanent' }`.
- Produces `buyItem(itemId: ShopItemId): boolean`, `consumeItem(itemId: ItemId): boolean`; permanent sets flag and refuses repurchase.

- [ ] **Step 1: Write failing tests**
  - Empty wallet has all 5 inventory keys 0 + permanent false; parse legacy wallet without new keys defaults safely; persist round-trips permanent flag/inventory.
  - Buy seer 150, shield 200, boost 250 deduct/add; insufficient fails; permanent 1500 sets flag and second buy fails; consume decrements only owned.
  - Catalog exact 6 entries names/prices/kinds/descriptions; `shopItem('seer')`, `shopItem('permanent_boost')`.
- [ ] **Step 2: Run tests to verify failure** (`pnpm --filter @uno/mobile exec jest src/storage/wallet.test.ts src/store/wallet.test.ts src/game/shop.test.ts --runInBand`).
- [ ] **Step 3: Implement storage parse/persist, wallet actions, catalog**.
- [ ] **Step 4: Run targeted tests**.
- [ ] **Step 5: Commit** `[FEAT] Add new shop items to wallet catalog`.

### Task 7: Mobile session protocol, confirmation consumption, Seer state

**Files:**
- Modify: `apps/mobile/src/store/session.ts`, `apps/mobile/src/components/WalletReporter.tsx`
- Test: `apps/mobile/src/store/session.test.ts`, `apps/mobile/src/components/WalletReporter.test.tsx`, plus affected session tests expecting `startGame`/`rematch`/join payloads.

**Interfaces:**
- Produces `reportWallet(points: number, permanentSpecialBoost: boolean): boolean`; WalletReporter reports both.
- Produces `useSeer(): boolean`, `activateBoost(): boolean`, `dismissSeerReveal(): void`, `seerReveal: SeerPlayerHand[] | null`.
- Join message includes wallet `permanentSpecialBoost`; startGame/rematch send wallet snapshot frame immediately before command.
- Confirmation consumption uses wallet store: `seer` message → consume `seer`; state event `shieldUsed` for self → consume `shield`; accepted own `specialBoost` state after pending activation → consume `boost`; errors clear pending boost.

- [ ] **Step 1: Write failing tests** for all above (join payload, wallet reporter re-report on flag change, startGame/rematch wallet frame ordering, useSeer/activateBoost send when synced and false when closed, seer message sets cloned seerReveal + consumes seer + resets on dismiss/leave/phase exit, shieldUsed event consumes one shield only, boost rejected/error consumes nothing, boost accepted consumes once).
- [ ] **Step 2: Run failing tests** (`pnpm --filter @uno/mobile exec jest src/store/session.test.ts src/components/WalletReporter.test.tsx --runInBand`).
- [ ] **Step 3: Implement session/WalletReporter changes**, resetting `seerReveal` everywhere room state resets and keeping existing reveal logic.
- [ ] **Step 4: Run targeted tests**.
- [ ] **Step 5: Commit** `[FEAT] Wire new shop items into session`.

### Task 8: Mobile shop/lobby boost UI

**Files:**
- Modify: `apps/mobile/src/components/sheets/ShopSheet.tsx`, `apps/mobile/src/screens/HomeScreen.tsx`, `apps/mobile/src/screens/LobbyScreen.tsx`
- Test: `apps/mobile/src/components/sheets/ShopSheet.test.tsx`, `apps/mobile/src/screens/HomeScreen.test.tsx`, `apps/mobile/src/screens/LobbyScreen.test.tsx`, theme tests.

**Interfaces:**
- `ShopSheet` receives `permanentSpecialBoost: boolean`, `tableBoosted: boolean`; renders all 6 items, owned/active states; Use rules: truth/dare social lobby; boost lobby when not tableBoosted/permanent; no Use for Seer/Shield/Permanent.
- Lobby `onUse` for `boost` calls `store.activateBoost()` (no local consume); Home passes permanent flag.

- [ ] **Step 1: Write failing UI tests**: all 6 item cards/prices/descriptions; permanent owned disables Buy; boost Use hidden/disabled when table boosted or permanent; Seer/Shield no Use; Lobby boost Use sends activateBoost and does not immediately consume; Home buys new items; existing Truth/Dare behavior unchanged.
- [ ] **Step 2: Run failing tests** (`pnpm --filter @uno/mobile exec jest src/components/sheets/ShopSheet.test.tsx src/screens/HomeScreen.test.tsx src/screens/LobbyScreen.test.tsx --runInBand`).
- [ ] **Step 3: Implement ShopSheet/Home/Lobby changes** with existing theme tokens/labels.
- [ ] **Step 4: Run targeted tests**.
- [ ] **Step 5: Commit** `[FEAT] Add new item states to shop UI`.

### Task 9: Mobile in-game Seer/Shield UI

**Files:**
- Modify: `apps/mobile/src/components/PenaltyTray.tsx`, `apps/mobile/src/components/sheets/MenuSheet.tsx`, `apps/mobile/src/screens/GameScreen.tsx`
- Create: `apps/mobile/src/components/sheets/SeerRevealModal.tsx`, `apps/mobile/src/components/sheets/SeerRevealModal.test.tsx`
- Test: `apps/mobile/src/components/GameHud.test.tsx`, `apps/mobile/src/screens/GameScreen.test.tsx`, `apps/mobile/src/theme/dark-mode-game.test.tsx`

**Interfaces:**
- `PenaltyTray` props add `shieldCount: number`, `onShield(): void`; renders `Shield (n)` / accessibility `Use Shield` only when >0 and disabled-aware.
- `MenuSheet` props add `seerCount: number`, `onUseSeer(): void`; renders Items section while playing/online with `Use Seer (n)`.
- `SeerRevealModal({ players: SeerPlayerHand[] | null; onClose(): void })` displays opponent names + cards; GameScreen renders it from session `seerReveal` and wires Shield action (`useShield`) and Seer request (`useSeer`).

- [ ] **Step 1: Write failing UI tests**
  - PenaltyTray: Shield button absent at 0, present with count, calls onShield, disabled state.
  - MenuSheet: Seer Items section shown only with count>0/online playing, calls onUseSeer; hidden training.
  - SeerRevealModal: renders every opponent name and card label, closes, dark-theme/accessibility; null renders nothing.
  - GameScreen: penalty pending shows shield count; pressing Shield sends `useShield`; delivering `shieldUsed` consumes one shield; Use Seer closes menu, sends `useSeer`, private `seer` message consumes one and opens modal with opponent cards; no cards for non-requesters; training hides controls.
- [ ] **Step 2: Run failing tests** (`pnpm --filter @uno/mobile exec jest src/components/GameHud.test.tsx src/components/sheets/SeerRevealModal.test.tsx src/screens/GameScreen.test.tsx --runInBand`).
- [ ] **Step 3: Implement components/wiring** using existing PaperPanel/CardView/InkButton/theme tokens, ScrollView for multiple opponents, reduced motion guards.
- [ ] **Step 4: Run targeted tests**.
- [ ] **Step 5: Commit** `[FEAT] Add in-game seer and shield controls`.

### Task 10: Docs and full verification

**Files:**
- Modify: `apps/mobile/README.md`, `docs/superpowers/specs/2026-12-31-uno-more-shop-items-design.md` only if implementation clarifies something, `docs/superpowers/specs/2026-12-27-uno-shop-and-polish-design.md` cross-reference if needed.

- [ ] **Step 1: Update README** shop table/catalog, wallet shape, new item flows, pending penalty rule (`Take +N`), Training exclusions.
- [ ] **Step 2: Run fresh full verification**: `pnpm --filter @uno/engine test`, `pnpm --filter @uno/protocol test`, `pnpm --filter @uno/server test`, `pnpm --filter @uno/mobile test`, `pnpm -r typecheck`.
- [ ] **Step 3: Verify Android bundle/build** (release bundle with `EXPO_PUBLIC_SERVER_URL=https://uno-server.abderrahmene-uno.workers.dev`).
- [ ] **Step 4: Commit docs** `[DOCS] Document new shop items and rules`, merge local main, deploy Worker first, build/publish `v1.0.8` APK, install on Pixel if connected (assistant handles release steps).
