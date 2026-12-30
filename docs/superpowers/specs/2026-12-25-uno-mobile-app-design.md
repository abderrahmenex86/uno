# UNO Mobile App — Design

**Date:** 2026-12-25
**Status:** Draft for user approval
**Repo:** fresh project at `portfolio/projects/UNO`
**Visual reference:** local mockups in `.superpowers/brainstorm/2475461-1798211280/content/` (`visual-direction.html`, `paper-cards.html`) — Paper & Ink direction, "Offset Press" card faces.

---

## 1. Intent

A private, online UNO game for 2–4 people: mostly the owner and one friend, sometimes family filling the fourth seat. Players open the app on Android, join a friend's room with a short code and a display name, and play a complete UNO round (or a first-to-500 match) with official Mattel rules as the default and house rules as optional switches.

The game should feel like a designed tabletop card game — warm paper, ink outlines, hard shadows, offset-printed cards — not a generic card-game template.

Success looks like: two people on different phones, one hosting a room and the other joining with a 6-character code, finishing a full round with no confusion about whose turn it is, what is playable, or what a +4 challenge means — including when one phone loses connection mid-game.

## 2. Goals, non-goals, anti-goals

### Goals

- Private online rooms for **2–4 players**, joined by 6-character code + display name. No sign-up.
- **Official UNO rules** (classic 108-card deck) as the default; house rules selectable by the host when creating the room.
- Selectable house rules: +2 stacking, +4 stacking, cross-stacking (+4 on +2 and/or +2 on +4), 7-0, jump-in, draw-until-playable, Wild Draw Four challenge on/off, Call UNO on/off.
- Match length option: **single round** (default) or **first to 500 points** (official scoring).
- Server-authoritative game: hands hidden, rules enforced server-side, reconnecting players keep their seat.
- Graceful disconnects: offline players are auto-played after a short grace period while someone else is online; the game pauses when everyone is offline.
- Portrait Android app with the Paper & Ink visual language and Offset Press card faces, usable with one thumb.
- Runs entirely on Cloudflare's free tier at this scale; APK side-loaded for personal use.

### Non-goals (v1)

- iOS, web, tablet-specific layouts.
- Public matchmaking, friend lists, chat, voice, emoji reactions, spectators.
- Accounts, persistent stats, profiles, cross-device identity.
- Bots or fill-in AI players (auto-play only covers disconnects).
- Sounds/music (haptics only), localization (English copy only). Dark appearance is covered by the 2026-12-27 dark-mode amendment (`2026-12-27-uno-dark-mode-design.md`).
- UNO variants (Flip, Spin wheel, teams/2v2, 6–10 players) and the modern extra wild cards (Wild Swap Hands, Wild Shuffle Hands, Wild Customizable, Wild Overtake).
- In-app purchases, ads, leaderboards, analytics.

### Anti-goals

- **No copied Mattel art or logos.** Cards, backs, icons, and wordmark are original Paper & Ink designs. "UNO" is used as the private project name; revisit naming before any public distribution.
- **No client-side authority.** The phone renders state and sends intent; it never decides legality, draws, hands, or points. Opponents' hands and the draw pile order never reach a client.
- **No accounts or PII.** Display name and an opaque room token only.

## 3. Constraints

- Android only, portrait locked, minSdk from the current Expo SDK default (Android 7+ class devices).
- React Native via **Expo SDK**, TypeScript strict everywhere.
- Backend: **Cloudflare Workers + Durable Objects** (SQLite-backed DO, WebSocket Hibernation API), Wrangler, TypeScript.
- Player count 2–4 per room; classic 108-card deck; private rooms only; English UI.
- Hosting must fit Cloudflare Workers Free/Paid limits comfortably with zero always-on servers.
- Development on Linux; physical Android device testing via Expo Go/dev build or an EAS-built APK.

## 4. Decided approaches

### 4.1 Backend: Cloudflare Workers + Durable Objects (chosen)

One Durable Object per room. The DO is the room's single-threaded authority: it holds match state, accepts up to 4 WebSocket connections (Hibernation API), validates every move through the shared rule engine, persists a snapshot to its SQLite-backed storage, and sends each player a personalized view (own hand + public table info).

- **Why:** a room actor maps one-to-one onto a table of UNO; strong consistency; no database or server to operate; hibernation makes idle rooms free; DO storage survives restarts/deploys; free tier covers a 4-person circle (100k DO requests/day, 13k GB-s/day, 100k rows written/day). Local dev via `wrangler dev`; deploy via `wrangler deploy`; tests via `@cloudflare/vitest-pool-workers`.
- **Trade-off:** Cloudflare-specific runtime APIs; hosting tied to Cloudflare; Hibernation can't be fully simulated locally (handlers must stay stateless and restore from storage/attachments).
- **Considered and dropped:** Node.js + Socket.IO on a VPS/Fly (something to operate or pay for; in-memory games die on restart/sleep); Supabase Postgres/Realtime/Edge Functions (turns a room state machine into DB transactions, more moving parts/latency for ephemeral games); P2P WebRTC (host phone dies with the game, mobile NAT); Firebase (awkward authoritative rules, cost).

### 4.2 Mobile toolchain: Expo (chosen)

Expo SDK + TypeScript, Expo Router, Reanimated, React Native SVG, AsyncStorage, Expo Haptics, Expo Crypto, expo-clipboard. Bare React Native CLI rejected: no native modules needed, Expo gives device testing and cloud/local Android builds from Linux.

### 4.3 Visual direction: Paper & Ink + Offset Press (chosen by user)

Fixed by mockups: warm dotted paper background, ink outlines (2px `#171717`), hard offset shadows, cream card stock, Archivo Black numerals, Space Grotesk UI, yellow highlighter accents, and **Offset Press** card faces (full color + cream keyline + tilted oval with halftone dots + ink misregistration shadows). Details in §5.5.

## 5. Product behavior

### 5.1 Lifecycle at a glance

```
Home ──create──▶ Lobby ──host starts (2–4 players)──▶ Playing ──round/match end──▶ Results ──next round / rematch──▶ Playing
 ▲                  │                                    │                            │
 └───leave/error────┴────────────── leave room ──────────┴────────── back to lobby ──┘
```

Room phases (server): `lobby` → `playing` ↔ (`roundOver` for 500-point matches) → `matchOver` → (`lobby` or new `playing`).

### 5.2 Rooms, seats, identity

- **Room code:** 6 characters from an unambiguous uppercase alphabet (no `0/O/1/I/L`), generated on the creator's device with a CSPRNG when tapping "Create room"; the server accepts it only if no room exists (`room_exists` → client silently retries with a new code). Code is shown large in lobby, copyable, and shareable via Android share sheet with text like "Join my UNO table — code K7M2QX".
- **No accounts.** On first join, the client sends a display name (trimmed, 1–16 visible chars, no control chars, default suggestion "Player"). The device remembers the name locally.
- **Seat token:** on taking a seat the server issues a random 256-bit token (returned once), stores only its SHA-256 hash with the seat, and the client persists `{ code, token, name }` in AsyncStorage. Connecting with `{ token }` reclaims that seat (same hand, score, host status if still host) from any app restart. An invalid or removed token is rejected with `bad_token` and the normal join flow.
- **Rejoin shortcut:** Home shows "Rejoin K7M2QX" when a saved token is under 24 h old; silently reuses it or falls back to join-by-code.
- **Seats:** 2–4 players. Joining is only allowed in `lobby` (or as a reconnect to an existing seat in any phase). Full room → `room_full`. Joining an in-progress game without a token → `game_in_progress`.
- **Host:** the room creator. Host-only powers: edit rules/match settings in lobby, remove a player (any in lobby; only offline players mid-game), return to lobby after a match, close the room. Host role transfers to the next **online** player in seat order when the host explicitly leaves, or when the host has been offline for 30 s and someone else is online. If nobody is online, host stays with the offline host until someone joins. If the room empties, it simply expires.
- **Any player** can start the next round (at `roundOver`) or a rematch (at `matchOver`); this avoids waiting on a distracted host and has no destructive effect.
- **Room expiry:** a DO alarm deletes room state 24 h after the last activity (any message, including heartbeats, or join/action). Closed rooms free their code immediately.

### 5.3 Room settings and rule switches

Chosen in the lobby by the host; visible read-only to everyone else; changing sends `updateSettings` immediately and broadcasts the new settings. Defaults are exactly official rules, except match length defaults to a single round (official scoring to 500 is one switch away).

| Setting | Default | Meaning |
|---|---|---|
| Match length | Single round | `Single round` or `First to 500` (official scoring, see §6.6) |
| Stack +2 on +2 | Off | A player facing an active +2 may play another +2 (any color) to raise the draw count |
| Stack +4 on +4 | Off | A player facing an active +4 may play another Wild Draw Four to raise the draw count |
| Allow +4 on +2 | Off | A +4 may be stacked onto an active +2 |
| Allow +2 on +4 | Off | A +2 may be stacked onto an active +4 |
| 7-0 | Off | Playing a 7 swaps hands with a chosen player; playing a 0 rotates all hands in the current direction |
| Jump-in | Off | Out-of-turn play of an identical card (see §6.7) |
| Draw until playable | Off | Drawing keeps going until a playable card appears (official: draw exactly one) |
| Wild Draw Four challenge | On | Official challenge on a +4; when Off, the app blocks illegal +4 plays and there is no prompt |
| Call UNO | On | Call/arm UNO when going to one card; opponents may catch for +2; when Off, all UNO mechanics disappear |

