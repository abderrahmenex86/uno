# UNO Mobile — More Shop Items: Seer, Special Boost, Permanent Boost, Shield

**Date:** 2026-12-31
**Status:** Approved in conversation 2026-12-31
**Amends:** `docs/superpowers/specs/2026-12-27-uno-shop-and-polish-design.md` and
`docs/superpowers/specs/2026-12-25-uno-mobile-app-design.md` (shop catalog,
item protocol, penalty resolution, wallet shape).

## 1. Intent

Expand the shop from two party prompts (Truth, Dare) into gameplay items that
let players influence a match:

- **Seer (150 pts)** — single-use during a match to privately inspect every
  opponent's current hand.
- **Shield (200 pts)** — single-use during a match to discard the pending draw
  penalty (including an accumulated +2/+4 stack) aimed at you.
- **Special Boost (250 pts)** — one-game activation before a match that raises
  the proportion of special cards in that match's deck by 50%.
- **Permanent Boost (1500 pts)** — one-time upgrade that applies the same
  boosted deck to every future match you play.

Points, inventory and upgrades stay device-local and trust-based like the
existing wallet: the server does not verify ownership, prices or balances.

## 2. Goals

- Buy/use all six shop entries from the existing Shop flow without breaking
  Truth/Dare lobby prompts.
- Server-authoritative penalties, deck building and hidden-card privacy.
- Seer cards go only to the requesting player; other players never receive
  them or see a reveal.
- Shield works against single +2/+4 penalties and stacked penalties
  (+2, +2, +4 = +8).
- Boosted deck is exactly 50% more likely to yield a special card than the
  standard deck, includes black/wild cards, and is deterministic.
- Permanent boost survives app restarts and applies automatically to all
  future online matches (including rematches) without being consumed.
- Existing games/replays remain compatible; new wallet fields default safely.

## 3. Non-goals

- Server-verified inventory/anti-cheat. Trust model unchanged.
- Seer/Shield/Special Boost in offline Training mode. Training keeps the
  standard deck and hides in-game item controls.
- Stacking two boosts (permanent + one-game or multiple one-game boosts).
  A table is either boosted or not; boosting an already-boosted table is
  rejected so no one wastes an item.
- Revealing the draw pile or any future card order.
- Changing Truth/Dare mechanics or prices.

## 4. Approaches considered

1. **Chosen — Server-authoritative gameplay items with local trust wallet.**
   Engine handles Shield action, pending penalties and boosted deck creation;
   server handles Seer private reveal and boost flags; mobile handles
   wallet/shop/UI and consumes local inventory only when the server confirms
   the new item (private `seer` message, `shieldUsed` event for the local
   player, or the caller's own seat showing `specialBoost: true`; Truth/Dare
   keep consume-on-send; see §10).
2. **Client-only effects.** Rejected: the server owns the deck, penalties and
   hidden cards; a client-side Seer/deck boost would not affect multiplayer
   state and a client Shield could not cancel a server penalty.
3. **Server-verified inventory ledger.** Rejected for now: would require
   accounts or synced inventory and conflict with the existing local trust
   wallet; more complexity than requested.

## 5. Item catalog and wallet

Client catalog (`apps/mobile/src/game/shop.ts`) entries:

| id | name | price | kind | description (copy) |
|---|---|---|---|---|
| `truth` | Truth | 200 | social | existing |
| `dare` | Dare | 700 | social | existing |
| `seer` | Seer | 150 | ingame | See every opponent's current hand once during a match. |
| `shield` | Shield | 200 | ingame | Discard the pending draw penalty aimed at you once during a match. |
| `boost` | Special Boost | 250 | boost | 50% more special cards in the deck for one match. |
| `permanent_boost` | Permanent Boost | 1500 | permanent | Permanent 50% special-card boost in every match you play. |

- Protocol `ITEM_IDS` covers the five consumables:
  `['truth', 'dare', 'seer', 'shield', 'boost']` (`ItemId`). The permanent
  upgrade id is `PERMANENT_BOOST_ID = 'permanent_boost'`; shop ids are
  `ShopItemId = ItemId | typeof PERMANENT_BOOST_ID`.
- Social items use `SOCIAL_ITEM_IDS = ['truth', 'dare']` for lobby prompt
  validation (`useItem`).
- Wallet storage (`uno.wallet`) adds `permanentSpecialBoost: boolean`
  (default `false`) and inventory keys for `seer`, `shield`, `boost` along
  with existing `truth`, `dare` (missing keys default to 0). Parsing remains
  tolerant of old/corrupt data.
