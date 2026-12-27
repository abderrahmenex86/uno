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
room Menu under "Rules in play", so appearance can change mid-room. The choice
is saved on device in AsyncStorage under `uno.theme.preference`; unreadable or
invalid values fall back to System.

Light is the original Paper & Ink look. Dark is inverted Ink & Paper: warm
charcoal paper (`#161513`), dark panels (`#24211C`), warm cream ink (`#F2EBDD`),
pure black hard shadows, and a dark splash screen (`assets/splash-icon-dark.png`).
Cards (Offset Press faces and backs), suit colors, the yellow highlighter, and
seat tints stay identical in both themes.

## Rules

Matches are always a single round: the game ends as soon as one player empties
their hand, and the result sheet shows the winner (`X wins!`), round scores
(the winner earns the sum of opponents' remaining cards), `Rematch`, and
host-only `Back to lobby`. 7s and 0s are ordinary number cards.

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

## Points, shop & items

The wallet is **device-local** (AsyncStorage key `uno.wallet`): there are no
accounts and no server-side balance, and balances, inventory and penalties are
not verified by the server (friends-only trust model). Clearing app data
resets the wallet to 0 points and an empty inventory. The balance never goes
below 0, and a purchase is only allowed when points cover the price.

- **Earning points:** winning a round credits the official UNO round points
  for that win (sum of opponents' remaining cards). Each match gets a fresh
  server match id, so every completed win — including `Rematch` and new games
  in the same room — is credited once even across reconnects; aborted rounds
  earn nothing.
- **Catalog** (constants in `src/game/shop.ts`):

  | Item | Price | Buyer prompt |
  | --- | --- | --- |
  | Truth | 200 pts | Free text (any question) |
  | Dare | 700 pts | Free text (any challenge) |

- **Buying:** open the `Shop` button on Home (wallet balance + Shop; browse and
  buy only) or in the Lobby (wallet balance + Shop; buy and use owned items).
  Buying deducts points and adds one item to the inventory; `Buy` is disabled
  when unaffordable, and owned counts are shown per item.
- **Using:** items are used in the **lobby** only. Pick `Use` on an owned item,
  choose any **other seated player** as the target, and type a free-text
  prompt (trimmed, 1–280 characters; plain text, no content filter). Sending
  consumes one item from the buyer's inventory and posts a pending item card
  visible to everyone in the lobby: `buyer → target · Truth/Dare` plus the
  prompt.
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

## Training (offline)

The Home `Training` panel starts a single-round match against one bot named
`Bot` on the phone, using the Home name field (same 1–16 character validation
as Create/Join). No network or Worker is needed, so it works offline or with
the server down. Rules are always the official defaults from `@uno/engine`
(`OFFICIAL_RULES`) and use the same engine reducer and `autoPlayActions` bot
policy as auto-play online: lowest legal play, most common color for wilds,
calls UNO when playing to one card, draws/passes when it cannot play, and
accepts penalties. The bot takes its turns after a short (~800 ms) pause.

Training reuses the Game table, animations, sheets, haptics, dark mode, and the
result sheet:

- **Online-only controls are hidden:** no room code, no offline/remove-player
  rows, no `Back to lobby`, no `Close room`, and no shop/items.
- **Result sheet:** shows `X wins!`, scores, and the muted note
  `Training match — no points are earned.`; `Rematch` starts a fresh
  single-round match against the bot.
- **Leaving:** Menu → `Leave training` confirms with `Leave training?` /
  `Return to Home? Training progress is not saved.` and returns to Home.
- **Wallet and saved room untouched:** no points are earned or lost, no
  inventory or penalties change, no wallet toasts appear, and the recent room
  is not written or cleared. The training store is a separate in-memory
  session with wallet sync disabled.

## Play animations

Card movement reads clearly on the table: a played card flies from the tapped
hand card (or the opponent's seat) to the discard pile with a slight arc,
rotation and scale settling into the pile's tilt (the top card swaps in when
the flight lands); cards drawn or taken as a penalty fly from the draw pile to
the acting player's hand/seat one after another, up to four card backs per draw
event. Existing UNO sticker pop, catch shake, sheet slide-ups, result stagger,
and hand reflow remain. With system reduce motion on, flights are skipped.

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
| Native helpers | Expo modules | `expo-haptics ~58.0.8`, `expo-crypto ~58.0.9`, `expo-clipboard ~58.0.4`, `expo-font ~58.0.12`, `expo-splash-screen ~58.0.16`, `expo-constants ~58.0.16`, `expo-linking ~58.0.18`, `expo-status-bar ~58.0.6`, `expo-system-ui ~58.0.7` |
| Layout | Safe area / screens | `react-native-safe-area-context ~5.11.1`, `react-native-screens ~4.31.0` |
| Fonts | Archivo Black + Space Grotesk | `@expo-google-fonts/archivo-black ^0.4.1`, `@expo-google-fonts/space-grotesk ^0.4.1` |
| Tests | Jest + RNTL | `jest-expo ~58.0.18`, `@testing-library/react-native ^14.1.1`, `jest ^30.5.2` |
| Language | TypeScript strict | `typescript ~6.0.3` |

Android-only, portrait locked, Light/Dark/System appearance, English copy. No
accounts or analytics. Online rooms enforce rules server-side; offline training
runs the shared `@uno/engine` reducer on-device. Haptics and animations honor
the system reduce-motion setting (`AccessibilityInfo.isReduceMotionEnabled` /
`reduceMotionChanged`).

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
and `@/` → `src/` mapping. Reanimated animations are no-ops in tests; tests
assert behavior, labels, and state rather than animation internals.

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

Deploy the Worker before (or together with) the app: item messages require the
new server, so a new app against an old Worker has `useItem` rejected while the
local item is still consumed. The new server remains compatible with the old
app.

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
   (`X wins!`, round scores), `Rematch`, and `Back to lobby` (host).
3. **Each toggle set:** host changes and verifies all eight switches: +2
   stacking, +4 stacking, +4 on +2, +2 on +4, jump-in, draw-until-playable,
   Wild Draw Four challenge, and Call UNO, plus `Reset to official` and the
   "Official rules" badge. Non-host sees rules read-only.
4. **Wild / +4 / challenge / UNO flows:** color picker sheet, +4
   accept/challenge with reveal modal for the challenger, UNO arm/late
   call/catch-window close, and all copy.
5. **Disconnect → auto-play → reconnect:** enable airplane mode on the current
   player's phone; verify offline presence, "auto-play in Ns" countdown, and
   auto-play after the grace period; disable airplane mode and verify state
   resyncs with the seat/hand intact.
6. **Background / foreground:** background the app, bring it back after a pause;
   verify heartbeat stops/resumes and `sync` restores current state.
7. **Host transfer:** host leaves (or stays offline past 30 s) while another
   player is online; host role moves to the next online seat; host-only controls
   update on both devices.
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
13. **Shop & use dark mode:** switch to Dark and check the Home wallet/Shop
    row, Lobby wallet/Shop row, `Shop` and `Use item` sheets, pending item
    cards, and the extra-cards hint for readable contrast and focus states.
14. **Play animations:** observe a played card fly from the hand/seat to the
    discard pile (the top card swaps in when the flight lands) and card backs
    fly from the draw pile on draws and accepted penalties (sequentially for
    multi-card draws, up to four); then enable system reduce motion and verify
    flights are skipped.
15. **Training (offline):** note the Home wallet balance and recent room;
    enable airplane mode (with the dev Worker stopped or unreachable), enter a
    name, and press `Training`. Play a full single-round match against `Bot`:
    observe bot plays, wild color choice, penalty acceptance, UNO calls, and
    draw/pass turns after the short pause. Verify the result sheet shows
    `Training match — no points are earned.`, press `Rematch`, and confirm a
    fresh match starts. Open Menu → `Leave training`, confirm the dialog, and
    verify it returns Home with the wallet balance and recent room unchanged.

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
  motion disables all app animations and haptics by design.
- **`Invalid token` / rejoin falls back to join:** expected when a room was
  closed/expired or the host removed the seat; enter the code to join again.