Cross-stack switches are independent: "Allow +4 on +2" works even if "Stack +2 on +2" is off. The lobby shows a small "Official rules" indicator when all switches are at official defaults (match length is not a rule switch) and a host-only "Reset to official" link.

**2026-12-27 app amendment:** the mobile app no longer exposes the 7-0 rule or the First to 500 match length — matches are always single round with eight rule switches (no 7-0, no match-length control). It adds a device-local points wallet, lobby Truth/Dare shop items (refusal penalty: −100 points and 14-card start next round), and improved card play animations. See `2026-12-27-uno-shop-and-polish-design.md`. Engine/server sections below retain dormant 7-0 and `to500` support.

### 5.4 Screens and interaction

All screens use the Paper & Ink system (§5.5), safe-area aware, portrait. Android back: Home exits; Lobby/Room opens leave confirmation.

#### Home

- Wordmark "UNO" in Archivo Black over the dotted paper, with a yellow highlighter swipe under it.
- Name field (prefilled from storage).
- Primary button **Create room**.
- **Join** panel: 6-character code input (auto-uppercase, non-code chars filtered) + **Join room**.
- "Rejoin K7M2QX" shortcut when a recent token exists.
- Inline error/status banner (e.g., "Room not found", "That room is already playing").
- Connecting state on buttons while socket opens and `join` is in flight.

#### Lobby (`/room/[code]`, phase `lobby`)

- Header: room code (tap to copy) + share icon; back arrow triggers leave confirmation.
- Player list: up to 4 rows with avatar initial disc, name, "Host" tag, online/offline dot. Host can tap a non-host row to remove that player (confirm).
- Empty seats show as dashed paper slots ("Waiting for a player…") up to 4.
- Host-only **Rules** panel:
  - Match length segmented control: Single round / First to 500.
  - Toggle rows for the 8 rule switches, each with a one-line explanation; switches use yellow-highlight on state. Non-hosts see the same list disabled with "Only the host can change the rules".
- Footer: host sees **Start game** (disabled with hint "Need 2–4 players" when only 1 player) and **Leave room**; non-hosts see "Waiting for the host to start…" and **Leave room**.
- A short "How scoring works" note appears when First to 500 is selected.

#### Game table (`/room/[code]`, phases `playing`)

Layout top to bottom on a dotted paper field:

1. **Opponent seats** in an arc: 2 players → one seat top-center; 3 players → top-left and top-right; 4 players → left, top-center, right (side seats sit lower).
   - Each seat: avatar disc with initial (seat color), name, card-count pill (mini card icon + number), host star, presence dot.
   - **Current turn:** yellow highlighter swipe behind the active seat and a gentle scale pulse.
   - **Offline:** seat dims slightly, presence dot hollow, and when it is their turn a countdown chip shows "auto-play in 12s".
   - **At one card:** yellow "UNO!" sticker once called/safe; if their catch window is open and they haven't called, a pulsing yellow "Catch UNO!" button appears on the seat for the other players. Tapping sends `catchUno`.
2. **Center table:**
   - Draw pile (stacked Offset Press backs, tilted stack) on the left; tappable with a lift + "Draw" label when you may draw.
   - Discard pile on the right, top card tilted −4° with a stack edge beneath; the top card animates in from the player's seat/hand.
   - **Active color chip** beneath the discard: color dot + name ("Red") — essential after a Wild/Wild Draw Four, useful confirmation otherwise.
   - **Direction indicator**: circular arrows that flip when direction reverses.
   - **Penalty stack banner** above the piles when a +2/+4 penalty is live: e.g., "+6 to Aya — stack or take" with the accumulated cards.
3. **Prompt bar** (yellow highlighter strip, ink text) — always says whose move/decision it is:
   - "Your turn — play a card or draw"
   - "Aya's turn" / "Aya is thinking…" (no artificial timer)
   - "Aya is offline — playing for her in 12s"
   - "You drew a Red 7 — play it or keep it"
   - "Aya must take +4 or challenge" / "You must take +4 or challenge"
   - "Choose a color" / "Waiting for Aya to choose a color"
   - "Reconnecting…" replaces the bar while your socket is down (with retry state after 10 s).
4. **Your hand** (bottom, overlapped horizontal scroll row of Offset Press cards):
   - Playable cards are **lifted ~10 dp** with full ink shadow; unplayable cards are faded (~45 % opacity, flatter shadow). Server-provided `playableCardIds` decides this — the client never guesses legality.
   - **Tap to select, tap again to play:** first tap lifts/centers the card (selected ring/halo + slight scale), second tap on the same card sends `playCard`; tapping another card moves the selection. This prevents fat-finger misplays with overlapping cards.
   - Wild / Wild Draw Four: after the second tap, a color picker sheet slides up (Red / Yellow / Green / Blue big paper buttons with color dots + names); picking a color sends the play with `chosenColor`. Dismissing cancels.
   - 7 with 7-0 active in a 3–4 player game: after the second tap, a target sheet lists the other players ("Swap hands with Aya — 4 cards"); picking sends `playCard` with `swapTargetId`. In a 2-player game the swap is forced and no sheet appears.
   - Stackable cards during a penalty are lifted like playable cards; tapping twice stacks them (with color sheet for +4).
   - Drawn-card decision: the just-drawn card is lifted with a "+" marker; prompt bar says "play it or keep it", and an ink **Keep & pass** button appears next to the hand. Tapping the lifted card plays it; "Keep & pass" sends `passTurn`.
   - **UNO button:** appears as a yellow sticker beside the hand:
     - When it's your normal turn and you hold exactly 2 cards: "UNO!" (tap to arm; sticker switches to filled "UNO! called").
     - If you play to one card without arming: the sticker flashes large "UNO!"; tapping sends `callUno` and makes you safe. This window closes the instant any other game action happens (including opponents catching you).
     - Toggle off → button never appears.
   - **Draw action:** tapping the draw pile sends `drawCard` on your turn when you have a normal turn (drawing is always legal, even with playable cards). Disabled while a penalty response or post-draw decision is pending.
   - **Penalty response tray** replaces the draw/prompt controls for the responder with: primary yellow **Take +N** (`acceptPenalty`), optional **Challenge** (`challengeWild4` when a fresh +4 is challengeable), and text "or stack a +2 / +4" when stackable cards exist.
5. **Menu** (ink-circle "⋯" top-right): room code (copy), "Rules in play" (read-only list of enabled toggles + match length), host extras (Remove offline player…, Back to lobby when `roundOver`/`matchOver`), Leave room (confirm; warns that leaving mid-round returns your cards to the draw pile). Host also sees Close room (confirm, ends session for everyone).
6. **Overlays:**
   - **Challenge verdict** (challenger only): a modal showing only the outcome verdict "Guilty — Yacine draws 4" or "Innocent — you draw 6", then **Continue**. No opponent cards are ever shown. Other players see only a result toast/chip ("Challenge failed — Aya draws 6") and updated counts.
   - **Round result sheet** (when `roundOver` for 500-point matches, and as the first half of match end): winner headline with yellow swipe, each opponent's remaining cards as mini Offset Press cards with their point values, round points, and running totals. Buttons: host/any player **Next round** at `roundOver`.
   - **Match result sheet** at `matchOver`: winner headline ("Aya wins the match!" or "Aya wins!"), score table (single round shows round points), **Rematch** (any player, restarts with same players/settings), host-only **Back to lobby** (keeps seated players, frees seats, settings retained).
   - **Confirm dialogs** for leave/remove/close.
7. **Animations** (Reanimated, subtle, ~180–320 ms):
   - Played card arcs from hand/seat to discard and settles with a small rotation correction; hand reflows with layout animation.
   - Card counts tick as small cards fly toward/away from the draw pile for draws/penalties (public info only).
   - Turn highlight slides between seats; direction arrows rotate/flip on Reverse.
   - UNO sticker pop; catch/penalty shake; sheets slide up; round-result cards stagger in.
   - Haptics: light impact on select/play/draw, success notification on win, warning on penalty/catch/challenge loss. Respect `AccessibilityInfo.isReduceMotionEnabled` and a no-haptics switch is not needed in v1.

#### Errors and edge states