- `buyItem`: social/in-game/boost items deduct price and add 1 inventory;
  `permanent_boost` deducts 1500, sets `permanentSpecialBoost = true`, and
  cannot be bought again while true.
- Shop UI: existing Home/Lobby sheet lists all six. Consumables show
  `Owned: n`; permanent shows `Owned: Yes`/`No` and disables Buy when active.
  Use button rules:
  - Truth/Dare: Use in Lobby → existing `UseItemSheet`.
  - Special Boost: Use in Lobby only when `inventory.boost > 0`, not
    permanent, and the table has no active boost; sends
    `{ t: 'activateBoost' }` and consumes one boost only when a state frame
    shows the caller's own seat `specialBoost: true`; rejections consume
    nothing (confirmation-based consumption, see §10).
  - Seer/Shield: no Shop Use button; used from in-game controls.
  - Permanent: auto-active once bought; no Use button.

## 6. Shield and always-pending penalties

### 6.1 Pending penalties

Today a +2 (or a +4 with challenge off) resolves immediately when the
responder has no stackable card, and a stacked chain auto-accepts for a
responder without a stack card. That leaves no moment for Shield to be used.
New rule:

- Every non-winning +2 or +4 play creates a pending penalty for the responder,
  even when the responder has no stackable card and/or challenge is not
  available. `PenaltyTray` therefore always shows **Take +N**; it adds
  **Challenge** when challengeable and stack hint/card plays when stackable.
- A +2/+4 played as the last card still ends the round immediately and the
  next player draws the bonus cards during scoring (no pending, no Shield).
- Auto-resolve remains only for non-interactive policies that validate state
  (`autoPlayActions` picks `acceptPenalty` when a penalty pending); Training
  bots accept as before.
- `acceptPenalty` behavior is unchanged (draws count, responder skipped).
- `pending.challengeable`, `youAreResponder`, `stackableCardIds`, and hint
  calculations keep their current semantics.

### 6.2 `useShield` engine action

- Add `Action` variant `{ type: 'useShield' }`.
- Valid only when `state.pending?.kind === 'penalty'` and
  `pending.responderId === actorId`; otherwise fail with `not_pending` /
  `not_your_turn` without mutating state. Does not verify inventory (trust).
- Effect: `beginAction(draft)` (closes UNO window/jump-in/armed flag), clear
  `pending = null`, keep `currentPlayerId = actorId` (already the responder),
  reset `turn = { hasDrawn: false, drawnCardId: null }`; top card and
  `activeColor` stay unchanged; nobody draws.
- Emit `{ type: 'shieldUsed', playerId: actorId, count: pending.count,
  topKind: pending.topKind }`. No `cardsDrawn`/`penaltyAccepted`. Actor then
  takes a normal turn under the current top/color.
- Works for single penalties, stacked totals (e.g. +2+2+4 = +8), and a fresh
  challengeable +4.
- Server handles it through the existing `action` message; mobile consumes one
  Shield from local inventory only when a state frame carries `shieldUsed` for
  the local player (confirmation-based consumption, see §10).

## 7. Seer

- New client message `{ t: 'useSeer' }` (zod strict).
- Server handler: requires bound active seat, `room.phase === 'playing'` and
  `room.engine !== null`; otherwise reject `wrong_phase`. Builds
  `players: [{ playerId, name, cards: Card[] }]` for every engine player
  except the requester using each player's **current** hand (clone cards),
  and sends a private `{ t: 'seer', players }` message only to the requesting
  socket. No state mutation, no seq bump, no broadcast.
- Protocol adds `SeerPlayerHand`/`SeerMessage` to `ServerMessage` (no
  `revealedHand` style broadcast event).
- Mobile `session` handles `seer` messages by storing `seerReveal` (snapshot)
  and exposing `useSeer()`/`dismissSeerReveal()`. `seerReveal` clears on
  dismiss, leave/close/reset, and when the view leaves the playing phase.
- Game UI: during an online match, MenuSheet shows an **Items** section with
  `Use Seer (n)` when `inventory.seer > 0`; pressing closes the menu and sends
  `{ t: 'useSeer' }`. One Seer is consumed only when the private `seer` message
  arrives (rejections consume nothing), and that incoming message opens
  `SeerRevealModal`. The modal lists each
  opponent by name with their cards (existing CardView), is scrollable for
  3–4 players, has a Close/Continue button, and is themed/dark-mode/accessibility
  consistent. Only the requester can see it.
- Usable any time during the playing phase (on or off turn); snapshot is taken
  at request time. Opponents receive no notification or cards.
- Hidden in Training.

## 8. Special Boost and Permanent Boost

### 8.1 Deck definition ("50% more often")

