# UNO mobile app

Android client for the private UNO table: a portrait Expo app rendered in the
Paper & Ink / Offset Press visual language, talking to the Cloudflare Worker +
Durable Object server in `apps/server` over a single WebSocket per room.

Online room rules are enforced server-side: the app renders `RoomView` /
`PlayerGameView`, sends intents (`playCard`, `drawCard`, `callUno`, …), and
never computes legality, hidden hands, or card draws locally. Offline
**Training** is the exception — it runs the shared `@uno/engine` reducer
on-device against one bot (see Training (offline) below).

## Appearance

The app supports **Light**, **Dark**, and **System** appearance, with System as
the default (it follows the phone's color scheme unless overridden). A shared
System / Light / Dark toggle appears on Home below the Join panel and in the
room Menu under "Appearance", so appearance can change mid-room. The Menu's
Appearance section also holds the `Sound` toggle (see Sound & mute). The theme
choice is saved on device in AsyncStorage under `uno.theme.preference`;
unreadable or invalid values fall back to System.

Light is the original Paper & Ink look. Dark is inverted Ink & Paper: warm
charcoal paper (`#161513`), dark panels (`#24211C`), warm cream ink (`#F2EBDD`),
pure black hard shadows, and a dark splash screen (`assets/splash-icon-dark.png`).
Cards (Offset Press faces and backs), suit colors, the yellow highlighter, and
seat tints stay identical in both themes.

## Rules

Matches are always a single round: the game ends as soon as one player empties
their hand, and the result sheet shows the winner (`X wins!`), round scores
(on a normal win the winner earns the sum of opponents' remaining cards; a
2-player forfeit credits the forfeiter's hand points + 100, see Online rooms),
`Rematch`, and `Back to lobby` for every online player. 7s and 0s are ordinary
number cards.

The lobby Rules panel has **8 switches** and shows an "Official rules" badge
when the settings match the defaults; the host can change them or use
`Reset to official`, while other players see the panel read-only:

- Stack +2 on +2
- Stack +4 on +4
- Allow +4 on +2
- Allow +2 on +4
- Jump-in
- Draw until playable
- Wild Draw Four challenge (on by default)
- Call UNO (on by default)

**Pending penalties:** every non-winning +2 or +4 pauses play for the
responder, even when they hold no stackable card and even when the Wild Draw
Four challenge is off. The penalty tray always shows `Take +N` (draw the
accumulated cards and lose the turn), adds `Challenge` only when a +4 is
challengeable, adds `Shield (n)` during online play when the responder owns a
Shield, and shows `or stack a +2 / +4` when they hold a stackable card. A +2/+4
played as the last card still ends the round immediately: the next player draws
the bonus cards during scoring, with no pending decision and no Shield. In
Training the bot accepts pending penalties as before, and Shield is hidden.

**Last-used rules:** each explicit host rule change in the lobby (including
`Reset to official`) is saved on-device in AsyncStorage under `uno.rules.last`
(invalid or missing values fall back to no saved rules). When the host creates
a new online room, the saved rules are auto-applied once after joining if they
differ from the room's initial defaults. Joining another host's room, rematch,
host transfer, and Training never overwrite or apply the saved rules; the
server keeps a room's rules across `Rematch` and `Back to lobby` as before.
Training always uses `OFFICIAL_RULES`.

## Online rooms: offline wait and forfeit

Online auto-play is gone: nobody plays cards for an absent player. When the
current actor's seat is offline, the table waits at that turn. The prompt
shows `<name> is offline — waiting for them (stops in Ns)` and the seat shows
`stops in Ns` (up to 60 seconds, `OFFLINE_ABORT_MS` on the server). A reconnect
resumes the same match and clears the wait; if the 60 s wait expires, the match
aborts back to the lobby with every seat still present, no result sheet, no
round points, and no wallet changes. Backgrounding the app counts as offline
once the server detects it (socket close, or the 45 s heartbeat-stale check),
and the wait keeps running even if every seat is offline. Hosts can still
remove offline players from the Menu, and host transfer after 30 s offline
(`HOST_TRANSFER_MS`) is unchanged.

Only an explicit forfeit concedes points. While online and `playing` (not in
Training, and not on the result screen), Menu shows a `Forfeit` action
(disabled while disconnected). It opens the destructive confirm dialog
`Forfeit match?` with confirm label `Forfeit`:

- **2 players:** message `You concede the match. <name> gets your hand points +
  100.` The match ends immediately with the other player as winner; both
  players stay seated and see the result sheet (`X wins!`). The winner gets the
  forfeiter's current hand card points + 100 in their wallet (credited through
  the match-scoped round result, once across reconnects); the forfeiter's
  wallet is untouched.
- **3–4 players:** message `You concede and leave the room. Every other player
  gets your hand points + 100.` The forfeiter is removed from the room (their
  cards return to the draw pile, pending items involving them are dropped, and
  host transfers to the next online seat if needed) and their device returns
  Home with the notice `You forfeited the match` (`forfeited` close reason).
  The match continues for everyone else, and every remaining player receives
  the forfeiter's current hand card points + 100 in their wallet (stored as
  room awards and applied once per device, even across a later reconnect). The
  forfeiter's wallet is untouched.

An offline timeout is **not** a forfeit and awards no points. Forfeit is not
available in Training.

## Points, shop & items

