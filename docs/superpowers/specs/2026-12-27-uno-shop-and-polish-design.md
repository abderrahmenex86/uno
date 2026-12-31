# UNO Mobile — Shop Items, Points, Rules Simplification & Play Animations (amendment)

**Date:** 2026-12-27
**Status:** Approved 2026-12-27
**Amends:** `docs/superpowers/specs/2026-12-25-uno-mobile-app-design.md` (§5.3 rules, §5.4 lobby/game/menu, §6.6–6.7, §7.4–7.5 protocol/server, §7.6 mobile). Dark mode amendment (`2026-12-27-uno-dark-mode-design.md`) stays in force.

> **Amended 2026-12-31:** the shop catalog, wallet shape, item protocol and penalty resolution below were extended by `docs/superpowers/specs/2026-12-31-uno-more-shop-items-design.md` — six shop items, `seer`/`shield`/`boost` inventory keys plus `permanentSpecialBoost`, always-pending +2/+4 penalties with `useShield`, Seer private reveals, and one-game/permanent special boosts. Where this document differs, the 2026-12-31 spec and the shipped implementation take precedence; this document remains the 2026-12-27 record.

## 1. Intent

Make the game feel like a night with friends: winning rounds earns a local currency; players spend it on party prompts (**Truth**, **Dare**) they can assign to anyone in the lobby; refusing costs the target points and a heavier starting hand next round. At the same time simplify the app (drop 7-0 and First to 500) and make card play feel properly animated.

## 2. Rules simplification (app surface)

- **Drop 7-0 from the app.** No 7-0 toggle, no 7-swap target sheet, no 0 hand rotation. 7s and 0s are ordinary number cards. The engine, protocol and server keep dormant support (`sevenZero: false` always from the app); the app exposes **8 rule toggles** (Stack +2, Stack +4, Allow +4 on +2, Allow +2 on +4, Jump-in, Draw until playable, Wild Draw Four challenge, Call UNO) and their metadata/tests/UI/sheets are removed (`SwapTargetSheet` deleted; `handInteraction` drops the swap-target branch).
- **Drop First to 500 from the app.** Matches are always **single round** (`matchMode: 'single'`). The lobby has no match-length control and no scoring note; `rulesInPlay` lists enabled toggles only; `MatchResultSheet` shows the single-round winner/scores (`X wins!`, round points); `RoundResultSheet` and the `startNextRound` flow/UI are removed. Engine/server keep match-mode support dormant.
- `officialRulesPatch()` resets the visible toggles; `RulesConfig` keeps `sevenZero`/`matchMode` fields (always false / `'single'` from the app). If a legacy room ever sends `roundOver`, `GameScreen` renders without crashing (no result actions). Copy/labels/sheets otherwise unchanged.

## 3. Points (local wallet)

- **Earned:** official UNO points each time you win a round. When a room view shows a completed round with `roundResult.winnerId === view.you.id`, the local wallet gains `roundResult.roundPoints` (single-round win ≈ sum of opponents' remaining cards). No points for aborted rounds.
- **Where stored:** device-local AsyncStorage key `uno.wallet` (no accounts, no server wallet). Shape:
  ```ts
  { points: number; inventory: Record<'truth' | 'dare', number>;
    creditedRounds: string[]; appliedPenaltyIds: string[] }
  ```
  `creditedRounds` keys use the server match id, `${roomCode}:${matchId}:${round}`, so every completed win — including rematches and new games in the same room — is credited once across reconnects/replays (code-reuse collision negligible). When a legacy view omits `matchId`, the key falls back to `${roomCode}:${round}`. `appliedPenaltyIds` make wallet penalties idempotent across reconnects. Storage failures are swallowed (in-memory state still works); missing/corrupt data starts at `{ points: 0, inventory: { truth: 0, dare: 0 }, ... }`.
- **Never negative:** purchases require `points >= price`; penalties subtract `Math.max(0, points - amount)`. UI shows points on Home and in the lobby/shop.
- **Trust model:** balances/inventory live on the buyer's phone and are not verified by the server (friends-only, no anti-abuse).

## 4. Shop & items (v1: Truth and Dare only)

Catalog (client constants):
| id | name | price | buyer prompt |
|---|---|---|---|
| `truth` | Truth | 200 | free text (any question) |
| `dare` | Dare | 700 | free text (any challenge) |

- Buying from the shop deducts points, adds 1 to inventory. Shop sheet accessible from **Home** (wallet + Shop button; browse/buy only) and from **Lobby** (wallet/Shop action; buy + **Use** owned items). Other ideas (Pick Your Poison, Group truths, nickname, seat swap, cosmetics) are deferred; catalog stays extensible.
- **Use flow:** buyer buys an item, then in the **lobby** starts a use: pick any **other seated player** as target and type the prompt (plain text, trimmed, 1–280 chars; no content filter). Client sends `useItem`; the item is consumed from local inventory.
- **Lobby item card:** every pending item appears in the lobby list for all players: `{buyer} → {target} · Truth/Dare: {prompt}`. The buyer sees two actions: **Done** and **Didn't do it** (buyer confirms the outcome — trust-based; target has no button). Others/target just read the prompt.
- **Done:** pending item is removed; no penalty.
- **Didn't do it:** pending item is removed; the target gets **−100 points** (floor 0, applied on the target's device, idempotently via penalty id) and **starts the next round with 14 cards instead of 7** (+7 extra cards; multiple refusals stack +7 each up to the deck safety budget — engine rejects matches whose extra cards would leave fewer than five cards before the initial flip, and the server caps added extras accordingly while the −100 points penalty still applies). Starting the game consumes/reset the extra-card flags; unresolved pending items are dropped without penalty when the host starts the game (no blocking).
- Pending items involving a player who leaves/is removed are dropped; leaving/removal forfeits that seat's pending extra-card penalty.