Standard 108-card deck: 76 numbers, 24 colored action cards, 8 wilds
(32 specials = 29.63%). Boosted deck has **48 specials / 108 cards = 44.44%**
(exactly 1.5× the baseline special probability, while keeping 108 cards):

- Numbers: for each color keep 0–7 (1 zero + 2×7 = 15/color = 60 total);
  remove both copies of 8 and 9 in every color (−16 cards).
- Colored actions: add a third copy `c` of `skip`, `reverse`, `draw2` per
  color (3 copies × 3 kinds × 4 colors = 36 action cards, +12).
- Wilds: add `wild:5`, `wild:6`, `wild4:5`, `wild4:6` (6 each = 12 wilds, +4).
- Totals: 60 numbers + 36 actions + 12 wilds = 108; all ids unique; all
  special kinds (including black/wild cards) are boosted.
- Applies to the whole table: everyone draws from the same boosted deck.

Engine:

- `createDeck(options?: { specialBoost?: boolean })` (or boolean parameter)
  returns the standard or boosted composition deterministically.
- `CreateMatchInput` gains optional `specialBoost?: boolean`; when true,
  `createMatch` uses the boosted deck and stores `specialBoost: true` on
  `GameState` (field optional; omitted/false for normal games so existing
  fixtures/snapshots remain unchanged).
- `startNextRound` rebuilds the deck with the same boost state.

### 8.2 Activation and server state

- `RoomSnapshot` seats gain `specialBoost: boolean` (one-game activation via
  lobby command) and `permanentSpecialBoost: boolean` (reported by client from
  local wallet, trust-style). `normalizeRoomSnapshot` defaults both to false.
- `RoomPlayerInfo` exposes optional `specialBoost`/`permanentSpecialBoost`
  booleans so lobby UI can show boost status and disable redundant Use.
- New client message `{ t: 'activateBoost' }`: requires `room.phase ===
  'lobby'`; rejects `wrong_phase` outside lobby and `illegal_action` if any
  seat already has `specialBoost` or `permanentSpecialBoost` (no wasted
  consumables). On success sets caller's `specialBoost = true`, seq++,
  persist, broadcast state.
- Extend the `join` client message with optional `permanentSpecialBoost:
  boolean` (zod strict) and have mobile include the hydrated local wallet
  value on create/join/rejoin. Server sets the seat's flag synchronously in
  the join handler, so the host never sees a newly joined seat before its
  permanent upgrade is known (RootLayout already waits for wallet hydration
  before rendering screens).
- Extend `wallet` client message with optional `permanentSpecialBoost:
  boolean` (zod strict): session `reportWallet(points, permanentSpecialBoost)`
  and WalletReporter subscribe to both; server updates
  `seat.permanentSpecialBoost` (changed → seq++/persist/broadcast). This
  covers buying Permanent Boost while already in a lobby.
- `session.startGame()`/`rematch()` send a fresh `wallet` report immediately
  before the start/rematch command on the same socket so the host's latest
  local permanent flag is processed first. Old clients omit the fields and
  default to false.
- `startGame`: compute `specialBoost = seats.some(s => s.specialBoost ||
  s.permanentSpecialBoost)`, pass to `createMatch`; clear every seat's
  one-game `specialBoost` after starting (permanent stays).
- `rematch`: compute `specialBoost = seats.some(s =>
  s.permanentSpecialBoost)` (one-game boost does not persist) and pass.
- `startNextRound`: engine retains its `specialBoost` state.
- `backToLobby`: one-game flags remain cleared; permanent flags stay on seats,
  so the lobby shows active permanent boost and next game is boosted again.
  Leaving/removal drops the seat and its flags.
- Lobby UI shows a subtle "Special boost active" status when the table is
  boosted; Special Boost Use disabled in that state (server also rejects).

## 9. Protocol and server summary

- Protocol:
  - `ITEM_IDS` / `ItemId` expanded consumables; `PERMANENT_BOOST_ID`,
    `ShopItemId`, `SOCIAL_ITEM_IDS`.
  - `engineActionSchema` adds `{ type: 'useShield' }`.
  - Client messages add `useSeer`, `activateBoost`; extend `wallet` with
    optional `permanentSpecialBoost`; restrict `useItem` itemId to
    `SOCIAL_ITEM_IDS`.
  - Server message union adds `{ t: 'seer', players: { playerId, name,
    cards: Card[] }[] }`.
  - `RoomPlayerInfo` optional boost flags; types compile across engine/
    protocol/server/mobile.