The wallet is **device-local** (AsyncStorage key `uno.wallet`): there are no
accounts and no authoritative server-side balance, and balances, inventory,
permanent boost and penalties are not verified by the server (friends-only trust
model). To show wallet points at the table, each app reports its current local
balance and permanent-boost flag to the room server
(`{ t: 'wallet', points, permanentSpecialBoost }`) whenever it is connected and
synced in an online room and whenever either value changes; the server only
stores and broadcasts those reported values to room members and does not verify
them. Join/rejoin messages also carry the hydrated `permanentSpecialBoost` flag
so a seat's permanent upgrade is known as soon as it joins. Points are therefore
visible to everyone in the room (trust-based). Clearing app data resets the
wallet to 0 points, an empty inventory, and `permanentSpecialBoost: false`.

Wallet shape:

```ts
{
  points: number;
  inventory: Record<'truth' | 'dare' | 'seer' | 'shield' | 'boost', number>;
  permanentSpecialBoost: boolean;
  creditedRounds: string[];
  appliedPenaltyIds: string[];
}
```

Missing inventory keys default to `0`, `permanentSpecialBoost` defaults to
`false`, and old or corrupt stored data is parsed tolerantly. The balance never
goes below 0, and a purchase is only allowed when points cover the price.

- **Table display:** opponent seats show a card count plus a `<points> pts`
  pill (accessibility labels include `, N points`), and the self summary row at
  the bottom of the table shows `You`, your card count, and your local wallet
  balance. Opponents see the last balance your app reported; in Training the
  self summary still shows the local balance (Bot shows `0 pts`), nothing is
  reported, and no points change.