## 5. In-room item flow — protocol, engine, server

**Protocol (`@uno/protocol`)**
- Client → server additions (zod `.strict()`):
  - `{ t: 'useItem', itemId: 'truth' | 'dare', targetId: string, prompt: string /* trimmed 1–280 */ }`
  - `{ t: 'respondItem', pendingItemId: string, done: boolean }`
- Constants: `ITEM_IDS = ['truth', 'dare']`, `ITEM_PROMPT_MAX_LENGTH = 280`, `ITEM_REFUSAL_POINTS = 100`, `ITEM_REFUSAL_EXTRA_CARDS = 7`.
- `RoomView` additions:
  - `matchId?: string` (server sends it while a match exists; optional for backward-compatible fixtures and legacy rooms/servers; used as the wallet credit key).
  - `pendingItems: PendingItemInfo[]` = `{ id, itemId, buyerId, targetId, prompt }[]` (lobby items; visible to all in the room).
  - `walletPenalties: WalletPenaltyInfo[]` = `{ id, playerId, points }[]` (`points` negative, e.g. `-100`; each id applied once on the matching player's device).
  - `RoomPlayerInfo.nextRoundExtraCards: number` (`0` normally; `7` after one refusal; shown in lobby as a hint e.g. “starts next round with 14 cards”).

**Engine (`@uno/engine`)**
- `CreateMatchInput` gains optional `extraCardsByPlayer?: Record<string, number>`. `dealRound` deals the normal 7 to each player, then deals `extraCardsByPlayer[id]` additional cards to those players (seat order, from the draw pile via the existing reshuffling `takeCards`), then flips the initial card and applies initial-card rules as usual. Negative/unknown ids are rejected (throw); extra counts stack; the total extras must leave at least five cards before the initial flip (capacity guard — throw `Extra cards exceed available deck capacity` otherwise; the flip loop also throws if no non-wild4 card exists), so all 108-card invariants hold and the wild4 initial-flip loop always terminates. `startNextRound` keeps its signature (no extra cards).

**Server (`@uno/server`)**
- Room snapshot additions: `pendingItems: PendingItem[]`, `walletPenalties: WalletPenalty[]`, seat `nextRoundExtraCards: number`, and `matchId: string | null` (legacy snapshots default to `null` without minting a new id; `startGame` and `rematch` assign a fresh UUID, `startNextRound` keeps it, and `backToLobby` clears it; the view includes `matchId` only while non-null).
- `useItem`: requires lobby phase (`wrong_phase` otherwise), target seated (`unknown_player`) and not the sender (`illegal_action` “Choose another player”); creates a pending item with a unique id; seq++, persist, broadcast `state` (no engine events). Server does not verify wallet/inventory (trust).
- `respondItem`: requires lobby phase; pending item must exist (`illegal_action` if missing) and be answered by its buyer (`illegal_action` otherwise); removes it; if `done === false`, adds `ITEM_REFUSAL_EXTRA_CARDS` to the target seat's `nextRoundExtraCards` and appends a `WalletPenalty { id, playerId: targetId, points: -ITEM_REFUSAL_POINTS }`; seq++, persist, broadcast.
- `startGame`: passes a map of seats with `nextRoundExtraCards > 0` to `createMatch(...)` as `extraCardsByPlayer`; clears those seat flags and clears `pendingItems`; seq++, persist, broadcast.
- `removePlayer` / `leaveRoom`: drops pending items involving the removed seat; `backToLobby`/match phases leave `walletPenalties` intact; `pendingItems` stay empty outside lobby.

## 6. Mobile behavior & UI

- **Wallet store** (`src/store/wallet.ts`) + storage (`src/storage/wallet.ts`) with `addPoints`, `spend(price)`, `addItem`, `consumeItem`, `applyPenalty(id, points)` (idempotent, floor 0), `creditRound(key, points)` (keyed dedupe), `hydrate`. Session message handling (joining/state frames) performs wallet side effects: credit when a completed `roundResult` names the local player as winner; apply unseen `walletPenalties` addressed to `view.you.id`; runs even when the wallet is already hydrated (defaults/system-like dependency wiring, tested).
- **Shop**: `ShopSheet` (catalog with name/description/price, points balance, Buy buttons disabled when unaffordable; owned counts) and `UseItemSheet` (target picker of other seated players + prompt `TextInput`, max length 280, Send disabled until valid; accessible, Paper & Ink themed, dark-mode compatible). Home adds a wallet/Shop row; Lobby adds a Shop/Items action and shows pending item cards with buyer `Done` / `Didn't do it` buttons plus a “14 cards next round” hint on penalized seats. Theme tokens (`useTheme`) apply throughout.
- **Wallet penalty feedback:** target sees a toast/banner when a penalty is applied (e.g. “Refused dare — −100 points, 14 cards next round”).
- Copy: item names `Truth`/`Dare`, buttons `Done` / `Didn't do it`, prompt placeholder copy.

## 7. Play animations

Make card movement read clearly on device (design §5.4), respecting reduced motion (instant when enabled):
- **Play-card flight:** when a `cardPlayed` event arrives, fly a copy of the played card from its origin to the discard pile with a slight arc, rotation and scale settling at the pile’s −4° tilt; self plays start at the tapped hand card, opponent plays start at their seat. The discard pile’s top card swaps in when the flight lands; the hand/card count updates in step.
- **Draw/penalty flight:** cards fly from the draw pile to the acting player’s hand/seat in sequence for `cardsDrawn`/`penaltyAccepted` (existing mini flight refined to measured/known positions, public info only).
- **Turn highlight slides** between seat slots (using the fixed slot coordinates for 2/3/4 players) instead of popping; first mount renders without animation.
- Keep existing UNO sticker pop, catch shake, direction flip, sheet slide-ups, result stagger, and Hand reflow (`LinearTransition`); polish card selection/play transitions and hand reflow so removals don’t jump.
- Implement geometry/event helpers as pure functions where possible (`src/game/animation.ts`) with unit tests; device verification on the Pixel (release APK) since Jest mocks Reanimated.

## 8. Testing & verification

- Engine: extra starting cards (values, reshuffle, invariants, unknown/negative ids) + existing 239+ tests.
- Protocol: schemas/types/constants for `useItem`/`respondItem`, new `RoomView` fields.
- Server: item validation (`wrong_phase` outside lobby, self target, unknown target, missing pending, non-buyer response), refusal effects (seat `nextRoundExtraCards`, appended wallet penalty), `done` path, `startGame` extra cards in engine state + cleared flags/pending, pending cleanup on leave/remove, state persistence across DO eviction, privacy unchanged; existing 75+ tests.
- Mobile: wallet/store/storage tests (credit once per round, floor 0, idempotent penalties, buy/consume, storage failures), rules simplification tests (8 toggles, no 7-0/to500 UI, hand 7 plays directly, single-round result sheet, `SwapTargetSheet`/`RoundResultSheet` gone), shop/use/respond flow tests with fake socket (wire messages, inventory decrement, pending cards, buyer Done/Didn’t do it, target wallet penalty + hint), animation helper tests; all existing suites updated and green; `pnpm -r test`, `pnpm -r typecheck`, `expo export`.
- Device smoke on Pixel 8a (release APK against deployed Worker): buy/use Truth and Dare in lobby with a second client, refusal penalty (−100 points + 14-card next round), play-card animation, dark mode still intact.

## 9. Non-goals / deferred

- Other shop items from the brainstorm (Pick Your Poison, Group truth/dare, temporary names, seat swap, cosmetics) — deferred; catalog structured for later additions.
- Server-verified wallets/accounts, anti-cheat, content moderation for buyer-written prompts.
- Removing 7-0 / First-to-500 from `@uno/engine`/`@uno/server` internals (kept dormant), re-adding multi-round matches.