- Server:
  - `useSeer` private reply (no broadcast/seq); `activateBoost` lobby flag;
    `wallet` permanent flag; startGame/rematch pass boost to engine and clear
    one-game flags; `action` handles `useShield` via engine automatically.
  - Remove auto-accept of penalties in engine; server flow naturally waits for
    responder action; offline timeout rules still apply to pending turns.
  - Tests update privacy helpers: Seer intentionally sends opponent cards to
    requester only; assert other clients' raw frames never contain those
    cards and no seer message is sent to them.

## 10. Mobile behavior summary

- Wallet store/storage: new inventory keys, `permanentSpecialBoost`, updated
  `buyItem`/`consumeItem` handling; `WalletReporter` reports points + flag.
- **Confirmation-based consumption for new items (no wasted items on server
  rejection):**
  - Seer: `useSeer()` only sends the request; one Seer is consumed from
    inventory when the private `seer` message arrives. No message on
    rejection → no consumption. The menu closes on send; re-opening is
    required to send again.
  - Shield: sends the `useShield` engine action; one Shield is consumed only
    when a state frame carries `shieldUsed` for the local player. Rejected
    races consume nothing.
  - Special Boost: `activateBoost()` marks a local pending activation; one
    Boost is consumed when a state frame shows the caller's own seat
    `specialBoost === true`; an error/mismatch clears the pending flag. Two
    simultaneous activations therefore consume only the accepted one.
  - Existing Truth/Dare consume-on-send behavior is unchanged.
- Session: `useSeer()`, `activateBoost()`, `reportWallet(points, permanent)`,
  `seerReveal` state, `dismissSeerReveal()`, resets on leave/close/joined/
  phase exit; `seer` message handling; consume confirmations above via wallet
  store.
- ShopSheet: all six entries, permanent owned/disabled state, boost Use rules,
  no Use for Seer/Shield, permanent auto-active. LobbyScreen handles
  Special Boost Use via `activateBoost` + consume only when the caller's seat
  flag confirms (see §10), shows active boost status; HomeScreen buys all items
  including permanent.
- GameScreen/MenuSheet/PenaltyTray: in-game Items section (online only) for
  Seer; Shield button in PenaltyTray when owning Shield; consume Shield when a
  state frame carries `shieldUsed` for the local player and Seer when the
  private `seer` message arrives; new `SeerRevealModal`; dark-mode tokens;
  sound/haptics unchanged (no new cues required).
- Prompt/penalty copy stays accurate with always-pending penalties
  (`Take +N`, `or challenge`, stack hint, Shield button).

## 11. Testing and rollout

- Engine: boosted deck composition/invariants/unique ids; createMatch &
  startNextRound boost retention; standard deck unchanged; always-pending +2
  and stack final responder; accept/challenge/stack flows updated; Shield
  tests (single, stacked, challengeable +4, rejects wrong actor/no pending,
  clears pending/uno window, no draws); autoplay/simulation updates.
- Protocol: schemas for new messages/actions/ids; strict rejections; types.
- Server: activateBoost validation/consumption/start/rematch/backToLobby;
  permanent flag report + boost; seer private delivery/privacy/phase checks;
  Shield action flow; existing tests updated for always-pending; wallet
  persistence across DO eviction.
- Mobile: storage/wallet new fields + migration; shop UI; lobby boost use;
  wallet reporter; session actions/seer message/resets; penalty tray shield
  button; Seer modal + Menu item; GameScreen/Training guards; dark mode;
  existing suites updated.
- Verification: `pnpm -r test`, `pnpm -r typecheck`, Android export/build.
- Rollout: commit/merge local main, deploy Worker (protocol/server/engine
  changes first — old clients remain compatible since new wallet field is
  optional and old clients can handle pending penalties), build arm64-v8a
  release APK (v1.0.8), push main + GitHub release, install on Pixel if
  connected. README/spec updated (wallet shape, shop catalog, pending
  penalty rule, items).

## 12. Decisions taken as builder defaults

- Always-pending penalties are required so Shield can work with default rules
  and with stacked penalties; this changes +2 from auto-draw to a Take button.
- Boosted deck composition exactly as §8.1; table-wide effect.
- One-game boost cannot stack with permanent or another active boost; server
  rejects redundant activation so no item is wasted.
- Permanent status is reported synchronously in `join` (wallet is hydrated
  before navigation) and updated through the existing trust-style `wallet`
  message; no readiness gate is required, and old clients default to false.
- New items consume locally only after server confirmation (Seer private
  message, `shieldUsed` event, or own seat boost flag); Truth/Dare stay
  consume-on-send.
- Seer allowed any time in playing phase; private snapshot modal; no opponent
  notification.
- Seer/Shield/boosts are online-only; Training keeps standard deck and hides
  these item controls.