- Socket retry with exponential backoff (0.5 s → 8 s, jitter). A full-screen "Reconnecting…" scrim appears after ~3 s without connection; after reconnect the client sends `sync` or re-joins with its token and replaces state with the latest view. Stale state is never interactive while disconnected.
- Fatal join errors (`room_not_found`, `room_full`, `game_in_progress`, `bad_token`, expiration) show a clear message and return to Home (with Retry where sensible).
- If you are removed by the host: "You were removed from the room" → Home.
- Room closed by host or expired while you were away: "This room has ended" → Home.
- If your app is backgrounded: heartbeat stops; after 45 s the table sees you offline and (if someone else is online) auto-play covers your turns; your phone reconnects/resumes on foreground (heartbeat + `sync`; state fully restored). All actions are rejected if it is not your turn/decision; the client simply re-renders from the returned state.

### 5.5 Visual system — Paper & Ink + Offset Press

**Palette**

| Token | Value | Use |
|---|---|---|
| `paper` | `#F5EFE2` | App background, dotted with ink dots (~8 % alpha, 9 px grid) |
| `cream` | `#FFFDF6` | Card stock, panels, sheets |
| `ink` | `#171717` | Text, 2 px borders, hard offset shadows |
| `inkMuted` | `rgba(23,23,23,.55)` | Secondary text, hints |
| `red` | `#E33D4A` | Red suit, danger accents |
| `blue` | `#2C66E0` | Blue suit |
| `green` | `#1D9A63` | Green suit |
| `yellow` | `#FFC71F` | Yellow suit, highlighter, UNO sticker |
| `yellowOffset` | `#F0A000` | Yellow offset shadows so they read on cream |

Seat avatar discs use distinct tinted fills (blush, yellow, sky, mint) with ink borders. Online presence = solid ink dot inside a cream ring; offline = hollow dashed ring + "offline" microcopy.

**Type:** Archivo Black for numerals, card indices, score numbers, and big headlines; Space Grotesk (500/600/700) for labels, buttons, body. Minimum body size 15 sp; secondary 12–13 sp. Letter-spacing kept normal (no all-caps tracked eyebrows except tiny card-back "UNO").

**Surfaces:** cream panels with 2 px ink border, 8–14 px radius, hard 3–4 px ink offset shadow (implemented as a sibling offset view, not an Android elevation blur). Primary buttons: ink fill, cream text, yellow offset shadow; pressed state shifts the button by 2 px into its shadow. Secondary buttons: cream fill, ink border, ink shadow.

**Offset Press card anatomy** (as in the chosen mockup):

- Card ratio 5:7 (e.g., 64×90 dp in hand, ~76×106 dp on the discard pile); radius ~8 dp; 2 px ink border; hard ink shadow offset 3 px (lifted playable cards cast a deeper 5 px shadow).
- Full-color face per suit. Inner cream keyline inset ~4 px. A tilted oval field (rotated ≈ −22°) outlined in cream and filled with a fine halftone dot pattern (cream dots on colored suits, ink dots on yellow).
- Center numeral in Archivo Black (cream on red/blue/green, ink on yellow, with a contrasting misregistered offset shadow: ink shadow on cream suits, cream shadow on yellow); corner indices top-left and rotated bottom-right.
- Suit glyphs: drawn SVG icons for Skip (circle + slash) and Reverse (two opposing arrows) in the same ink/cream colors with the same offset shadow; "+2" and "+4" are Archivo Black numerals, not glyph fonts.
- Wild: ink card face, cream keyline/oval, four-color pinwheel disc (red/yellow/green/blue) ringed in cream with an offset shadow; corner indices "W". Wild Draw Four: same pinwheel (slightly smaller) with "+4" stacked beneath it inside the oval; corner indices "+4".
- Card back: ink face, cream inner keyline, tilted hollow "UNO" wordmark in Archivo Black with a thin cream ring — echoes the stack of black backs in the mockup.
- Unplayable cards: 45 % opacity + flattened shadow; playable: lifted 10 dp with full shadow; selected: lifted ~18 dp, 1.04 scale, subtle yellow ring; stacked/glow effects are not used beyond this.
- Cards are built in code (Views + `react-native-svg` for oval/halftone/icons/pinwheel) so they scale crisply; no bitmap card assets. Memoize card components; avoid per-frame layout work in the halftone layer.

**Accessibility:** playable state is signaled by lift + shadow + brightness (not color alone); active color chip includes the color name; TalkBack labels for cards ("Red 7, playable", "Wild, playable"), seats ("Aya, 4 cards, online, host, their turn"), and actions; touch targets ≥ 44–48 dp (cards get extra hit area via padding/hitSlop, even when overlapped); sheets and modals trap focus and are dismissible by back/escape; contrast: ink on paper/cream ≥ 12:1, cream on red/blue/green suit fills used for large bold numerals only (≥ 3:1 for large text), ink on yellow.

**Dark appearance (added 2026-12-27):** a Light / Dark / System preference (default System, persisted) selects between the light Paper & Ink tokens above and an inverted Ink & Paper dark set — deep warm charcoal paper, dark warm panels, cream chalk ink/outlines, black hard shadows, unchanged suit/highlighter colors and cards. Full tokens, toggle placement (Home + room Menu) and behavior live in `docs/superpowers/specs/2026-12-27-uno-dark-mode-design.md`, which amends this section.

## 6. Rules specification

The engine (`packages/engine`) is a pure, deterministic TypeScript state machine implementing everything below, with its own tests. This section is the source of truth for implementation.

### 6.1 Deck and setup

- **Classic 108-card deck:** for each of red/yellow/green/blue: one 0, two each of 1–9 (19 number cards per color = 76); two Skip, two Reverse, two Draw Two per color (24); four Wild; four Wild Draw Four. No other wild variants. Every physical card has a unique `cardId`.
- Colors: `red | yellow | green | blue`. Card kinds: number(0–9), skip, reverse, draw2, wild, wild4. Wild cards have no printed color.
- **Round setup** (2–4 active players):
  1. Shuffle 108 cards with the seeded PRNG; deal 7 to each active player.
  2. Flip the top card to start the discard pile; apply the initial-card rules:
     - **Wild Draw Four:** return it to the draw pile, reshuffle, flip again (repeat as needed).
     - **Wild:** no color yet; the first player (left of dealer) chooses the starting color via `chooseColor`; then it is their normal turn.
     - **Skip:** first player is skipped; turn starts with the next active player in clockwise order.
     - **Reverse:** direction becomes counter-clockwise and the **dealer** plays first (works for 2 players too: first player skipped, dealer starts).
     - **Draw Two:** first player draws 2 and is skipped; turn starts with the next active player after them.
     - **Number card:** first player (left of dealer) starts; direction is clockwise.
  3. Dealer: first round's dealer is the host. Each new round, the deal rotates clockwise to the next remaining player. The player left of the dealer starts.
- Direction starts clockwise (+1 seat index). Seat order is the order players joined; removing a player closes the gap and order is preserved.

### 6.2 A turn

On a normal turn, the current player may:

1. **Play a matching card** (`playCard`):
   - Wild and Wild Draw Four always match a play, with §6.4's restriction for Wild Draw Four (when the challenge switch is off). Wild and Wild Draw Four require `chosenColor` in the play action. The chosen color becomes `activeColor`.
   - Any other card matches if its printed color equals `activeColor`, **or** the top card is a non-wild card sharing its kind (number value equal; action symbol equal) in another color. Playing a matching card sets `activeColor` to its printed color.
   - Choosing to draw instead of playing a playable card is allowed (official rule).
2. **Draw** (`drawCard`):
   - Draw exactly one card (official) or keep drawing until a playable card appears (when Draw until playable is on), shuffling the discard pile (all but its top card) into a new draw pile whenever the draw pile runs out.
   - If the last card drawn is playable, the player may **play only that card** this turn or keep it and pass (`passTurn`). If the drawn card is not playable (or nothing could be drawn), the turn passes automatically.
   - `passTurn` is valid only in that post-draw decision state.

Once a play or forced pass ends the turn, play advances to the next active player in the current direction (modified by card effects). Turn-local state (`hasDrawn`, `drawnCardId`, armed UNO, jump-in window) resets on turn change.

### 6.3 Card effects

| Card | Effect |
|---|---|
| Skip | Next active player loses their turn; play continues after them. |
| Reverse | Direction flips; next active player in the new direction. With **2 active players** Reverse acts like Skip (the opponent loses their turn; the player acts again). |
| Draw Two | Next active player must draw 2 and loses their turn (subject to stacking/challenge state rules in §6.7). |
| Wild | Player names the new active color; play continues with the next active player. |
| Wild Draw Four | Player names the new active color; next active player faces a 4-card penalty, with challenge if enabled (§6.4). |

**Two-player notes:** Reverse = Skip; Skip → same player acts again; Draw Two/Wild Draw Four (without stacking/challenge) → opponent draws and is skipped, so the player acts again. All of this falls out of the normal "next active player" arithmetic with 2 players.

### 6.4 Wild Draw Four challenge (official, when enabled)