- **Earning points:** winning a round credits the official UNO round points
  for that win (sum of opponents' remaining cards), and a 2-player forfeit win
  credits the forfeiter's hand card points + 100 through the same round result.
  Each match gets a fresh server match id, so every completed win — including
  `Rematch` and new games in the same room — is credited once even across
  reconnects; offline-timeout aborted rounds earn nothing. In 3–4 player
  forfeits, each remaining player is credited the forfeiter's hand card points
  + 100 via room wallet awards (idempotent across reconnects and kept across
  `Back to lobby` / `Rematch`); the forfeiter earns nothing.
- **Catalog** (constants in `src/game/shop.ts`):

  | Item | Price | Kind (`kind`) | Description |
  | --- | --- | --- | --- |
  | Truth | 200 pts | `social` | Ask any player a question they must answer honestly. |
  | Dare | 700 pts | `social` | Challenge any player to do something they cannot refuse. |
  | Seer | 150 pts | `ingame` | See every opponent's current hand once during a match. |
  | Shield | 200 pts | `ingame` | Discard the pending draw penalty aimed at you once during a match. |
  | Special Boost | 250 pts | `boost` | 50% more special cards in the deck for one match. |
  | Permanent Boost | 1500 pts | `permanent` | Permanent 50% special-card boost in every match you play. |

- **Buying:** open the `Shop` button on Home (wallet balance + Shop; browse and
  buy only) or in the Lobby (wallet balance + Shop; buy and use owned items).
  The Shop lists all six entries. Buying a consumable deducts its price and
  adds one to the matching `inventory` count; consumables show `Owned: n`.
  `Permanent Boost` deducts 1500 pts, sets `permanentSpecialBoost` to `true`,
  shows `Owned: Yes`/`No`, is active immediately (no `Use` button), and its
  `Buy` button is disabled once owned. `Buy` is disabled when unaffordable.
- **Using social items (Truth, Dare):** social items are used in the **lobby**
  only. Pick `Use` on an owned item, choose any **other seated player** as the
  target, and type a free-text prompt (trimmed, 1–280 characters; plain text,
  no content filter). Sending consumes one item from the buyer's inventory and
  posts a pending item card visible to everyone in the lobby:
  `buyer → target · Truth/Dare` plus the prompt.
- **Seer (in-game):** during an online match's playing phase, Menu shows an
  `Items` section with `Use Seer (n)` when you own a Seer. Pressing it closes
  the menu and sends `{ t: 'useSeer' }`; it is usable on or off turn and
  captures the opponents' current hands at request time. The server sends a
  private `seer` message only to you, and one Seer is consumed only when that
  message arrives (rejected requests consume nothing). A `Seer` modal then lists
  each opponent by name with their cards (or `No cards`), scrolls for 3–4
  players, and closes with `Close`. Opponents never receive the reveal or any
  notification. The modal clears on close/leave/reset or when play leaves the
  playing phase.
- **Shield (in-game):** when a penalty is pending for you in an online match
  and you own a Shield, the penalty tray shows `Shield (n)` next to `Take +N`.
  Pressing it sends `{ t: 'action', action: { type: 'useShield' } }`.
  When accepted, the pending penalty (a single +2/+4, a challengeable +4, or an
  accumulated stack total) is discarded, nobody draws, and you continue your
  turn under the same top card and active color; one Shield is consumed only
  when a state frame carries `shieldUsed` for you, so rejected or racing
  attempts consume nothing.
- **Special Boost (one-game):** in the Lobby Shop, `Use` appears on an owned
  Special Boost when no boost is active. Pressing it sends
  `{ t: 'activateBoost' }`; the server accepts it only in the lobby and only
  when no seat already has a one-game or permanent boost (so boosts never
  stack and an item is not wasted). It sets your seat's `specialBoost` flag
  and consumes one Boost only when a state frame shows your own seat
  `specialBoost: true`; an error reply clears the pending activation without
  consuming. While active, the lobby shows `Special boost active`, the Boost
  `Use` button is hidden, and the next
  started match uses a table-wide boosted 108-card deck: 48 specials (60
  numbers, 36 actions, 12 wilds) instead of 32 specials, exactly 50% more
  special-card frequency. The one-game flag clears when that match starts, so
  `Rematch` does not keep a one-game boost.
- **Permanent Boost:** buying it upgrades the wallet permanently
  (`permanentSpecialBoost: true`, no `Use` button). The flag is reported on
  join/rejoin and through `wallet` updates, and the server applies the same
  table-wide boosted deck to every future online match you play, including
  rematches; the lobby shows `Special boost active` while a permanent-boosted
  seat is seated. While you own it, the Special Boost item shows
  `Permanent boost active` and its `Use` button is hidden. Leaving removes the
  seat's flag; rejoining reports your hydrated wallet flag again.
- **Confirmation-based consumption:** Seer, Shield and Special Boost consume
  from local inventory only after the server confirms them (private `seer`
  message, a `shieldUsed` event for you, or your own `specialBoost: true`).
  Rejected or disconnected attempts consume nothing. Truth and Dare keep their
  consume-on-send behavior.
- **Resolving:** only the buyer sees `Done` and `Didn't do it` on the pending
  card. `Done` removes the card with no penalty. `Didn't do it` removes the
  card, applies a **−100 point** penalty to the target (floor 0, applied once
  on the target's device; the target sees a toast) and makes the target
  **start the next round with 14 cards instead of 7** (the lobby seat shows a
  `Starts next round with 14 cards` hint). Multiple refusals stack +7 extra
  cards each, up to the server's deck-safety cap; the −100 point penalty still
  applies each time. Pending items left unresolved when the host starts the
  game are dropped without penalty, and items involving a player who leaves or
  is removed are dropped too (forfeiting that seat's extra-card penalty).

## Quick emotes

Online rooms include free quick emotes for reacting without free-text chat.
There are no points or inventory: the tray is a fixed set of nine emotes, in
order: 😂 Laugh (`laugh`), 😭 Cry (`cry`), 😡 Angry (`angry`), 😎 Cool (`cool`),
👏 Clap (`clap`), 🤝 Handshake (`handshake`), GG (`gg`), Oops (`oops`), and 🖕
Middle finger (`middle_finger`, accessibility label `Middle finger`). The
catalog lives in `apps/mobile/src/game/emotes.ts` (`EMOTE_CATALOG`); ids and
timings come from `@uno/protocol` (`EMOTE_IDS`, `EMOTE_COOLDOWN_MS`).

- **Where:** available in online rooms in the lobby and every match phase
  (playing, round over, match over) while connected via compact `☺` emote
  buttons with accessibility label `Emotes`: next to `Shop` in the lobby, next
  to `Menu` in the game table top bar, and next to `Menu` on the match result
  sheet. Each opens the same 3×3 tray sheet. Hidden in Training, and disabled
  when disconnected.
- **Bubbles:** selecting an emote sends it and, on success, closes the sheet
  and shows a bubble near the sender's lobby row, table seat, or result row for
  **2.5 s** (`EMOTE_VISIBLE_MS`). There is one active bubble per player: a newer
  emote replaces that player's previous bubble and restarts its timer (and pop
  animation), and bubbles from different players coexist. Bubbles are ephemeral
  — never stored in room state, not replayed after reconnect/sync, and cleared
  on leave, close, or reset.
- **Cooldown:** one emote per player every **2 s** (`EMOTE_COOLDOWN_MS`),
  enforced locally and authoritatively by the server. Rapid repeats return
  without sending locally; the server rejects them with `illegal_action`
  (`Wait a moment before sending another emote`) and broadcasts nothing.
- **No extra effects:** no sound cue, no haptic, no moderation filter, and no
  free-text chat. Emote frames are broadcast to active bound sockets
  (including the sender) and never change room state, `seq`, or the game view.

## Training (offline)

The Home `Training` panel starts a single-round match against one bot named
`Bot` on the phone, using the Home name field (same 1–16 character validation
as Create/Join). No network or Worker is needed, so it works offline or with
the server down. Rules are always the official defaults from `@uno/engine`
(`OFFICIAL_RULES`) and use the same engine reducer and `autoPlayActions` bot
policy (now used only by Training): lowest legal play, most common color for
wilds, calls UNO when playing to one card, draws/passes when it cannot play,
and accepts pending penalties. Training always uses the standard unboosted
108-card deck (32 specials). The bot takes its turns after a short (~800 ms)
pause.

Training reuses the Game table, animations, sheets, haptics, sound effects,
the draw cue, dark mode, and the result sheet:

- **Online-only controls are hidden:** no room code, no offline/remove-player
  rows, no `Forfeit`, no `Back to lobby`, no `Close room`, no local turn
  notifications, no shop/items, and no quick emotes: no `Shop`, no Truth/Dare
  prompt flows, no Seer or Shield in-game controls, no Special/Permanent Boost
  activation, and no emote button, tray, or bubbles. Menu still shows
  Appearance (theme + `Sound`).
- **Result sheet:** shows `X wins!`, scores, the muted note
  `Training match — no points are earned.`, and `Rematch` only (no `Back to
  lobby`); `Rematch` starts a fresh single-round match against the bot.
- **Leaving:** Menu → `Leave training` confirms with `Leave training?` /
  `Return to Home? Training progress is not saved.` and returns to Home.
- **Wallet and saved state untouched:** no points are earned or lost, no
  inventory, `permanentSpecialBoost` or penalties change, no wallet toasts
  appear, the recent room is not written or cleared, and saved last-used rules
  are not overwritten or applied. The training store is a separate in-memory
  session with wallet sync disabled and no wallet reporting or notifications.

## Play animations

Card movement reads clearly on the table: a played card flies from the tapped
hand card (or the opponent's seat) to the discard pile with a slight arc,
rotation and scale settling into the pile's tilt (the top card swaps in when
the flight lands); cards drawn or taken as a penalty fly from the draw pile to
the acting player's hand/seat one after another, up to four card backs per draw
event. Existing UNO sticker pop, catch shake, sheet slide-ups, result stagger,
and hand reflow remain. With system reduce motion on, flights are skipped.

## Draw cue

When it is your turn and you have no playable card (and the app is connected
and active), the draw pile pulses `1 → 1.06 → 1` (about 900 ms per cycle) and a
haptic nudge fires every 2 seconds (first at 2 s). The cue pauses while the app
is backgrounded and resumes on foreground; it stops as soon as a playable card
appears, your turn ends, you disconnect, or the screen unmounts. With system
reduce motion on, the pulse is skipped and the haptic interval does not run.

## Sound & mute

In-game SFX use `expo-audio` with seven small generated WAV cues in
`apps/mobile/assets/sounds/`:

- `select` — soft card flick when selecting a hand card
- `play` — quick airy swoosh + soft landing tap for any card played or stacked
- `draw` — card sliding off the deck for draws and accepted penalties
- `turn` — two gentle card taps when it becomes your turn or pending decision
- `uno` — crisp card slap + small bright acknowledgment chime for UNO called/caught
- `win` — quick card riffle into a warm ascending chime when you win
- `warning` — low double table thump for penalty/challenge warnings aimed at you

A `Sound` toggle with `On` / `Off` appears on Home next to the theme toggle and
in the room Menu under Appearance; it is on by default, takes effect
immediately, and persists in AsyncStorage under `uno.sound.muted` (`'1'` muted,
`'0'` unmuted). Sound is independent of reduce motion: with reduce motion on,
animations, card flights, the draw pulse, and haptics turn off, but sound still
plays unless you mute it. Event, turn, win, and warning cues and their haptics
are foreground-only: they pause while the app is backgrounded (local turn
notifications still alert in the background). Playback is best-effort and
silently skipped when muted or when audio is unavailable, so it never
interrupts gameplay. The `expo-audio` plugin config disables microphone
permission, Android audio recording, background playback, and background
recording.

## Local turn notifications

The app schedules **local** turn notifications with `expo-notifications`
(there is no push/FCM and no server push). On entering an online room (lobby
or game), the app creates/refreshes the Android channel `Turn alerts`
(`turn-alerts`, high importance, default sound and vibration); notification
permission is requested once (tracked by `uno.notifications.asked`, so it
never re-prompts, and if denied the user must enable notifications in Android
settings). While the app is not active (backgrounded or inactive), a new
demand for you in an online match — your turn, choosing a color, responding to
a penalty, or an available UNO call — schedules one notification titled
`UNO — your turn` with the same prompt text shown in the prompt bar as the
body. Repeated state frames for the same demand do not notify again, the
foreground never notifies, and Training never notifies.

**Limitations:** notifications are generated by the running app process, so
they only arrive while the app is alive and the room socket still receives
state — if the app is killed or the socket is gone, no notification is sent.
They are one-shot local notifications (no notification-center actions or deep
links) and respect Android's notification permission and channel settings.

## Stack

| Layer | Choice | Pinned version |
| --- | --- | --- |
| Runtime | Expo SDK | `expo ~58.1.5` |
| UI | React / React Native | `react 19.3.0`, `react-native 0.88.2` |
| Navigation | Expo Router | `expo-router ~58.1.2` |
| Animation | Reanimated + Worklets | `react-native-reanimated 4.7.1`, `react-native-worklets 0.13.3` |
| Cards / icons | React Native SVG | `react-native-svg 15.16.0` |
| State | Zustand | `zustand ^5.1.1` |
| Persistence | AsyncStorage | `@react-native-async-storage/async-storage 2.2.0` |
| Native helpers | Expo modules | `expo-haptics ~58.0.8`, `expo-audio ~58.0.12`, `expo-notifications ~58.1.12`, `expo-crypto ~58.0.9`, `expo-clipboard ~58.0.4`, `expo-font ~58.0.12`, `expo-splash-screen ~58.0.16`, `expo-constants ~58.0.16`, `expo-linking ~58.0.18`, `expo-status-bar ~58.0.6`, `expo-system-ui ~58.0.7` |
| Layout | Safe area / screens | `react-native-safe-area-context ~5.11.1`, `react-native-screens ~4.31.0` |
| Fonts | Archivo Black + Space Grotesk | `@expo-google-fonts/archivo-black ^0.4.1`, `@expo-google-fonts/space-grotesk ^0.4.1` |
| Tests | Jest + RNTL | `jest-expo ~58.0.18`, `@testing-library/react-native ^14.1.1`, `jest ^30.5.2` |
| Language | TypeScript strict | `typescript ~6.0.3` |

Android-only, portrait locked, Light/Dark/System appearance, English copy. No
accounts, analytics, or remote push. Online rooms enforce rules server-side;
offline training runs the shared `@uno/engine` reducer on-device. Haptics and
animations honor the system reduce-motion setting
(`AccessibilityInfo.isReduceMotionEnabled` / `reduceMotionChanged`); sound
effects have their own persisted mute toggle, and local turn notifications are
scheduled by the app with `expo-notifications`.

## Environment

The server base URL is read at bundle time from `EXPO_PUBLIC_SERVER_URL`
(see `src/config.ts`). Copy the example and adjust it:

```sh
cp apps/mobile/.env.example apps/mobile/.env
```

```dotenv
# apps/mobile/.env
EXPO_PUBLIC_SERVER_URL=http://localhost:8787
```

- **Unset/empty** falls back to `http://localhost:8787`.
- `http://` becomes `ws://`, `https://` becomes `wss://`; a trailing slash is
  stripped.
- `EXPO_PUBLIC_*` values are inlined by Metro at bundle/start time — restart
  Metro with a cleared cache (`pnpm --filter @uno/mobile exec expo start -c`)
  after changing `.env`.
- For a production/APK build, point it at the deployed Worker URL
  (`https://uno-server.<your-subdomain>.workers.dev`) **before** building.

## Local development

1. Install dependencies from the repo root (Node 22+, pnpm):

   ```sh
   pnpm install
   ```

2. Start the dev Worker (wrangler dev, default port 8787; Wrangler listens on
   `localhost` by default):

   ```sh
   pnpm --filter @uno/server dev
   ```

   Check `http://localhost:8787/health` returns `{ "ok": true }`.

3. Pick how your Android device/emulator reaches that port:

   - **USB device + `adb reverse`** (recommended; no LAN/firewall changes):
     ```sh
     adb reverse tcp:8787 tcp:8787
     # If Metro can't connect over USB, also forward its port:
     adb reverse tcp:8081 tcp:8081
     ```
     Set `EXPO_PUBLIC_SERVER_URL=http://localhost:8787`.
     Re-run `adb reverse` after reconnecting USB or restarting adb.
   - **Physical device over LAN**: Wrangler listens on `localhost` by default,
     so first start the dev Worker bound to all interfaces:
     `cd apps/server && pnpm exec wrangler dev --ip 0.0.0.0` (or from the repo
     root: `pnpm --filter @uno/server dev -- --ip 0.0.0.0`). Then find your
     computer's LAN IP (`ip addr` / `hostname -I`), set
     `EXPO_PUBLIC_SERVER_URL=http://<laptop-ip>:8787`, allow port 8787 through
     the firewall if needed, and keep the phone on the same network.
   - **Android emulator**: use `EXPO_PUBLIC_SERVER_URL=http://10.0.2.2:8787`
     (`10.0.2.2` is the host loopback from inside the emulator).

4. Start Metro / Expo:

   ```sh
   pnpm --filter @uno/mobile start
   # or launch on a connected device/emulator directly:
   pnpm --filter @uno/mobile android
   ```

   Scan the QR code with Expo Go (SDK 58) or press `a` in the Expo CLI. If using
   Expo Go over USB, remember the `adb reverse tcp:8081 tcp:8081` forward.

## Tests, typecheck, and export

Run from the repo root:

```sh
# Mobile only
pnpm --filter @uno/mobile test
pnpm --filter @uno/mobile typecheck

# Whole workspace (engine, protocol, server, mobile)
pnpm -r test
pnpm -r typecheck
```

Jest setup (`jest.config.js` / `jest.setup.ts`): `jest-expo` preset, the
Reanimated Jest resolver + `react-native-reanimated/mock`, AsyncStorage mock,
`expo-notifications` / `expo-audio` mocks, and `@/` → `src/` mapping.
Reanimated animations are no-ops in tests; tests assert behavior, labels, and
state rather than animation internals.

Production JS bundle smoke test (writes outside the repo, exercises the Android
bundle/asset pipeline):

```sh
pnpm --filter @uno/mobile exec expo export --platform android --output-dir /tmp/uno-mobile-export
```

## App assets

`assets/icon.png` (RGB, 1024×1024), `assets/adaptive-icon.png` (RGBA, 1024×1024,
transparent with the artwork inside the adaptive safe zone; paper background is
set in `app.json` to `#F5EFE2`), `assets/splash-icon.png` (RGBA, 1024×1024,
transparent; splash plugin uses `#F5EFE2`), and `assets/splash-icon-dark.png`
(RGBA, 1024×1024, transparent; dark splash plugin variant uses `#161513`). They
are generated deterministically from PIL + the bundled Archivo Black TTF with no
runtime dependency:

```sh
python3 apps/mobile/scripts/generate_assets.py
```

The script verifies sizes and color modes after writing the PNGs. Its palette
constants (`PAPER`, `INK`, `YELLOW`, `DOT_ALPHA`, `GRID`) mirror the Paper & Ink
tokens but are hardcoded in `generate_assets.py` — if `src/theme/tokens.ts`
changes, update those constants in the script too before re-running it.

Generated sound effects live in `apps/mobile/assets/sounds/` (`select.wav`,
`play.wav`, `draw.wav`, `turn.wav`, `uno.wav`, `win.wav`, `warning.wav`):
small mono 16-bit PCM WAV files synthesized deterministically with the Python
standard library (card-table foley: filtered-noise card swooshes, soft card
taps/table thumps, and light chimes where useful, with soft envelopes) and
verified for format/duration after writing:

```sh
python3 apps/mobile/scripts/generate_sounds.py
```

## Deploy the server

From `apps/server` (Cloudflare account login required once via `wrangler login`):

```sh
cd apps/server
pnpm exec wrangler deploy
```

No secrets or bindings beyond the Durable Object are needed. Verify
`GET https://uno-server.<subdomain>.workers.dev/health` returns `{ "ok": true }`.
Then set `EXPO_PUBLIC_SERVER_URL` in `apps/mobile/.env` to that `https://` URL
and restart Metro. `.env` is for local/Metro development only; cloud EAS builds
need the URL in `eas.json` env or as an EAS environment variable (see the APK
section below).

Deploy the Worker before (or together with) the app: the room protocol must
match the client build. This release's item messages (`useSeer`,
`activateBoost`, `useShield` through `action`, `useItem` restricted to
Truth/Dare), the private `seer` message, join/wallet `permanentSpecialBoost`,
seat `specialBoost`/`permanentSpecialBoost` fields, `wallet` and `forfeit`
messages, `offlineWaitInMs` / `walletPoints` / `walletAwards` view fields,
the `emote` client/server messages, and the engine's always-pending penalties
require the updated Worker. Against an
old Worker the new commands fail (Seer, Shield and Boost consume only after
confirmation, so they are not wasted), while a rejected Truth/Dare `useItem`
still consumes the local item on send. Update the server first, then install
the new app build.

## Android preview APK

Cloud build with EAS (requires an Expo account login once; `eas-cli` is not a
project dependency, so run it via `pnpm dlx` — or install it globally and use
`eas` directly):

```sh
cd apps/mobile
pnpm dlx eas-cli login
pnpm dlx eas-cli build -p android --profile preview
```

`eas.json`'s `preview` profile builds an installable APK with
`distribution: "internal"`. Note that `apps/mobile/.env` is matched by
`.gitignore` (`.env`), and EAS respects `.gitignore`, so `.env` is **not**
uploaded to the cloud builder — relying on it would bake in the
`http://localhost:8787` fallback. Set the deployed Worker URL on the build
profile instead, for example in `apps/mobile/eas.json`:

```json
{
  "cli": {
    "appVersionSource": "remote"
  },
  "build": {
    "preview": {
      "distribution": "internal",
      "env": {
        "EXPO_PUBLIC_SERVER_URL": "https://uno-server.<subdomain>.workers.dev"
      },
      "android": {
        "buildType": "apk"
      }
    },
    "production": {
      "env": {
        "EXPO_PUBLIC_SERVER_URL": "https://uno-server.<subdomain>.workers.dev"
      },
      "android": {
        "buildType": "app-bundle"
      }
    }
  }
}
```

Alternatively define `EXPO_PUBLIC_SERVER_URL` as an EAS environment variable
(Expo dashboard or `eas env:create`) for the build profile. Replace the
placeholder with your deployed Worker URL before building. When the build
finishes, download the APK from the EAS link and side-load it
(`adb install -r <file>.apk`).

Local build notes (no cloud build):

- `pnpm --filter @uno/mobile exec expo run:android` builds and installs a debug
  dev build locally (needs Android SDK, platform tools, and a Java/JDK matching
  the Expo SDK 58 requirement).
- `pnpm --filter @uno/mobile exec expo prebuild --platform android` (from the
  repo root) generates `apps/mobile/android/`; then run
  `apps/mobile/android/gradlew assembleRelease` (or `cd apps/mobile &&
  ./android/gradlew assembleDebug`) to produce a local APK. `android/` is
  generated and not checked in.
- `pnpm dlx eas-cli build -p android --profile preview --local` runs the EAS
  build pipeline on your machine (needs Docker or a configured Android
  SDK/JDK). Local builds run in this checkout, so `apps/mobile/.env` is read
  directly — or use the `eas.json` `env` above.

## Manual playtest checklist (two devices)

The automated suites cover the engine, protocol, server, and client logic, but
the following must still be run on real Android hardware/emulators (this is the
final manual acceptance gate from the design):

1. **Create / join by code:** host creates a room; second device joins with the
   6-character code + display name; both see each other online with host tag.
2. **Full official round:** play a complete single-round match with default
   rules on; verify prompts, playable emphasis, draw/pass, the result sheet
   (`X wins!`, round scores), `Rematch`, and `Back to lobby` (every player).
3. **Each toggle set:** host changes and verifies all eight switches: +2
   stacking, +4 stacking, +4 on +2, +2 on +4, jump-in, draw-until-playable,
   Wild Draw Four challenge, and Call UNO, plus `Reset to official` and the
   "Official rules" badge. Non-host sees rules read-only.
4. **Wild / +4 / challenge / UNO flows:** color picker sheet, +4
   accept/challenge with a verdict-only modal for the challenger (no
   opponent cards shown), UNO arm/late call/catch-window close, and all copy.
5. **Disconnect → offline wait → reconnect:** enable airplane mode on the
   current player's phone; verify offline presence, the prompt
   `<name> is offline — waiting for them (stops in Ns)`, and the seat countdown
   `stops in Ns`, with no cards played for the offline player; disable airplane
   mode before 60 s and verify state resyncs with the seat/hand intact and the
   wait clears.
6. **Background / foreground:** background the app, bring it back after a pause;
   verify heartbeat stops/resumes and `sync` restores current state.
7. **Host transfer:** host leaves (or stays offline past 30 s) while another
   player is online; host role moves to the next online seat; host-only
   controls (`Close room`, `Remove`, rule switches, `Start`) update on both
   devices.
8. **Room expiry / closed:** close the room from the host menu and verify the
   other device shows "This room has ended" and returns Home; verify room
   expiry message after the 24 h inactivity expiry (the server timings are
   constants in `apps/server/src/timings.ts`; there is no env override).
9. **TalkBack pass:** navigate Home, Lobby, Game table, sheets (including
   Shop and Use item), and result modals with TalkBack; verify card labels
   ("Red 7, playable"), seat labels, prompt live region, modal focus trapping,
   and dismiss controls.
10. **fontScale 1.3:** set system font size to 1.3× and check Home, Lobby, Game
    table, sheets (including Shop and Use item), and result modals for
    clipped/overlapping text.
11. **360 dp phone + large phone:** verify layout on a small (~360 dp width)
    device and a large phone; check seat arc, hand scrolling/overlap, draw pile,
    and sheets remain usable one-handed.
12. **Points & shop:** win a round and verify the points balance on Home/Lobby
    increases by the round score (and is credited once across a reconnect);
    open Shop from Home (buy only) and from the Lobby (buy + Use); buy Truth
    (200 pts) and Dare (700 pts); verify `Buy` is disabled when unaffordable,
    points are deducted, and owned counts increase. In the lobby use an item on
    another seated player with a custom prompt (1–280 chars); verify the
    pending item card shows `buyer → target · Truth/Dare` and the prompt on
    both devices, with `Done` / `Didn't do it` visible only to the buyer.
    Mark `Done` and verify the card disappears with no penalty. Use another item
    and have the buyer mark `Didn't do it`; verify the target sees the −100
    points toast, the lobby seat shows `Starts next round with 14 cards`, and
    the target actually starts the next round with 14 cards. Verify the balance
    floors at 0 and clearing app data resets the wallet. Win a match, press
    `Rematch`, win again in the same room, and verify the balance increases
    both times.
13. **New shop items & pending penalties (two devices):**
    - **Catalog & buying:** open the Lobby Shop and verify all six entries,
      prices, descriptions, `Owned: n` for consumables vs `Owned: Yes/No` for
      Permanent Boost, disabled `Buy` when unaffordable or when Permanent Boost
      is already owned, and no `Use` button on Seer, Shield or Permanent Boost.
    - **Pending +2/+4 & Shield:** with Stack +2 off (or no stackable card),
      play a +2 at the other player; verify the responder pauses with
      `Take +2` and prompt `You must take +2`, with no auto-draw. Do the same
      with a +4 and challenge off. With a Shield owned, verify `Shield (n)`
      appears; press it on a single penalty and on a stacked +2/+4 total and
      verify the pending penalty clears, nobody draws, the same player
      continues their turn, and one Shield is consumed only after the state
      update. Also play a +2 as the last card and verify the round ends
      immediately with the next player drawing the bonus cards during scoring.
    - **Seer:** during a match open Menu → `Use Seer (n)`; verify the menu
      closes, only the buyer sees the `Seer` modal with each opponent's current
      hand, opponents receive no reveal or notification, `Close` dismisses it,
      and one Seer is consumed only when the modal opens.
    - **Special Boost:** buy Special Boost (250 pts), press `Use` in the
      Lobby, verify `Special boost active` appears on both devices, one Boost
      is consumed only after the seat flag updates, a redundant activation is
      rejected without consuming an item, and the started match uses the
      boosted 108-card deck (48 specials: 60 numbers, 36 actions, 12 wilds).
      Press `Rematch` and verify the one-game boost is gone.
    - **Permanent Boost:** buy Permanent Boost (1500 pts) and verify
      `Owned: Yes`, `Permanent boost active`, disabled `Buy`, no `Use`, the
      boosted deck in the next match and in `Rematch`, and that it survives
      leaving/rejoining and an app restart (reported from the local wallet).
14. **Shop & use dark mode:** switch to Dark and check the Home wallet/Shop
    row, Lobby wallet/Shop row, `Shop` and `Use item` sheets, pending item
    cards, the extra-cards hint, boost status labels, the in-game `Shield`
    button, and the `Seer` modal for readable contrast and focus states.
15. **Play animations:** observe a played card fly from the hand/seat to the
    discard pile (the top card swaps in when the flight lands) and card backs
    fly from the draw pile on draws and accepted penalties (sequentially for
    multi-card draws, up to four); then enable system reduce motion and verify
    flights are skipped.
16. **Training (offline):** note the Home wallet balance, recent room, and
    saved rules; enable airplane mode (with the dev Worker stopped or
    unreachable), enter a name, and press `Training`. Play a full single-round
    match against `Bot`: observe bot plays, wild color choice, pending penalty
    acceptance, UNO calls, and draw/pass turns after the short pause. Verify
    Menu has no `Forfeit`, no Seer/Shield/boost item controls, and no
    notifications fire while backgrounded; verify the standard unboosted deck
    is used. Verify the result sheet shows `Training match — no points are
    earned.` with `Rematch` only (no `Back to lobby`), press `Rematch`, and
    confirm a fresh match starts. Open Menu → `Leave training`, confirm the
    dialog, and verify it returns Home with the wallet balance, inventory,
    permanent boost, recent room, and saved rules unchanged.
17. **Online fair-play, notifications, sound & polish (two devices; add a
    third for 3–4 player checks):**
    - **Offline abort (60 s):** during a match, background or airplane-mode the
      device whose turn it is (or whose turn comes up); verify the prompt and
      seat countdown, with no auto-play. Let the wait expire past 60 s and
      verify the match aborts back to the lobby with both/all seats still
      present, no result sheet, and no wallet points changed on either device.
      Also verify backgrounding counts as offline once the server detects it
      (socket close or 45 s heartbeat stale).
    - **Wallet points on the table:** verify each opponent seat shows a card
      count and `N pts`, and the bottom self summary shows `You`, your card
      count, and your local wallet balance. Earn or spend points (for example
      buy in Shop) and verify the other device's seat pill updates and survives
      reconnect.
    - **Forfeit 2P:** note both wallets and the forfeiter's hand points, open
      Menu → `Forfeit`, and check `Forfeit match?` / `You concede the match.
      <name> gets your hand points + 100.` Confirm and verify the result sheet
      appears on both devices with the other player as winner, both stay
      seated, the winner's wallet increases by the forfeiter's hand points +
      100, and the forfeiter's wallet is unchanged.
    - **Forfeit 3–4P:** have one player forfeit and verify the confirm copy `You
      concede and leave the room. Every other player gets your hand points +
      100.`, the forfeiter returns Home with `You forfeited the match` (host
      transfers to the next online seat if the forfeiter was host), the match
      continues for everyone else, every remaining player's wallet gains the
      forfeiter's hand points + 100, and the forfeiter's wallet is unchanged.
      Verify `Forfeit` is hidden in Training and outside `playing`.
    - **Back to lobby (non-host):** as a non-host, finish a match and verify the
      result sheet shows `Rematch` and `Back to lobby`; press `Back to lobby`
      and verify everyone returns to the lobby with seats and rules intact.
    - **Last-used rules:** as host, change several lobby switches (or `Reset to
      official`), leave, and create a new room: verify those rules are
      auto-applied on creation (the "Official rules" badge appears only when
      the saved rules equal the defaults, so non-default saved rules hide it
      and `Reset to official` restores it). Join another host's room, rematch,
      and enter Training and verify saved rules are not overwritten; create
      another room and confirm the previous saved rules still apply.
    - **Local turn notifications:** on a fresh install (or after clearing app
      data), enter an online room and verify the Android permission prompt
      appears once and Settings → Apps → UNO → Notifications lists the
      `Turn alerts` channel (sound/vibration enabled). You can also deny at the
      first prompt, verify nothing is scheduled, then re-enable notifications
      in Android settings and verify turn alerts still work. Background the app
      before your turn/decision and verify exactly one notification titled
      `UNO — your turn` with the prompt text arrives; verify repeated state
      frames do not duplicate it and foreground play does not notify. If
      nothing appears, check Android notification permission/channel settings;
      confirm no notification arrives in Training or after the app is killed
      (local-only limitation).
    - **Sound & mute:** with media volume up, verify distinct SFX for selecting
      a card, playing/drawing, your turn, UNO, win, and warnings. Toggle
      `Sound` `Off` on Home and again in Menu → Appearance, verify silence
      immediately, restart the app and verify the mute choice persisted
      (`uno.sound.muted`); toggle back `On` and verify sound returns.
      Background the app and verify in-game SFX and haptics pause (local turn
      notifications still arrive). Then enable system reduce motion and verify
      haptics/flights/draw pulse stop while SFX still play.
    - **Draw cue:** get a turn with no playable card and verify the draw pile
      pulses (~1→1.06) and a haptic nudge fires every 2 s; background the app
      and verify both pause and resume on foreground; play/draw a card, end the
      turn, or disconnect and verify both stop. With reduce motion on, verify
      the pulse and haptic nudge are skipped.

18. **Quick emotes (two devices):** open the Lobby `☺` emote button, the game
    table `☺` emote button, and the match result sheet `☺` emote button (each
    has accessibility label `Emotes`), verify the 3×3 tray shows all nine
    emotes including `Middle finger`, and send one; verify both devices show
    the sender's bubble near their row/seat/result row for about 2.5 s. Within
    that window send another emote (including the same emote again) and verify
    the old bubble is replaced, its timer restarts, and its pop replays; have
    both players send at once and verify bubbles coexist. Verify the table
    `☺` button still sends emotes after a round ends (`roundOver`) and the
    result sheet `☺` button works at `matchOver`. Press an emote twice rapidly
    and verify only one bubble appears and no error toast appears; wait 2 s and
    verify sending works again. Verify bubbles clear on leave/close, do not
    reappear after reconnect, and play no sound or haptic. Enter Training and
    verify no emote button, tray, or bubbles appear (including on the result
    sheet).

## Troubleshooting

- **Expo Go SDK 58:** this project targets Expo SDK 58. Install the matching
  Expo Go from the Play Store/Expo CLI; an older/newer Expo Go shows an SDK
  mismatch error. If Expo Go on the device is a different SDK, use a dev build
  (`expo run:android` or the EAS preview APK) instead.
- **`Room not found` (`room_not_found`) on join/create:** the WebSocket to
  `EXPO_PUBLIC_SERVER_URL` did not reach the dev Worker (or the code really does
  not exist). Check that `pnpm --filter @uno/server dev` is running, that
  `EXPO_PUBLIC_SERVER_URL` is correct for the device path (USB → `localhost` +
  `adb reverse tcp:8787 tcp:8787`; emulator → `10.0.2.2`; LAN → laptop IP with
  Wrangler started using `--ip 0.0.0.0`, since it binds `localhost` by default),
  and that you restarted Metro after editing `.env` (`expo start -c`). Also
  confirm `curl http://<url>/health` works from your machine.
- **App can't connect / unreachable server:** if the device cannot reach the
  server (wrong `EXPO_PUBLIC_SERVER_URL`, missing `adb reverse`, firewall, or
  wrong LAN IP), the Home buttons show "Connecting…" and then, after about
  10 s, show the notice `Could not reach the server` and re-enable. Check
  `EXPO_PUBLIC_SERVER_URL`, run `adb reverse tcp:8787 tcp:8787` for USB
  devices, verify the laptop IP/firewall for LAN devices, and confirm
  `curl http://<url>/health` works from your machine.
- **App stuck on splash:** bundled fonts failed to load or the bundle errored.
  Check Metro logs; `app/_layout.tsx` hides the splash and logs the error even if
  font loading fails. Clear the Metro cache (`expo start -c`) and reinstall if
  a dev build is stale.
- **Metro can't connect over USB:** run `adb reverse tcp:8081 tcp:8081`.
- **Haptics/animations do nothing:** check Android system settings — reduce
  motion disables all app animations, haptics, card flights, and the draw pulse
  by design (sound still plays unless muted).
- **No local turn notifications:** check Android Settings → Apps → UNO →
  Notifications has permission and the `Turn alerts` channel enabled with
  sound/vibration. Notifications only fire while the app is backgrounded or
  inactive, only in online rooms (never Training), and only while the app
  process/room socket is alive — there is no push/FCM, so a killed app or lost
  socket receives nothing. Permission is requested once when first entering an
  online room; if denied, re-enable it in system settings.
- **No sound:** check `Sound` is `On` on Home or Menu → Appearance (persisted in
  `uno.sound.muted`), raise media volume, and check device mute mode; reduce
  motion does not affect sound.
- **`Invalid token` / rejoin falls back to join:** expected when a room was
  closed/expired or the host removed the seat; enter the code to join again.