- A Wild Draw Four may be **played** at any time; bluffing is legal until challenged. (When the challenge switch is **off**, the engine instead rejects a +4 play while the player holds any non-wild card whose printed color equals `activeColor` — the classic restriction. Cards of other colors matching the number/symbol, and Wild cards, are not color matches under the classic rule.)
- `guilty` is computed when the +4 is played: does the player still hold any **non-wild card printed in the color that was active before the +4**? (The +4 itself is wild, so checking before/after removing it is equivalent.)
- Only the **affected next player** (the responder) may challenge, and only for a +4 played as a normal lead (not stacked onto a penalty) before any card is stacked on it.
- Responder options: **accept** (draw 4, lose turn — same as accepting a penalty), **challenge**, or **stack** if stacking rules allow.
- Challenge outcome (chosen color always stands; the +4 stays on the discard pile):
  - **Guilty:** the +4 player draws 4 instead; the challenger draws nothing and is **not skipped** — the challenger becomes the current player and takes their normal turn matching the chosen color.
  - **Innocent:** the challenger draws **6** (the 4 + 2 penalty) and loses their turn; play continues with the next active player after the challenger.
- The server resolves the ruling; the app shows only the verdict and draw count. No opponent cards are revealed or sent to any player during a challenge. A challenge is never offered when the +4 was played as a player's **last card** — the round ends and the next player simply draws 4 for scoring (§6.6).

### 6.5 Calling UNO (official, when enabled)

- Official intent: when you play your next-to-last card you must call UNO; if caught before the next player begins their turn, you draw 2.
- Digital timing:
  - **Arming:** on your normal turn (no pending response, not in a post-draw decision), while holding exactly 2 cards, you may `callUno` to arm. Arming is cleared if your hand size changes, you draw, or your turn ends without a play.
  - **Window:** when a play leaves you with exactly 1 card, if you were armed (or already safe) you are simply marked called. Otherwise a catch window opens for you, **except** when the played card's effect was a 7-0 swap/rotation (hand-changing effects never open a UNO window). The window also opens after jump-in plays and stack plays.
  - **Late call:** while your window is open, `callUno` closes it and marks you safe.
  - **Catch:** any other active player may `catchUno` while the window is open; you draw 2 cards and the window closes.
  - **Closing:** the window closes the moment **any** subsequent game action is processed (any play, draw, penalty response, challenge response, jump-in, removal, or server auto-play), not just the next player's. This is the app's concrete reading of "before the next player begins their turn".
- Auto-play always calls UNO for itself.
- With the switch off: no arming, no window, no catch, no penalty.

### 6.6 Scoring and match length

- Card values: number cards = face value (0–9); Skip, Reverse, Draw Two = 20; Wild, Wild Draw Four = 50.
- **Ending a round:** the first player to play their last card wins the round — **except** that with 7-0 enabled, playing a 7 or 0 as the last card does not win (the hand swap/rotation resolves first; see §6.7). If the winning card is a Draw Two or Wild Draw Four, the next active player must draw 2 or 4 cards respectively before tallying — or the full accumulated count if the winning card was a stack play (§6.7). With stacking enabled the round is still over: no stacking or challenge happens after the winning play. If fewer than two active players remain, the round aborts (§6.9).
- **Round score:** the winner gains the sum of card values remaining in all other active players' hands (including any last-card penalty draw). All players' hands are revealed in the round result.
- **Match modes:**
  - `single` (default): the round winner wins the match immediately; scores are still shown for fun ("Aya wins — 84 points").
  - `to500`: scores carry across rounds; when a player's total reaches ≥ 500 at the end of a round, they win the match. Otherwise the room enters `roundOver`: the result sheet is shown and any player can start the next round; dealer rotates clockwise; scores persist. Players who left mid-match are removed from the score table; remaining players keep their totals.
- Rematch: resets scores and round to 1 with the same seated players and settings (host or any player triggers from `matchOver`). Back to lobby keeps seated players and settings; removed players do not return.

### 6.7 House rule toggles

**Stacking (+2 on +2, +4 on +4, +4 on +2, +2 on +4).**

- When a Draw Two or Wild Draw Four is played on a normal turn and the responder has no stack option and no challenge option, the penalty is resolved immediately inside the play: responder draws the count and is skipped, play advances past them. With any live stack/challenge option, a **penalty pending** is created for the responder.
- Stackable cards depend only on the **kind of the top penalty card**:
  - top is Draw Two → Draw Two if "Stack +2 on +2"; Wild Draw Four if "Allow +4 on +2".
  - top is Wild Draw Four (normal lead or stacked) → Wild Draw Four if "Stack +4 on +4"; Draw Two if "Allow +2 on +4".
- A stacked penalty card ignores color matching and the +4 color restriction (it is a house-rule stack play), may be any color for +2, and requires `chosenColor` if it is a +4 (which becomes `activeColor`). The count adds 2 or 4. The new top's kind becomes the pending kind. Stacking a card onto a +4 removes the challenge option for the rest of that penalty chain (no challenge after any stack has been played).
- Stacked plays follow normal UNO mechanics for the stacker (including arming/calling UNO when the stack play leaves them with 1 card). **If a stack play empties the stacker's hand, the round ends immediately:** the stacker wins the round, and the next active player after the stacker draws the full accumulated count for scoring (no challenge or further stacking). Otherwise the next active player after the stacker becomes the new responder; if they have no legal stack/challenge option, the penalty auto-resolves on their behalf immediately.
- Responder decisions while a penalty is pending: **accept** → draw `count`, skipped, turn advances to next active player after responder (penalty pending cleared; activeColor and top card remain); **stack** → play a stackable card as above and the next active player after the stacker becomes the new responder; **challenge** → only when a fresh +4 is challengeable (§6.4).
- Wild Draw Four legality restriction does not apply when stacking onto +2.
- Multiple stacked +2/+4 cards accumulate in `count`; the eventual accepter (or the next active player after a stack play that wins the round) draws the whole pile.

**7-0.**

- Applies to number cards 7 and 0 played on a normal turn (including jump-in plays of 7/0? — jump-in is not offered for 7/0 while 7-0 is on, see below).
- **7:** after placing the 7, the player chooses another active player; their hands swap (the 7-player takes the target's hand; the target receives the 7-player's remaining hand). With exactly 2 active players the target is forced to the only opponent (no choice prompt). Turn advances normally to the next active player after the 7-player.
- **0:** after placing the 0, all active players simultaneously pass their whole hand to the next active player in the current direction (the 0-player receives the previous player's hand). Direction is unchanged; turn advances normally.
- Neither 7 nor 0 wins the round when played as the last card — the swap/rotation resolves first. A player who ends up with an empty hand because of a swap/rotation is **not** a winner; on their turn they have no playable card, so they draw (and may play that drawn card if playable) exactly like any player with no playable cards.
- UNO windows/arming are cleared by 7-0 hand changes and no window opens from the card play to 1 card if the card was 7 or 0 while 7-0 is on.

**Jump-in.**

- Window opens after a normal play of a jump-eligible card: a number card, Skip, or Reverse that was **not** a 7 or 0 while 7-0 is enabled. Wild, Wild Draw Four, and Draw Two are never jump-in cards. The window also opens again after a jump-in play of an eligible card.
- While the window is open (the top card just landed; no pending response; the next player has not acted yet), any active player other than the current player and the player who just played the top card (`lastActorId`) may play an **identical** card (same printed color and same kind/value) out of turn via `playCard`.
- The jump-in play resolves as if the jumper had played it on their own turn: color is unchanged (identical printed color), the card's effect applies from the jumper's seat (Skip skips the next active player after the jumper; Reverse flips direction and play continues after the jumper; 2-player Reverse acts like Skip so the jumper acts again), the win check applies (last card → round ends, jumper wins), UNO call/window applies to the jumper, and the turn pointer moves to the next active player after the jumper. The player whose turn it was loses that turn without acting. Previously passed-over players (e.g., skipped by a Skip) are eligible jumpers if another card landed and the window is open.
- The window closes the moment the current player performs any action (play or draw), or any other action is processed that isn't a jump-in. Multiple jump-ins can chain: each jump-in reopens the window for the new top card, excluding the new current player and the new `lastActorId`; the DO serializes them, first valid action wins, later ones see fresh state.
- Jump-in is unavailable during `chooseColor`, any penalty response, post-draw decisions, and after any draw; Draw Two/Wild Draw Four can never be jumped in.
- A non-current player attempting any play that is not a legal jump-in gets `illegal_action`.

**Draw until playable.**

- When on, `drawCard` keeps drawing until a playable card is drawn (for the current hand/active color; if the drawn card is a Wild Draw Four whose play is blocked because challenge is off and the player holds the active color, it does not count as playable and drawing continues). All drawn cards stay in hand. If the deck/discard are exhausted before a playable card appears, all drawn cards are kept and the turn passes automatically. The player may then play the drawn playable card or keep it and pass (`passTurn`). Applies to every draw, including voluntary draws.

**Wild Draw Four challenge off.** See §6.4: engine rejects illegal +4 plays; no pending challenge; penalties resolve by stacking rules or immediately.

**Call UNO off.** See §6.5.

### 6.8 Precedence and edge cases

- **Round-ending play:** after the played card lands on the discard pile, the sequence is: (1) if it is a 7 or 0 while 7-0 is enabled → resolve the hand swap/rotation, **no win check**, then advance the turn; (2) otherwise, if the player's hand is now empty → the round ends immediately (if the card was Draw Two or Wild Draw Four, the next active player draws 2 / 4 / the accumulated stack count for scoring before tallying; no challenge, stacking, or UNO window applies); (3) otherwise resolve the card's effect (Skip, Reverse, penalty pending/immediate, jump-in window) and advance the turn.
- **Stacking vs challenge:** a challenge exists only on a +4 played as a fresh normal lead. Stacking onto it cancels the challenge for that chain. A +4 played as a stack never records guilt/challenge.
- **UNO window vs everything else:** any non-`callUno`/non-`catchUno` action — including a penalty response, jump-in, or auto-play action — closes an open UNO window first. `callUno` can arm only on your normal 2-card turn or close your own open window; `catchUno` only targets the open window's player.
- **Jump-in vs pending:** jump-in never interacts with penalties/challenges (window is closed whenever a pending response exists).
- **7-0 + UNO:** a 7/0 play never opens a UNO window; swaps/rotations clear arming and any open windows for affected players.
- **7-0 last card:** playing 7/0 as last card never wins; the effect resolves; empty-handed players created by hand changes are not winners and draw on their turn.
- **Draw pile exhaustion:** whenever a draw is needed and the draw pile is empty, set aside the top discard card, shuffle the rest of the discard pile into a new draw pile; if no cards exist to draw, draw as many as available (possibly zero) and continue. All 108 cards are always conserved across hands, draw pile, and discard pile.
- **Deck edge:** drawing multiple cards for penalties always moves actual cards (with reshuffles) up to the requested count.
- **Player removal during pending:** if the responder is removed, the penalty/challenge pending is voided and play passes to the next active player after them with the top card/color unchanged. If the challenger or +4 source of a challengeable pending is removed, the pending is voided similarly. Removal of a player with an open UNO window closes that window.
- **Card matching after Wild:** when the top card is Wild or Wild Draw Four, only the active color (or another Wild/Wild Draw Four) matches; symbol/number matching does not apply because a wild has no printed number/symbol.

### 6.9 Removing / leaving mid-round

- Leaving the room during a round (or being removed by the host while offline) calls `removePlayer`:
  1. The player's hand is shuffled back into the draw pile (not counted for anyone).
  2. If they were the current actor, turn passes to the next active player in the current direction; if they were a pending responder/source, the pending is voided as in §6.8.
  3. If the removed player is the dealer (in any phase, while remaining players `n > 0`), `dealerId` is reassigned to the remaining player immediately before the removed dealer in clockwise seat order (the predecessor: post-splice index `(i - 1 + n) % n` for removed index `i`). This keeps `startNextRound`'s clockwise rotation landing on the next remaining player after the original dealer instead of skipping one; with no players left `dealerId` is left unchanged.
  4. With 2 or more active players remaining, the round/match continues; scores of remaining players (to500) persist. With fewer than 2, the round aborts (`aborted`): no winner/points for that round; the server returns the room to `lobby` with the remaining player(s) seated.
- In result phases (`roundOver`, `matchOver`, `aborted`), `currentPlayerId`, `roundResult.winnerId`, and `roundResult.matchWinnerId` are historical and may still name a removed player; `removePlayer` only re-anchors `dealerId` and drops the removed player's `scores`/`hands` entries. These historical fields are not repaired (and the round on record keeps its original winner).
- Host may remove a player at any time in lobby, and only **offline** players during a round or results. Players can always remove themselves (Leave room). Removed players' tokens are invalidated; their seats disappear and seats do not auto-fill mid-game.

### 6.10 Server-side auto-play policy

When the current actor is offline past the grace period and at least one other player is online, the DO plays for them using the engine's deterministic policy (`autoPlay`):

- `chooseColor` pending → most common printed color in hand (tie-break red, yellow, green, blue).
- Penalty pending → always **accept** (draw the count); never stacks; challenges never.
- Post-draw decision → play the drawn card if playable (with the choices below), otherwise `passTurn`.
- Normal turn → play the best simple card if any: prefer number cards (lowest value first), then Skip/Reverse/Draw Two, then Wild, then Wild Draw Four; wild color = most common printed color remaining in hand after removing the wild (ties red, yellow, green, blue); 7 with 7-0 and 3–4 players → swap with the opponent holding the fewest cards (tie: next in direction). If nothing is playable, draw; then continue the same turn if the drawn card is playable.
- After any play that leaves one card, immediately `callUno` if enabled.
- The DO repeats auto-play turns while consecutive actionable players are offline past their grace and at least one online player remains (bounded loop per alarm, rescheduling if needed), so one disconnected player cannot stall the table.

## 7. Architecture

### 7.1 Repository layout

```
UNO/
├── package.json                 # pnpm workspaces root scripts (dev, test, typecheck)
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── docs/superpowers/specs/      # this design doc (+ plan later)
├── packages/
│   ├── engine/                  # pure TS rules engine (no IO, no runtime deps)
│   │   ├── src/{deck,state,actions,cards,scoring,view,autoplay,rng}.ts
│   │   └── test/                # Vitest unit/property tests
│   └── protocol/                # zod schemas + shared message/view types (imports engine types)
├── apps/
│   ├── server/                  # Cloudflare Worker + RoomDO
│   │   ├── src/index.ts         # Worker fetch router: WS upgrade, health
│   │   ├── src/room-do.ts       # RoomDO (hibernatable WebSockets, storage, alarms, presence)
│   │   ├── wrangler.jsonc
│   │   └── test/                # @cloudflare/vitest-pool-workers integration tests
│   └── mobile/                  # Expo app (Android)
│       ├── app/{_layout,index,room/[code]}.tsx
│       ├── src/{theme,components,game,net,store,storage}
│       ├── app.json             # portrait, Android package placeholder com.uno.game
│       └── eas.json             # preview (APK) + production profiles
```

Every package is TypeScript strict; `pnpm -r typecheck` and `pnpm -r test` at root.

### 7.2 `packages/engine` — pure rules core

- **Pure, deterministic reducer.** No timers, no randomness beyond a seeded PRNG whose state lives inside `GameState` (e.g., mulberry32/xoshiro; server supplies a fresh 32-bit seed from `crypto.getRandomValues` each round). Same state + action → same result; tests pin seeds.
- **Exports:**
  - `createMatch({ players: {id, name}[], config, seed, dealerId? }) → GameState` (starts round 1)
  - `startNextRound(state, seed) → GameState` (from `roundOver`, preserving scores; rotates dealer)
  - `reduce(state, actorId, action) → { ok: true; state; events } | { ok: false; error: { code, message } }` for actions: `playCard {cardId, chosenColor?, swapTargetId?}`, `drawCard`, `passTurn`, `callUno`, `catchUno`, `acceptPenalty`, `challengeWild4`, `chooseColor {color}`.
  - `removePlayer(state, playerId) → { state, events }`
  - `autoPlayActions(state) → Action[]` (deterministic policy above; server loops until turn/decision changes)
  - `toPlayerView(state, viewerId): PlayerGameView` — builds the sanitized per-recipient view (hidden-info boundary), including computed hints: `playableCardIds`, `stackableCardIds`, `canDraw`, `canPass`, `canArmUno`, `canCallUnoNow`, `canCatchUno`, `canAcceptPenalty`, `canChallenge`, `drawnCardId`, `pending`, `unoWindow`, `jumpInOpen`. Hints are advisory UI data; `reduce` re-validates everything.
  - `toPublicEvents(viewerId, events): PublicEvent[]` — sanitizes engine events per recipient for the wire.
  - `cardPoints(card)`, `playableCardIds(state, playerId)`.
- **State shape (logical fields):**

```ts
GameState = {
  config: RulesConfig            // toggles + matchMode
  players: Player[]              // seat order: { id, name, hand: Card[], score: number }
  phase: 'playing' | 'roundOver' | 'matchOver' | 'aborted'
  round: number
  dealerId: string
  currentPlayerId: string        // actor who must act/decide now
  direction: 1 | -1
  drawPile: Card[]               // top = end of array
  discardPile: Card[]            // top = last element
  activeColor: Color
  turn: { hasDrawn: boolean; drawnCardId: string | null }
  pending:
    | null
    | { kind: 'chooseColor'; playerId: string }                       // initial Wild flip
    | { kind: 'penalty'; responderId: string; count: number;
        topKind: 'draw2' | 'wild4';
        challenge?: { sourceId: string; guilty: boolean } }           // challenge only for a fresh normal-lead +4
  unoWindow: { playerId: string } | null
  armedUno: boolean              // current player armed UNO with 2 cards
  jumpInOpen: boolean
  lastActorId: string | null     // who played the top card (for jump-in exclusion)
  rngState: number
  roundResult: RoundResult | null // winner, points, revealed hands, all scores, matchWinnerId?
}
```

- **Events** returned by `reduce` are the animation/audit trail (`cardPlayed`, `cardDrawn`, `turnChanged`, `unoWindowOpened`, `unoCalled`, `unoCaught`, `penaltyCreated`, `penaltyAccepted`, `stacked`, `challengeResolved`, `handsSwapped`, `handsRotated`, `chooseColor`, `roundEnded`, `matchEnded`, `playerRemoved`, `roundAborted`, …). `toPublicEvents` maps them per recipient and strips hidden card identities (drawn cards are only named to their owner; challenge events never carry hand cards).
- **RoundResult:** `{ round, winnerId, roundPoints, scores: Record<playerId, number>, hands: Record<playerId, Card[]>, matchWinnerId?: string }`; revealed hands are public only once the round has ended.
- **Auto-play** lives here as a pure selector (`autoPlayActions`) so it is unit-testable with the same seeds as normal play.

### 7.3 `packages/protocol`

- Zod schemas for every client→server JSON message, discriminated by `t`, with inferred TypeScript types; server→client messages and views are typed-only TypeScript interfaces. The DO validates every client frame with the schemas, and the app uses the shared types for server frames.
- Engine action schemas reuse the engine's action types/schemas so invalid payloads never reach the reducer.
- Shared constants: limits (name 1–16 chars, 2–4 players), error codes, timing constants (below).

### 7.4 `apps/server` — Worker + RoomDO

**Worker (`index.ts`)**

- `GET /health` → `{ ok: true }`.
- `GET /api/rooms/:code/ws` → validate code format (`/^[A-HJ-NP-Z2-9]{6}$/`-style unambiguous alphabet), require `Upgrade: websocket`, forward the request to `env.ROOM.getByName(code).fetch(request)`. Anything else → 404/426 JSON. The DO's `fetch` exists only for this WebSocket handshake (the documented DO WebSocket exception); all room logic runs in DO WebSocket handlers, not an HTTP/RPC surface.
- `wrangler.jsonc`: `name: "uno-server"`, `compatibility_date` at implementation date, DO binding `ROOM → RoomDO`, migration `v1` with `new_sqlite_classes: ["RoomDO"]`, observability logs + traces enabled. No KV/D1/R2, no secrets.

**RoomDO (`room-do.ts`)**

- Extends `DurableObject<Env>`. The source of truth is a single snapshot in DO storage (`room` key) plus WebSocket attachments for connection identity (≤ 16 KB, `{ playerId, connId }`). Every message, close, and alarm handler reloads the snapshot from DO storage; there is no in-memory state cache and no `blockConcurrencyWhile` state load. Messages, closes, and alarms are serialized through one in-process promise queue.
- **Storage model:** snapshot of server room state:
  - `code`, `phase` (`lobby | playing | roundOver | matchOver`), `hostId`, `createdAt`, `lastActivityAt`, `expiresAt`
  - `seats`: `{ id (playerId), tokenHash, name, joinedAt, score? }[]` (score mirrored from engine or read from engine state)
  - `engine: GameState | null` (null in lobby)
  - `seq`: monotonically increasing view version (increment on every accepted mutation/broadcast)
  - `players`: `{ id, online, offlineSince: number | null, lastSeenAt }` presence metadata
- **Persistence rule:** compute the next snapshot purely (engine reduce + server bookkeeping) → `await ctx.storage.put('room', next)` → update alarms → broadcast personalized views. Never broadcast before the write succeeds.
- **WebSocket lifecycle (Hibernation API):**
  - `fetch`: create `WebSocketPair`, `ctx.acceptWebSocket(server)` for the server end, `server.serializeAttachment({ playerId: null })`, return 101 with the client end. Optionally set `setWebSocketAutoResponse` for a raw protocol-level ping/pong but all presence uses app-level heartbeats.
  - `webSocketMessage(ws, raw)`: parse + zod-validate; rate-limit/guard (ignore oversized frames; invalid JSON → `error`). Unbound socket (`playerId: null`) may only send `join`. Bound sockets route to handlers. Any valid message from a player updates `lastSeenAt` and restores `online=true` if it had been marked offline (broadcast presence change).
  - `webSocketClose(ws, code, reason)`: if the socket's attachment matches a player and no newer socket exists for them, mark offline (`offlineSince=now`), schedule alarms, broadcast presence. Reply with close per docs (`ws.close(code)` for valid codes; else plain `ws.close()`).
  - `webSocketError`: treat like close cleanup.
  - On reconnect: a new socket `join` with a valid token binds the attachment to the player, closes any previous socket for that seat (code 4001 "replaced"), marks online, sends `joined`/`state`.
- **Alarms:** one alarm per DO (`setAlarm` replaces). After every event, recompute the **next wake-up** among:
  - `offlineAt = lastSeenAt + 45_000` for online players (heartbeat expiry → mark offline)
  - `autoPlayAt = offlineSince + 15_000` for the current actor if offline and ≥ 1 other player online
  - `hostTransferAt = hostOfflineSince + 30_000` while host offline and another online
  - `expiresAt` (room expiry; refreshed on activity to `now + 24h`)
  `alarm()` processes due items in order (heartbeat expiry, host transfer, auto-play, expiry), persists, broadcasts, then sets the next alarm. The alarm is always scheduled to the next deadline (`expiresAt` at latest); `deleteAlarm()` runs only when the room is deleted.
- **Presence & heartbeats:** clients send `hb` every 20 s while foreground. WS close marks offline immediately; missing heartbeats mark offline after 45 s (catches backgrounded/suspended sockets). Any message restores online. Auto-play runs at `offlineSince + 15 s` only when at least one *other* player is online (game pauses if everyone is offline).
- **Auto-play execution:** at each auto-play step, call `autoPlayActions(state)`; loop `reduce` until either the actionable player changes to someone online or the round/phase ends (cap ~50 actions per alarm; if still needed, reschedule an immediate alarm). Broadcast after the batch (or after each engine action? Play animations matter: emit events for the batch in order; client can queue animations, or broadcast per step — simplest: compute final state of the auto-play batch but include ordered events; document that batch events replay animations).
- **Privacy:** every broadcast is personalized via `toPlayerView(engine, playerId)` and `toPublicEvents(playerId, events)` — hands only for self, `playableCardIds` only for self; challenges never reveal opponent cards; opponent hands appear only in `roundResult.hands` after round end. Never send token hashes, other tokens, or the draw pile order.
- **Commands (message routing):**
  - Socket-level: `join { name?, token?, create? }`, `hb`, `sync` (reply with current `state`).
  - Lobby: `updateSettings { patch }` (host only, lobby only, validates values), `startGame` (host, 2–4 players → `createMatch` with fresh seed, phase `playing`), `removePlayer { playerId }` (host), `leaveRoom` (self; any phase), `closeRoom` (host; closes sockets 4000 and `deleteAll()`).
  - In-game engine actions: `action { action }` — mapped to `reduce` (or `removePlayer` for leaving mid-round). On validation error reply `error { code: 'illegal_action', message }` without changing state.
  - Results: `startNextRound` (any player, phase `roundOver`; requires at least 2 seated players else `not_enough_players`; fresh seed), `rematch` (any player, phase `matchOver`; resets match with current seated players, fresh seed), `backToLobby` (host, phase `roundOver`/`matchOver`; engine → null, keeps seats/settings; scores cleared or kept for display? cleared — new match settings apply), `leaveRoom` during active round → engine `removePlayer` + seat removed; if `aborted` phase → lobby with remaining seats.
- **Room creation/tokens:** `join` with `create: true` and unbound socket: if no snapshot exists → create room, first player is host, issue token (random 32 bytes base64url, store SHA-256 hash), return `joined { token, view }`; if snapshot exists → `error room_exists`. Join without create: requires existing room; with `token` → lookup by hash (reclaim seat even mid-game; invalid → `bad_token`); without token → allowed only in lobby with < 4 seats; else `game_in_progress` / `room_full`. Normalize names (trim, strip control chars, collapse spaces, 1–16 chars, reject empty) → `invalid_name`. Player IDs are server-generated UUIDs.
- **Codes:** case-insensitive normalized uppercase; DO id = `getByName("room:" + code)`.
- **Logging:** minimal structured error logging for handler failures and auto-play failures, without tokens, names, or message bodies.
- **Timing constants:** heartbeat interval 20 s (client), heartbeat stale 45 s, auto-play delay 15 s, host transfer delay 30 s, room expiry 24 h after last activity, socket keepalive/backoff on client 0.5 s → 8 s with jitter.

### 7.5 Wire protocol (summary)

All frames are JSON objects with a `t` discriminator; every schema is strict (unknown keys rejected). Full schemas and inferred types live in `packages/protocol`. The 2026-12-27 amendment adds `useItem` / `respondItem` client messages and `pendingItems`, `walletPenalties`, `players[].nextRoundExtraCards` to `RoomView` (see `2026-12-27-uno-shop-and-polish-design.md` §5).

- **Client → server:**
  - `{ t: 'join', name?: string, token?: string, create?: boolean }`
  - `{ t: 'hb' }`, `{ t: 'sync' }`
  - `{ t: 'updateSettings', patch }` — patch keys are the 9 rule booleans + `matchMode` (`'single' | 'to500'`); unknown keys rejected
  - `{ t: 'startGame' }`, `{ t: 'action', action }` — engine `Action` union: `playCard { cardId, chosenColor?, swapTargetId? }`, `drawCard`, `passTurn`, `callUno`, `catchUno`, `acceptPenalty`, `challengeWild4`, `chooseColor { color }`
  - `{ t: 'startNextRound' }`, `{ t: 'rematch' }`, `{ t: 'backToLobby' }`
  - `{ t: 'removePlayer', playerId }`, `{ t: 'leaveRoom' }`, `{ t: 'closeRoom' }`
- **Server → client:**
  - `{ t: 'joined', token?, seq, view }` — `token` present only for a newly created seat
  - `{ t: 'state', seq, view, events }` — full personalized view every time anything changes (reads are idempotent; client replaces state); `events: PublicEvent[]` is the sanitized event list
  - `{ t: 'error', code, message }` — human-readable message for toasts; `ErrorCode` = `'bad_message' | 'not_joined' | 'already_joined' | 'room_exists' | 'room_not_found' | 'room_full' | 'game_in_progress' | 'invalid_name' | 'bad_token' | 'not_host' | 'wrong_phase' | 'not_enough_players' | 'illegal_action' | 'unknown_player' | 'player_online'` (engine reducer failures surface as `{ code: 'illegal_action', message: engineError.message }`)
  - `{ t: 'closed', reason }` — sent before socket close; `ClosedReason` = `'left' | 'removed' | 'host_closed' | 'expired' | 'replaced'`
- **Socket close codes:** `replaced` 4001, `removed` 4002, `left` 1000, `host_closed` 4000, `expired` 4000.
- **RoomPhase:** `'lobby' | 'playing' | 'roundOver' | 'matchOver'` (`aborted` from the engine is mapped back to `'lobby'` with `engine = null`).
- **RoomView** (per recipient): `{ code, phase, hostId, settings: RulesConfig, players: RoomPlayerInfo[], you: { id, name, isHost }, game: PlayerGameView | null, autoPlayInMs: number | null }`; `RoomPlayerInfo` = `{ id, name, isHost, online, cardCount, score }`. `game` is null in lobby; `autoPlayInMs` is the remaining ms until the server auto-plays for the current offline actor when at least one other player is online and `phase === 'playing'`, else null.
- **Engine views:** `view.game` is the engine's `PlayerGameView` built by `toPlayerView(engine, viewerId)`; `state.events` is built by `toPublicEvents(viewerId, events)`. Those are the only paths from engine state/events to the wire (privacy rules above are binding: never send other hands, draw pile order, or tokens/hashes; pending challenge views hide `guilty`/`sourceId`; resolved `challengeResolved` events include only `challengerId`, `sourceId`, `guilty`, `drawn` for all recipients).
- **Reconnect flow:** open WS → `join { token }` → server rebinds socket, closes any previous socket for that seat (`closed { reason: 'replaced' }` + close 4001), replies `joined` (no `token`) and `state` with full view → client replaces local state. If WS stays open through backgrounding, on foreground client sends `hb` (+ `sync` if it missed messages — it can always `sync`; state is small).

### 7.6 `apps/mobile` — Expo app

- **Stack:** Expo SDK (latest stable at implementation), TypeScript strict, Expo Router, React Native Reanimated, React Native SVG, `@react-native-async-storage/async-storage`, `expo-haptics`, `expo-crypto`, `expo-clipboard`, `expo-font` with bundled Archivo Black + Space Grotesk (via `@expo-google-fonts/*` or local font files), `react-native-safe-area-context`, `react-native-screens`, `zustand`. No UI kit; components are built in Paper & Ink.
- **App config:** `name: "UNO"`, `slug: "uno"`, portrait orientation, `userInterfaceStyle: "light"`, Android package placeholder `com.uno.game`, edge-to-edge handled with safe-area views, status bar dark icons on paper. App icon + splash: Paper & Ink ink-on-paper "UNO" wordmark with yellow swipe (simple generated assets or SVG export at implementation).
- **Networking (`src/net`):** `RoomSocket` class + hook:
  - Base URL from `EXPO_PUBLIC_SERVER_URL` (e.g., `https://uno-server.<subdomain>.workers.dev` or LAN URL in dev; http→ws, https→wss). Android device dev note: `wrangler dev --ip 0.0.0.0` + laptop LAN IP, or deploy a dev Worker; emulator uses `10.0.2.2`.
  - `connect(code)`, `send(msg)`, exponential-backoff reconnect with jitter, 20 s heartbeat while foreground (AppState), `sync` on foreground/reconnect, connection status in store, last `seq` ignored for ordering (full snapshots; a `state` with seq ≤ current can be dropped if identical? simply accept latest).
  - Sends `join` with token (rejoin) or name (+create flag) on every open. On `joined`, saves token+code to AsyncStorage.
- **Stores (`src/store`):** Zustand slices: `profile` (name, recent room token), `session` (socket status, room view, code, self id, error/toast queue, transient challenge verdict modal data?, animation event queue). Pure selectors derive prompts/sheets from `PlayerGameView` (e.g., `derivePrompt(view)` → copy + action buttons) so interaction logic is unit-testable without rendering.
- **Screens:** Home, Lobby, Game table, overlays as specified in §5.4; all in `app/room/[code].tsx` switching on `view.phase`/presence, with an error/fallback screen for lost room. Sheets implemented with RN `Modal` (slide-up) + Reanimated; back button closes sheet first.
- **Card rendering (`src/components/CardView.tsx`):** Offset Press card as a memoized component driven by `{ card, size: 'hand' | 'discard' | 'mini', state: 'default' | 'playable' | 'dim' | 'selected' | 'lifted' }`. Layers: offset hard shadow View → face View (suit color, 2 px ink border, radius) → inner cream keyline → rotated oval layer (`react-native-svg` ellipse with dot-pattern fill using `<Pattern>`/circles and stroke) → center glyph (Archivo Black text or SVG icon/pinwheel) with offset shadow (text-shadow via duplicate offset Text for numerals; SVG offset copy or drop-shadow-free second path for icons) → corner indices. Card back variant with tilted "UNO" ring. Hit test: Pressable wrapper with hitSlop; overlapping hand uses z-index/rise on selection.
- **Hand (`src/components/Hand.tsx`):** horizontal `ScrollView` of overlapping cards (negative margins, compute overlap from card count/width; scrolls once cards exceed available width), playable cards translateY −10, selected −18; tap logic as in §5.4; `Layout` animations on reorder/removal; respects `playableCardIds`/`stackableCardIds`.
- **Table & seats (`Seat`, `TableCenter`, `PromptBar`, `PenaltyBanner`).**
- **Sheets:** `ColorPickerSheet`, `SwapTargetSheet`, `RoundResultSheet`, `MatchResultSheet`, `ChallengeRevealModal`, `MenuSheet`, `ConfirmDialog`, `RulesPanel` (lobby), `HowScoringNote`.
- **State resilience:** while disconnected, overlay blocks interaction; fatal errors navigate Home with a message; toast queue for `illegal_action` errors (rare; state re-render usually explains).
- **Accessibility:** labels/roles as in §5.5; test with TalkBack + fontScale 1.3.

### 7.7 Failure modes and guarantees

- **Duplicate/replayed/racing actions:** DO processes messages sequentially; actions failing validation return `illegal_action` and do not mutate. First valid action in a race (jump-in, UNO catch, simultaneous plays) wins; the other client receives the fresh state with an error toast.
- **Code updates / DO eviction / hibernation:** all room state is in DO storage; socket identity is in attachments; handlers never rely on in-memory data that isn't reloaded in the constructor. Code updates may disconnect sockets (per Cloudflare docs) — clients reconnect with tokens and resync.
- **Mutable-state bugs:** reducer and view builder are pure; the DO follows persist → assign → broadcast; a crash between put and broadcast leaves consistent state that clients get on next sync/reconnect.
- **Storage limits:** single JSON snapshot well under DO value limits (a room is a few KB; < 200 KB worst case); 108 card IDs only.
- **Abuse:** private codes; validation of all frames; max 4 bound players per room; unknown/tokenless actions rejected; heartbeats rate-limited implicitly by frame size caps (ignore non-`hb` spam? no explicit rate limiter in v1 — not a public service).

## 8. Testing and verification

- **Engine unit tests (Vitest):** table-driven rule coverage:
  - deck composition, deal, all initial-card cases (Wild, Wild Draw Four loop, Skip, Reverse, Draw Two, number) for 2/3/4 players; dealer rotation.
  - matching rules, wild color choice, voluntary draw, post-draw play/pass, non-playable auto-pass, draw-until-playable, reshuffle and zero-card edge.
  - every action card in 2/3/4 players (skip, reverse, draw2, wild, wild4); 2-player reverse/skip/draw behavior.
  - challenge: accept/guilty/innocent, verdict without revealing opponent cards, color stands, challenge-off legality blocking and immediate penalty, no challenge on last-card +4.
  - stacking matrix: all 16 combinations of the four stack switches across +2/+4 leads and chains, auto-accept when no option, counts, colors, challenge cancellation.
  - UNO: arm, late call, catch, window closing on any action, catch penalty, off switch, 7-0 suppression, auto-play calls.
  - 7-0: 7 swap with forced/selected targets, 0 rotation both directions, last-card 7/0 non-win, empty-hand continuation, UNO suppression.
  - jump-in: eligibility, identical-card matching, turn/effects from jumper, chaining, exclusions (+2/+4/wild/7-0 on/pending/after draw), rejection for non-current players.
  - scoring: card values, last-card +2/+4 draw counted, round result hands, to500 match win/multiple rounds, single-round default, rematch/new round dealer rotation.
  - removal: turn advance, pending voiding, < 2 players abort, scores persistence.
  - auto-play: policy choices across states, terminates, always legal; a seeded simulation of thousands of random legal games asserting invariants: 108 cards conserved (hands + draw + discard), activeColor always valid, hand sizes ≥ 0, current actor always active, no negative pile, phase transitions valid, action count bounded (no infinite loops).
  - view privacy: no opponent-hand leakage for every state fixture, including challenge results; hints match reducer legality.
  - Deterministic PRNG: fixed seeds reproduce identical games.
- **Server integration tests (`@cloudflare/vitest-pool-workers`):** DO + Worker with real WebSockets:
  - create room, 4 joins, 5th rejected, lobby settings/start, illegal non-host settings, full game flow between 2–4 test clients to round/match end.
  - privacy assertion on frames (opponent hand fields absent).
  - reconnect with token (mid-game), bad token, replaced socket, host leave transfer.
  - presence: heartbeat expiry, auto-play after grace only when another player online, pause when all offline (fake timers or short test-configured timings), alarm scheduling.
  - room expiry alarm cleans storage; closeRoom closes sockets; aborted round returns to lobby.
  - validation: malformed frames, oversized payloads, wrong-phase commands.
- **Client verification:** unit tests with `jest-expo` + React Native Testing Library for pure helpers (prompt derivation, playable/select logic, reconnect/backoff state machine, token storage fallback) and key components (Hand tap-select-play, prompt bar copy, sheets). TypeScript strict typecheck. Manual Android checklist on two devices/emulator: create/join by code, full official round, each toggle set, wild/7/+4/challenge/UNO flows, airplane-mode disconnect → auto-play → reconnect, background/foreground, host transfer, room expiry message, TalkBack pass, fontScale 1.3, small phone (≈ 360 dp width) and large phone.
- **Definition of done for a build:** `pnpm -r typecheck`, engine + server + client test suites green; Worker deployed; APK built and installed; a complete match played on two physical/emulated Android devices using the deployed server.

## 9. Delivery and operations

- **Workspace/CLI:** pnpm workspaces; Node 22+; Wrangler; Expo CLI / EAS CLI.
- **Server deploy:** `wrangler deploy` in `apps/server` (Cloudflare account login required once). No secrets or bindings besides the DO. Config with `new_sqlite_classes` migration, observability logs + traces. Health check `GET /health`.
- **App config:** `EXPO_PUBLIC_SERVER_URL` set in `.env` per environment (dev URL / production worker URL). Dev: Expo Go or dev build on device; production install: `eas build -p android --profile preview` (APK) or local Gradle build; install APK on devices. EAS/Expo account login needed for cloud builds.
- **Costs:** Cloudflare free tier sufficient (heartbeats + game actions are ~tens of thousands of requests per active hour worst case; a 4-person circle stays far inside the daily free allowances; $5/mo Workers Paid is optional headroom). EAS free tier covers occasional Android builds.
- **Privacy/ops:** no analytics SDK, no cookies, no user data beyond display name + token hash in ephemeral DO storage, auto-deleted 24 h after inactivity. Worker logs: room lifecycle/errors only, no tokens or message bodies.

## 10. Suggested build order

1. **Workspace + engine:** monorepo scaffold, `packages/engine` with full rules/toggles, seeded RNG, auto-play, view builder, exhaustive tests.
2. **Server:** `packages/protocol`, Worker + `RoomDO` (hibernatable WebSockets, snapshot persistence, presence/heartbeat/alarms, auto-play, host rules, expiry), integration tests.
3. **Mobile foundation:** Expo app scaffold, fonts/theme tokens, Offset Press `CardView` + card back, Home screen, socket client, profile storage.
4. **Lobby:** create/join/rejoin, seats/presence, rules panel/settings, start game.
5. **Game table:** seats, center piles/color/direction, hand interactions, prompt bar, draw/play/pass, wild color sheet, 7-0 sheet, penalty tray, challenge flow/reveal, UNO arm/call/catch.
6. **Results & lifecycle:** round result, match result, next round, rematch, back to lobby, leave/remove/close, aborted-round handling.
7. **Resilience & polish:** reconnect UX, offline countdown/auto-play visibility, animations, haptics, accessibility pass, app icon/splash, error/empty states.
8. **Ship & playtest:** deploy Worker, build preview APK, two-device playtest (official rules + a house-rule session), fix findings, produce the installable APK.

## 11. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Rule-interaction bugs (stacking × challenge × jump-in × UNO × 7-0) | Explicit precedence rules (§6.8), exhaustive engine matrix tests, seeded random-play invariants, server-authoritative validation |
| Android background/kill behavior differs by OEM; sockets silently die | Heartbeats + 45 s stale detection, WS close detection, explicit reconnect/resync with tokens, auto-play grace so a flaky phone never stalls the table |
| Race conditions (jump-in, UNO catch, simultaneous plays) | Single-threaded DO serialization, full-state broadcasts, explicit `illegal_action` + resync |
| Hibernation/local dev differences | Stateless handlers restored from storage + attachments; test reconnects and code-update behavior on deployed Worker |
| Card rendering performance (SVG halftone/dots per card, animations) | Memoized `CardView`, static SVG patterns, transform-only animations, test on a low-end Android device; degrade halftone density if needed |
| Mis-taps with overlapping hand cards | Tap-to-select then tap-to-play, lifted selection, generous hit areas, clear prompt copy |
| Losing hidden info or trusting the client | `toPlayerView` is the single sanitization boundary; server validates every action; view-privacy tests |
| Account/deploy friction (Cloudflare login, EAS build) | User logs in once when deploying/building; fallback local Gradle build or Expo Go for early dev; document commands |
| Name/trademark if distributed publicly | Original art only; revisit app name/branding before any public release |

## 12. Calls made on the user's behalf (override any of these)

1. **Deck:** classic 108-card deck only (no Swap Hands / Shuffle Hands / Customizable / Overtake cards); 2–4 players.
2. **Match default:** single round by default; First to 500 is a room option; single-round results still show card points.
3. **Identity:** no accounts; display name + 6-char code; device token for reconnect; host auto-transfers after leave or 30 s offline.
4. **Timings:** heartbeat 20 s; offline after socket close or 45 s without heartbeat; auto-play 15 s after offline (only if someone else is online); room expires 24 h after last activity.
5. **No move timer** for connected players; host can remove offline players mid-game.
6. **UNO timing:** arm with 2 cards on your turn, late call after playing to 1; catch window closes on the next game action; 7-0 hand changes never trigger UNO; auto-play calls UNO.
7. **+4 guilt definition:** holding a non-wild card printed in the previous active color (Wild cards do not count as color matches — classic rule). With challenge off, the app blocks illegal +4 plays rather than allowing silent bluffing.
8. **7-0:** playing 7/0 as your last card never wins; empty hands created by swaps/rotations are not winners and simply draw on their turn; 2-player 7 swap is automatic.
9. **Jump-in scope:** identical number/Skip/Reverse only; excludes Wild, +2, +4, and 7/0 while 7-0 is on; unavailable during any penalty/challenge/post-draw decision.
10. **Stacking:** stacked penalty cards ignore color; +4 still requires a color; stacking cancels challenge for that chain; last-card stacking not allowed because the round ends first.
11. **Voluntary draw / draw-until-playable:** always allowed to draw on your normal turn; after drawing you may play only the drawn card or pass; draw-until-playable applies to every draw when enabled.
12. **Leaving mid-round:** hand returns to the draw pile; pending decisions involving the leaver are voided; fewer than 2 players aborts the round back to lobby.
13. **Any player** may start the next round / rematch; host alone controls settings, removals, back-to-lobby, closing the room.
14. **Tooling:** pnpm monorepo; Expo Router + Zustand + Reanimated + react-native-svg + AsyncStorage + expo-haptics/crypto/clipboard; custom in-code cards; Vitest + workers pool tests + jest-expo/RNTL for client helpers.
15. **App shell:** English only, portrait locked, light theme only, no sounds (haptics yes), no analytics; Android package placeholder `com.uno.game`; original Paper & Ink cards/wordmark.
