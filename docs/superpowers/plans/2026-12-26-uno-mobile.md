# UNO Mobile App Implementation Plan (Sub-project 3 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `apps/mobile` — the Android-only Expo app for private 2–4 player UNO rooms that talks to the existing `@uno/server` over WebSockets, renders the Paper & Ink + Offset Press visual system, and covers Home, Lobby, the game table, results, reconnect/presence UX, and every house rule already implemented in `@uno/engine`/`@uno/protocol`.

**Architecture:** An Expo SDK 58 + Expo Router app. Routes (`app/_layout.tsx`, `app/index.tsx`, `app/room/[code].tsx`) are thin; every screen lives in `src/screens` as a tested presentational `*View` plus a connected `*Screen` that reads zustand stores via an injectable `store` prop (default `useSession`). `src/net/RoomSocket` owns the WebSocket lifecycle (join-on-open, reconnect with backoff+jitter, 20 s heartbeat, foreground pause/resume + `sync`), `src/store/session.ts` owns the room state machine (join/create/rejoin, error/closed handling, toasts, challenge reveal), and `src/store/profile.ts` + `src/storage/profile.ts` persist the display name and the rejoin token. All game rendering is driven strictly by the server's `RoomView`/`PlayerGameView` hints (`playableCardIds`, `stackableCardIds`, `canDraw`, `canPass`, `canArmUno`, `canCallUnoNow`, `canCatchUno`, `canAcceptPenalty`, `canChallenge`, `pending`, `unoWindow`); the client never decides legality. Components follow the Paper & Ink + Offset Press system: cream/paper surfaces, 2 px ink borders, hard-offset sibling shadows (never Android elevation blur), Archivo Black + Space Grotesk, and code-built SVG cards.

**Tech Stack:** Expo SDK 58 (`expo ~58.1.5`, `expo-router ~58.1.2`, React Native 0.88.2, React 19.3.0, TypeScript ~6.0.3 strict), zustand 5, react-native-reanimated 4.7.1 + react-native-worklets 0.13.3, react-native-svg 15.16.0, `@react-native-async-storage/async-storage` 2.2.0, expo-crypto/haptics/clipboard/font/splash-screen/status-bar/constants/linking/system-ui, `@expo-google-fonts/archivo-black` + `@expo-google-fonts/space-grotesk`, `@uno/protocol` + `@uno/engine` workspace packages, jest-expo 58 + `@testing-library/react-native` 14 + `test-renderer`.

**Spec:** `docs/superpowers/specs/2026-12-25-uno-mobile-app-design.md` — §5 (screens, interaction, visual system, errors/edge states), §6 (rules behavior mirrored in prompts), §7.6 (`apps/mobile` stack, networking, stores, screens, cards), §7.7 (failure modes), §8 (client verification + manual checklist), §9 (delivery). The design doc wins on behavior; this plan pins exact file names, component props, copy strings, and test values. Visual reference mockups (read-only): `/home/abderrahmene/portfolio/projects/UNO/.superpowers/brainstorm/2475461-1798211280/content/{visual-direction,paper-cards,waiting}.html`.

**Consumes from existing branches** (all on `feat/server` at `d8a6859`, base of `feat/mobile`):
- `@uno/protocol` exports: `ClientMessage` union (`join{name?,token?,create?}`, `hb`, `sync`, `updateSettings{patch}`, `startGame`, `action{action}`, `startNextRound`, `rematch`, `backToLobby`, `removePlayer{playerId}`, `leaveRoom`, `closeRoom`), `ServerMessage` union (`joined{token?,seq,view}`, `state{seq,view,events}`, `error{code,message}`, `closed{reason}`), `RoomView` (`{code,phase,hostId,settings,players,you,game,autoPlayInMs}`), `RoomPlayerInfo` (`{id,name,isHost,online,cardCount,score}`), `RoomPhase`, `ErrorCode`, `ClosedReason`, `RulesConfigPatch`, `RulesConfig`, `Action`, `Card`, `Color`, `PlayerGameView`, `PublicEvent`, `EngineEvent`, `parseClientMessage`, `normalizeRoomCode`, `isValidRoomCode`, `normalizeDisplayName`, `ROOM_CODE_ALPHABET` (31 chars), `ROOM_CODE_LENGTH` (6), `MIN_PLAYERS` (2), `MAX_PLAYERS` (4), `NAME_MAX_LENGTH` (16), `HEARTBEAT_INTERVAL_MS` (20 000), `MAX_FRAME_BYTES`, `CLOSE_CODES`, `ERROR_CODES`, `CLOSED_REASONS`.
- `@uno/engine` exports: `OFFICIAL_RULES` (`{stackDraw2:false,stackDraw4:false,stackDraw4OnDraw2:false,stackDraw2OnDraw4:false,sevenZero:false,jumpIn:false,drawUntilPlayable:false,challengeWild4:true,callUno:true,matchMode:'single'}`), `cardPoints(card)`, `Card`, `Color`, `PlayerGameView`, `PublicEvent`, `RulesConfig`, `Action`, types only otherwise.
- Server wire details: URL `ws(s)://<server>/api/rooms/<CODE>/ws`; server replies `joined` on every successful join (token present only for a newly created seat), renders `state` frames with full personalized view + sanitized events, sends `closed` before closing sockets on `left`(1000)/`host_closed`(4000)/`expired`(4000)/`replaced`(4001)/`removed`(4002); `removed`/`expired`/`host_closed`/`replaced` are terminal. `challengeResolved` events include `revealedHand` only for the challenger. `autoPlayInMs` is non-null only while `phase === 'playing'`, the actor is offline, and at least one other seat is online.

## Global Constraints

- **Workspace:** `apps/mobile` package name `@uno/mobile`; existing pnpm workspace globs (`apps/*`) already include it. Run all commands from `apps/mobile` via `pnpm --filter @uno/mobile ...` (or inside the package dir). Never push. Commit per task with a semantic `[ACTION]` prefix, message under 60 chars. Work in the `feat/mobile` worktree only.
- **TypeScript strict; no `any`, no `@ts-ignore`, no non-null assertions used to dodge real checks.** No new runtime dependencies beyond the pinned list in Task 1. Android only (no iOS/web code paths).
- **Server authority / privacy:** the client renders only server-provided `RoomView`/`PlayerGameView`; never computes legality, card values of hidden info, or draws. Never log or persist tokens except `{code, token, name, savedAt}` in AsyncStorage. Never display raw token. Never invent extra room actions.
- **Pinned dependency versions (Expo SDK 58 bundled versions — do NOT use registry-latest):** `expo ~58.1.5`, `expo-router ~58.1.2`, `expo-status-bar ~58.0.6`, `expo-font ~58.0.12`, `expo-splash-screen ~58.0.16`, `expo-constants ~58.0.16`, `expo-linking ~58.0.18`, `expo-system-ui ~58.0.7`, `expo-haptics ~58.0.8`, `expo-crypto ~58.0.9`, `expo-clipboard ~58.0.4`, `react 19.3.0`, `react-dom 19.3.0`, `react-native 0.88.2`, `react-native-web ~0.21.4`, `react-native-gesture-handler ~3.3.0`, `react-native-reanimated 4.7.1`, `react-native-worklets 0.13.3`, `react-native-safe-area-context ~5.11.1`, `react-native-screens ~4.31.0`, `react-native-svg 15.16.0`, `@react-native-async-storage/async-storage 2.2.0`, `zustand ^5.1.1`, `@expo-google-fonts/archivo-black ^0.4.1`, `@expo-google-fonts/space-grotesk ^0.4.1`. Dev: `jest ^30.5.2`, `jest-expo ~58.0.18`, `@testing-library/react-native ^14.1.1`, `test-renderer ^1.3.4`, `@types/jest ^30.0.0`, `@types/react ~19.3.0`, `typescript ~6.0.3`. `@uno/engine`/`@uno/protocol` are `workspace:*`.
- **No babel.config.js needed:** SDK 58 template relies on `babel-preset-expo` defaults (it wires the Reanimated worklets plugin automatically). Add one only if `expo export` proves otherwise, and note it.
- **Testing:** jest-expo preset + `@testing-library/react-native` 14 (its APIs are **async**: `await render(...)`, `await fireEvent.press(...)`, `await fireEvent.changeText(...)`, `await act(...)`, `await renderHook(...)`). Test files colocated `src/**/*.test.ts(x)`. Mock AsyncStorage with its official jest mock, Reanimated with `react-native-reanimated/mock` (jest.setup.ts). Use fake timers for socket/backoff/countdown logic; use condition-based `waitFor` in component tests. Assert exact copy strings pinned below. Test output must be pristine (no console warnings/errors).
- **Visual system (§5.5):** palette/type/surfaces are fixed by `src/theme/tokens.ts`; never introduce ad-hoc colors, gradients, glow, or Android `elevation`. Hard shadows are sibling offset Views. All fonts come from tokens (`ArchivoBlack_400Regular`, `SpaceGrotesk_500Medium/600SemiBold/700Bold`). Portrait, light, safe-area aware, one-thumb bottom hand. Minimum body size 15 sp; secondary 12–13 sp. Touch targets ≥ 44–48 dp; `hitSlop` for small icon buttons.
- **Accessibility:** TalkBack labels for cards (`"Red 7, playable"`), seats (`"Aya, 4 cards, online, host, their turn"`), buttons, sheets (trapped focus, dismissible by back/escape), and color names on the active color chip; playable state signaled by lift+shadow+brightness (not color alone); contrast ink on paper/cream ≥ 12:1. Reanimated animations respect `AccessibilityInfo.isReduceMotionEnabled` (skip non-essential motion) and haptics are disabled when reduced motion is on.
- **Copy:** English only. Exact strings pinned in tasks (prompt bar, banners, errors, result headlines, buttons). Use `…` ellipsis character where shown (`Connecting…`, `Reconnecting…`).
- **Timings:** client heartbeat `HEARTBEAT_INTERVAL_MS` (20 s) while foreground (`AppState === 'active'`); reconnect backoff 0.5 s → 8 s with ±20 % jitter; reconnect scrim after 3 000 ms without an open socket; retry-state copy after 10 000 ms; saved-room rejoin shortcut valid under 24 h (`RECENT_ROOM_TTL_MS`).
- **Error boundary:** any server `error` frame after `joined` becomes a toast (`error.message` or fallback copy) and never crashes the UI; fatal join errors return to Home with the banner copy pinned in Task 3/4.
- **Adding build allowances:** if `pnpm install` blocks a postinstall script needed by Expo/Jest, add the specific package to `pnpm-workspace.yaml` `allowBuilds` (existing map: `esbuild`, `workerd`) and note it — never use `dangerouslyAllowAllBuilds`.
- **Git hygiene:** `git status` clean after each task; never commit `dist/`, `.expo/`, `node_modules/`, `*.apk`, `.env`.

## Review Focus

Five input/failure classes the spec implies but whose tests are easy to skip — each pinned in the task named:

1. **Reconnect/stale state mid-decision** — after a socket drop or background/foreground cycle, the client re-sends its token join, replaces state with the latest view, keeps controls non-interactive while disconnected, shows the reconnect prompt immediately and the scrim after 3 s, and never lets a stale pre-drop frame win. Tests in Tasks 3, 4, 8.
2. **Server errors at every point of a session** — `room_exists` on create silently retries a new code; `bad_token` on rejoin clears the saved room and falls back to tokenless join; other join errors land on Home with exact banner copy and no background retries; in-room `illegal_action`/`not_host`/etc. become toasts without mutating the rendered view. Tests in Tasks 3, 4, 5, 8.
3. **Tap races and sheet gating in the hand** — double-tap selects then plays exactly one action (a third rapid tap sends nothing); unplayable or disabled cards never send; wilds/+4 require a color choice before sending; 7 with 7-0 in 3–4P requires a swap target (and in 2P sends no `swapTargetId`); after-draw decisions only allow the drawn card + `passTurn`; sheets block background taps. Tests in Tasks 7, 8.
4. **Terminal/phase changes while overlays or sheets are open** — `closed` frames (`removed`/`host_closed`/`expired`/`replaced`) clear the room and show the right Home banner; `roundOver`/`matchOver`/abort-to-lobby always replace or dismiss stale sheets and hand selections (including when a card is no longer in hand or playable). Tests in Tasks 4, 7, 8.
5. **Offline/auto-play/UNO boundaries** — offline prompt only when the actor is offline and `autoPlayInMs !== null`, with countdown clamped at `0s`; seat countdown only for the current offline seat; paused-all-offline shows no countdown; `Catch UNO!` appears only when `canCatchUno` and targets the open window; `UNO!` button states (`arm`/`armed`/`call`/hidden when switch off) follow engine hints exactly. Tests in Tasks 7, 8.

---

## File map

```
apps/mobile/
├── package.json / app.json / eas.json / tsconfig.json / jest.config.js / jest.setup.ts / expo-env.d.ts / .env.example / README.md
├── scripts/generate_assets.py
├── assets/{icon.png, adaptive-icon.png, splash-icon.png}
├── app/
│   ├── _layout.tsx        # fonts, SafeAreaProvider, StatusBar, Stack, ToastHost
│   ├── index.tsx          # -> HomeScreen
│   └── room/[code].tsx    # RoomRoute: phase switch, terminal redirect, AppState bridge
└── src/
    ├── config.ts          # server URL resolution
    ├── theme/{tokens.ts, PaperBackground.tsx, motion.ts, useReducedMotion.ts}
    ├── game/{cards.ts, roomCode.ts, errors.ts, rules.ts, derive.ts, handInteraction.ts, results.ts, haptics.ts}
    ├── net/{backoff.ts, RoomSocket.ts, useAppStateForeground.ts}
    ├── storage/profile.ts
    ├── store/{profile.ts, session.ts}
    ├── components/
    │   ├── icons.tsx            # SkipGlyph, ReverseGlyph, PinwheelGlyph, screen icons
    │   ├── InkButton.tsx, PaperPanel.tsx, AvatarDisc.tsx, ConfirmDialog.tsx, ToastHost.tsx
    │   ├── CardView.tsx, RulesPanel.tsx
    │   ├── PromptBar.tsx, PenaltyBanner.tsx, TableCenter.tsx, Seat.tsx, UnoButton.tsx, PenaltyTray.tsx, Hand.tsx
    │   └── sheets/{ColorPickerSheet.tsx, SwapTargetSheet.tsx, ChallengeRevealModal.tsx, RoundResultSheet.tsx, MatchResultSheet.tsx, MenuSheet.tsx}
    └── screens/{HomeScreen.tsx, LobbyScreen.tsx, GameScreen.tsx}
```

Every module has a sibling `*.test.ts(x)` (except `useAppStateForeground.ts` and tiny visual wrappers, noted below).

---

### Task 1: Expo scaffold, theme tokens, fonts, Paper background, test toolchain

**Files:**
- Create `apps/mobile/package.json`, `app.json`, `eas.json`, `tsconfig.json`, `jest.config.js`, `jest.setup.ts`, `expo-env.d.ts`, `.env.example`
- Create `apps/mobile/src/theme/tokens.ts`, `PaperBackground.tsx`, `tokens.test.ts`, `PaperBackground.test.tsx`
- Create `apps/mobile/src/components/PaperPanel.tsx`, `InkButton.tsx` (shared primitives used later; minimal now)
- Create `apps/mobile/app/_layout.tsx`, `app/index.tsx` (placeholder wordmark screen)
- Create placeholder 1024×1024 PNGs `apps/mobile/assets/{icon.png,adaptive-icon.png,splash-icon.png}` (Task 9 replaces them with final art)

**Interfaces:**
- Produces: `palette`, `suitColors`, `seatTints`, `fonts`, `shadows`, `radii`, `cardSizes`, `CardSize` from `@/theme/tokens`; `PaperBackground({children, style})`; `InkButton` / `PaperPanel` shared props (`InkButton`: `{ label: string; onPress(): void; variant?: 'primary' | 'secondary' | 'ghost'; disabled?: boolean; accessibilityLabel?: string; testID?: string; style?: StyleProp<ViewStyle> }`, `PaperPanel`: `{ children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }`).

- [ ] **Step 1: Create `apps/mobile/package.json`** with scripts `start: expo start`, `android: expo start --android`, `test: jest`, `typecheck: tsc --noEmit`, `"main": "expo-router/entry"`, private, and the exact dependency/devDependency versions listed in Global Constraints. Run `pnpm install` from the worktree root; if a needed build script is blocked, add only that package to `pnpm-workspace.yaml` `allowBuilds` and note it.

- [ ] **Step 2: Create configs.** `app.json`: `expo.name "UNO"`, `slug "uno"`, `version "1.0.0"`, `orientation "portrait"`, `icon "./assets/icon.png"`, `scheme "uno"`, `userInterfaceStyle "light"`, `android.package "com.uno.game"`, `android.adaptiveIcon { foregroundImage: "./assets/adaptive-icon.png", backgroundColor: "#F5EFE2" }`, `android.predictiveBackGestureEnabled: false`, `plugins: ["expo-router", ["expo-splash-screen", { image: "./assets/splash-icon.png", imageWidth: 220, resizeMode: "contain", backgroundColor: "#F5EFE2" }]]`. `eas.json`: `{ "cli": { "appVersionSource": "remote" }, "build": { "preview": { "distribution": "internal", "android": { "buildType": "apk" } }, "production": { "android": { "buildType": "app-bundle" } } } }`. `tsconfig.json`: extends `expo/tsconfig.base`, `strict: true`, paths `@/* → ./src/*` and `@/assets/* → ./assets/*`, include `**/*.ts`, `**/*.tsx`, `.expo/types/**/*.ts`, `expo-env.d.ts`. `expo-env.d.ts`: `/// <reference types="expo/types" />`. `.env.example`: `EXPO_PUBLIC_SERVER_URL=http://localhost:8787` with comments for USB `adb reverse tcp:8787 tcp:8787` and LAN `http://<laptop-ip>:8787`. `jest.config.js`:
  ```js
  module.exports = {
    preset: 'jest-expo',
    setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
    moduleNameMapper: {
      '^@/assets/(.*)$': '<rootDir>/assets/$1',
      '^@/(.*)$': '<rootDir>/src/$1',
      '^@uno/protocol$': '<rootDir>/../../packages/protocol/src/index.ts',
      '^@uno/engine$': '<rootDir>/../../packages/engine/src/index.ts',
    },
  };
  ```
  `jest.setup.ts`: mock Reanimated (`jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'))`) and AsyncStorage (`jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))`). Add `import 'react-native-gesture-handler/jestSetup';` only if a test requires it.

- [ ] **Step 3: Write `src/theme/tokens.ts`.** Exact values:
  - `palette = { paper: '#F5EFE2', cream: '#FFFDF6', ink: '#171717', inkMuted: 'rgba(23,23,23,0.55)', inkDot: 'rgba(23,23,23,0.08)', red: '#E33D4A', blue: '#2C66E0', green: '#1D9A63', yellow: '#FFC71F', yellowOffset: '#F0A000', seatBlush: '#F6C9C4', seatYellow: '#FFE8A3', seatSky: '#C9DDF7', seatMint: '#C8EBD8' } as const`.
  - `suitColors: Record<Color, string> = { red: palette.red, yellow: palette.yellow, green: palette.green, blue: palette.blue }`.
  - `seatTints = [palette.seatBlush, palette.seatYellow, palette.seatSky, palette.seatMint] as const`.
  - `fonts = { display: 'ArchivoBlack_400Regular', body: 'SpaceGrotesk_500Medium', bodySemi: 'SpaceGrotesk_600SemiBold', bodyBold: 'SpaceGrotesk_700Bold' } as const`.
  - `shadows = { card: { dx: 3, dy: 3 }, cardLifted: { dx: 5, dy: 5 }, panel: { dx: 4, dy: 4 }, button: { dx: 3, dy: 3 } } as const`.
  - `radii = { card: 8, panel: 14, button: 12, pill: 999 } as const`.
  - `cardSizes = { hand: { width: 64, height: 90 }, discard: { width: 76, height: 106 }, mini: { width: 22, height: 31 } } as const`; `export type CardSize = keyof typeof cardSizes`.
  - `spacing` optional; body/secondary font size constants `fontSizes = { body: 15, secondary: 13, micro: 12 }`.

- [ ] **Step 4: Write `PaperBackground.tsx`.** `PaperBackground({ children, style })`: outer `View` `{ flex: 1, backgroundColor: palette.paper }` + `style`; absolute-fill `<Svg testID="paper-dots" pointerEvents="none">` with an SVG `<Pattern id="unoDotGrid" width={9} height={9} patternUnits="userSpaceOnUse"><Circle cx={1} cy={1} r={1} fill={palette.ink} opacity={0.08} /></Pattern>` and `<Rect width="100%" height="100%" fill="url(#unoDotGrid)" />`; children rendered after the SVG.

- [ ] **Step 5: Write primitives and root layout.**
  - `PaperPanel`: outer wrapper with relative position; cream panel `View` with `borderWidth: 2, borderColor: palette.ink, borderRadius: radii.panel, backgroundColor: palette.cream`; sibling offset ink shadow View behind translated `shadows.panel.dx/dy`; children inside panel with no shadow on Android elevation.
  - `InkButton`: variants: `primary` = ink fill, cream label (Space Grotesk 600, 16), yellow-offset hard shadow sibling (translate by `shadows.button` on press to simulate press-in); `secondary` = cream fill, ink border 2, ink label, ink shadow; `ghost` = no fill/border, ink label. Disabled: opacity 0.4, no press. `accessibilityRole="button"`, `accessibilityState={{ disabled }}`, label defaults to `label`.
  - `app/_layout.tsx`: call `SplashScreen.preventAutoHideAsync()` at module scope; `useFonts` from `expo-font` with `{ ArchivoBlack_400Regular }` from `@expo-google-fonts/archivo-black` and `{ SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold }` from `@expo-google-fonts/space-grotesk`; return `null` until loaded, then `SplashScreen.hideAsync()` in an effect; render `SafeAreaProvider`, `<StatusBar style="dark" />`, `<Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.paper } }} />` (ToastHost added in Task 5).
  - `app/index.tsx` placeholder: `PaperBackground` + large `UNO` wordmark text in `fonts.display`.
  - Placeholder assets: generate 1024×1024 PNGs with Python PIL (paper background, ink "UNO" or solid shapes) so `app.json` resolves; Task 9 replaces them.

- [ ] **Step 6: Write tests** `tokens.test.ts` (palette exact values, `suitColors` mapping, fonts names, `cardSizes.hand` 64×90, `cardSizes.discard` 76×106, `cardSizes.mini` 22×31, `shadows.card` `{dx:3,dy:3}`, `radii.card` 8, `seatTints` length 4) and `PaperBackground.test.tsx`:
  ```tsx
  await render(<PaperBackground><Text>Hello table</Text></PaperBackground>);
  expect(screen.getByTestId('paper-dots')).toBeOnTheScreen();
  expect(screen.getByText('Hello table')).toBeOnTheScreen();
  ```

- [ ] **Step 7: Verify and commit.** Run `pnpm --filter @uno/mobile test`, `pnpm --filter @uno/mobile typecheck`, and `pnpm --filter @uno/mobile exec expo export --platform android --output-dir /tmp/uno-mobile-export` (exit 0; confirms Metro resolves workspace TS packages; if it cannot resolve `@uno/*` or React, add `metro.config.js` with `watchFolders = [workspaceRoot]` and `resolver.nodeModulesPaths = [app/node_modules, root/node_modules]` and note it). `git status --short` clean. Commit: `[FEAT] Scaffold Expo mobile app with Paper & Ink theme`.

---

### Task 2: Offset Press card system (CardView, CardBack, glyphs, card labels)

**Files:**
- Create `apps/mobile/src/game/cards.ts`, `cards.test.ts`
- Create `apps/mobile/src/components/icons.tsx`, `CardView.tsx`, `CardView.test.tsx`

**Interfaces:**
- Produces from `@/game/cards`: `COLOR_NAMES: Record<Color, string>` (`Red`, `Yellow`, `Green`, `Blue`), `type CardVisualState = 'default' | 'playable' | 'dim' | 'selected' | 'lifted'`, `cardLabel(card: Card): string`, `cardAccessibilityLabel(card: Card, state: CardVisualState): string`.
- Produces from `@/components/icons`: `SkipGlyph({ color, size })`, `ReverseGlyph({ color, size })`, `PinwheelGlyph({ size })` (all also accept optional `testID`).
- Produces from `@/components/CardView`: `CardView({ card, size?, state?, testID?, style? })` (`memo`; `size` default `'hand'`, `state` default `'default'`) and `CardBack({ size?, testID?, style? })`.

- [ ] **Step 1: Write `cards.ts` + tests.** `cardLabel`: number → `${COLOR_NAMES[color]} ${value}` (`Red 7`); skip → `Blue Skip`; reverse → `Green Reverse`; draw2 → `Yellow Draw Two`; wild → `Wild`; wild4 → `Wild Draw Four`. `cardAccessibilityLabel`: `playable`/`lifted` → `${cardLabel(card)}, playable`; `selected` → `${cardLabel(card)}, selected`; `default`/`dim` → `cardLabel(card)`. Tests: every kind + wild/wild4 + all states.

- [ ] **Step 2: Write `icons.tsx`.** Drawn SVG glyphs (no glyph fonts, no bitmap): `SkipGlyph` = circle outline + diagonal slash in `color`; `ReverseGlyph` = two opposing bent arrows in `color`; `PinwheelGlyph` = four-color pinwheel disc using `palette.red/yellow/green/blue` sectors with a cream ring and ink outline. Each uses `<Svg width={size} height={size} viewBox="0 0 48 48">`. Keep pure and memoized.

- [ ] **Step 3: Write `CardView.tsx` per §5.5 anatomy.** Pinned surface requirements:
  - Root wrapper sized `cardSizes[size]` with `transform` per state: `playable`/`lifted` translateY −10; `selected` translateY −18 + scale 1.04; `dim` opacity 0.45 and flat shadow (dx 2, dy 2); `default` no transform. Shadow is a sibling ink rounded View offset (`shadows.card` = 3 px; `shadows.cardLifted` = 5 px for `playable`/`lifted`/`selected`).
  - Face: suit fill (`suitColors[card.color]`, or `palette.ink` for wild/wild4), 2 px ink border (scaled? keep 2 px for hand/discard; 1 px for `mini`), radius `radii.card` (4 for mini). Inner cream keyline inset ~4 px (2 px stroke; scaled for mini). Tilted oval (`rotate(-22deg)`) with a halftone dot pattern fill: cream dots on red/blue/green faces, ink dots on yellow, cream dots on wild/wild4; oval outlined cream. Use a sanitized `useId()` for the SVG pattern id.
  - Center glyph in `fonts.display`: numbers `0–9`; skip/reverse glyphs; `+2`; wild = `PinwheelGlyph`; wild4 = smaller `PinwheelGlyph` with `+4` stacked beneath inside the oval. Glyph colors: cream on red/blue/green with ink offset shadow (+2,+2); ink on yellow with cream offset shadow; wild/wild4 cream/pinwheel with ink shadow. Corner indices top-left and rotated 180° bottom-right: number value, `+2`, `+4`, `W`, or a small skip/reverse glyph.
  - `CardBack`: ink face, cream keyline, thin cream ring + tilted (~−16°) `UNO` wordmark in `fonts.display` in cream, with ink hard shadow; `size` scales from `cardSizes`.
  - Use `testID` on root; add `testID="card-oval"` on the oval SVG and `testID="card-back"` on CardBack root; `React.memo` both components. No per-frame work, no images.

- [ ] **Step 4: Tests** `CardView.test.tsx`: render a number card (`red 7`), action card (`blue skip`), `wild4`, and `CardBack`;
  ```tsx
  await render(<CardView card={red7} size="hand" state="playable" testID="c1" />);
  expect(screen.getByTestId('c1')).toBeOnTheScreen();
  expect(screen.getByTestId('card-oval')).toBeOnTheScreen();
  expect(screen.getAllByText('7').length).toBeGreaterThanOrEqual(1);
  ```
  plus wild4 shows `+4`, CardBack renders `card-back` and `UNO`, and `dim`/`selected` states render without throwing.

- [ ] **Step 5: Verify and commit.** `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`. Commit: `[FEAT] Add Offset Press card components`.

---

### Task 3: Networking primitives, profile storage, room code and error copy

**Files:**
- Create `apps/mobile/src/config.ts`, `config.test.ts`
- Create `apps/mobile/src/net/backoff.ts`, `backoff.test.ts`
- Create `apps/mobile/src/net/RoomSocket.ts`, `RoomSocket.test.ts`
- Create `apps/mobile/src/storage/profile.ts`, `profile.test.ts`
- Create `apps/mobile/src/store/profile.ts`, `profile.test.ts`
- Create `apps/mobile/src/game/roomCode.ts`, `roomCode.test.ts`
- Create `apps/mobile/src/game/errors.ts`, `errors.test.ts`

**Interfaces:**
- `config.ts`: `DEFAULT_SERVER_URL = 'http://localhost:8787'`; `resolveServerUrl(raw: string | undefined): string` (trim, empty → default, strip trailing slashes); `getServerUrl(): string`; `roomSocketUrl(serverUrl: string, code: string): string` (`http`→`ws`, `https`→`wss`, `${base}/api/rooms/${code}/ws`).
- `net/backoff.ts`: `RECONNECT_BASE_MS = 500`, `RECONNECT_MAX_MS = 8000`; `reconnectDelayMs(attempt: number, random?: () => number): number` = `Math.round(Math.min(RECONNECT_MAX_MS, Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.max(0, attempt)) * (0.8 + 0.4 * random())))`.
- `net/RoomSocket.ts`: `type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'`; `interface SocketLike { onopen: (() => void) | null; onmessage: ((data: string) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; send(data: string): void; close(): void }`; `interface RoomSocketOptions { url: string; getJoinMessage: () => ClientMessage; onMessage: (message: ServerMessage) => void; onStatus: (status: ConnectionStatus) => void; createWebSocket?: (url: string) => SocketLike; random?: () => number; heartbeatIntervalMs?: number }`; `interface RoomSocketLike { connect(): void; send(message: ClientMessage): boolean; close(): void; setForeground(foreground: boolean): void; dispose(): void }`; `class RoomSocket implements RoomSocketLike`. Default `createWebSocket` adapts global `WebSocket` (string messages only).
- `storage/profile.ts`: `RECENT_ROOM_TTL_MS = 86_400_000`; `PROFILE_NAME_KEY = 'uno.profile.name'`; `PROFILE_RECENT_KEY = 'uno.profile.recent'`; `interface SavedRoom { code: string; token: string; name: string; savedAt: number }`; `isRecentRoomFresh(room: SavedRoom, now: number): boolean` (`now - savedAt < RECENT_ROOM_TTL_MS` and `normalizeRoomCode(room.code) === room.code` and `token.length > 0`); `loadName(): Promise<string | null>`; `saveName(name: string): Promise<void>`; `loadRecentRoom(now?: number): Promise<SavedRoom | null>`; `saveRecentRoom(room: SavedRoom): Promise<void>`; `clearRecentRoom(): Promise<void>`. All AsyncStorage failures are swallowed (reads return `null`; writes are no-ops). `loadRecentRoom` drops malformed/expired entries (best-effort remove).
- `store/profile.ts`: `useProfile` zustand store `{ name: string; recent: SavedRoom | null; hydrated: boolean; hydrate(): Promise<void>; setName(name: string): Promise<void>; rememberRoom(room: SavedRoom): Promise<void>; forgetRoom(): Promise<void> }`.
- `game/roomCode.ts`: `generateRoomCode(randomBytes: (count: number) => Uint8Array): string` (unbiased rejection sampling: draw 16-byte chunks, skip bytes ≥ 248 since `256 - 256 % 31 = 248`, map `byte % 31` to `ROOM_CODE_ALPHABET` until 6 chars); `newRoomCode(): string` using `getRandomBytes` from `expo-crypto`.
- `game/errors.ts`: `joinErrorCopy(code: ErrorCode): string`; `closedReasonCopy(reason: ClosedReason): string | null`.

- [ ] **Step 1: Write tests first** for pure helpers:
  - `config.test.ts`: `resolveServerUrl(undefined)`/`('  ')` → `http://localhost:8787`; `' https://uno.example.workers.dev/ '` → `'https://uno.example.workers.dev'`; `'http://192.168.1.5:8787'` kept; `roomSocketUrl(DEFAULT_SERVER_URL, 'ABCDEF')` → `'ws://localhost:8787/api/rooms/ABCDEF/ws'`; `roomSocketUrl('https://x.workers.dev', 'K7M2QX')` → `'wss://x.workers.dev/api/rooms/K7M2QX/ws'`.
  - `backoff.test.ts`: with `random = () => 0.5`: attempts 0,1,2,3,4,9 → 500,1000,2000,4000,8000,8000; attempt 0 with `() => 0` → 400 and `() => 1` → 600; attempt −1 behaves as 0.
  - `roomCode.test.ts`: `generateRoomCode(() => new Uint8Array(16).fill(0))` → `'AAAAAA'`; byte 247 → `'9'` (247 % 31 = 30) repeated; bytes 248 then next chunk 1 → `'BBBBBB'` (rejection); output is always 6 chars from alphabet (`isValidRoomCode`); `newRoomCode()` returns a valid code.
  - `errors.test.ts`: exact copies — `joinErrorCopy`: `room_not_found`→`Room not found`, `room_full`→`That room is full`, `game_in_progress`→`That room is already playing`, `invalid_name`→`Enter a name (1–16 characters)`, `bad_token`→`That seat is no longer available`, `room_exists`→`Room code taken`, any other→`Could not join that room`. `closedReasonCopy`: `left`→`null`, `removed`→`You were removed from the room`, `host_closed`→`This room has ended`, `expired`→`This room has ended`, `replaced`→`You joined from another device`.
  - `storage/profile.test.ts`: round-trip name & recent; expired (`savedAt = now - RECENT_ROOM_TTL_MS`) returns null and removes the key; malformed JSON returns null; invalid shape (bad code/empty token) returns null; AsyncStorage rejection (spy `mockRejectedValueOnce`) returns null and writes do not reject.
  - `store/profile.test.ts`: reset `useProfile.setState({ name: '', recent: null, hydrated: false })` in `beforeEach`; `hydrate()` loads persisted values and sets `hydrated`; `setName(' Aya ')` trims + persists; `rememberRoom`; `forgetRoom` clears storage + state.
  - `RoomSocket.test.ts` (fake `SocketLike` capturing sent frames; `jest.useFakeTimers()`):
    1. `connect()` emits `connecting`, creates socket, on open emits `open` and sends `getJoinMessage()` first; `send({t:'sync'})` returns true and serializes JSON; `send` before open returns false.
    2. incoming `state`/`joined`/`error`/`closed` JSON → `onMessage`; invalid JSON and unknown `t` ignored.
    3. unexpected close → status `reconnecting`; after `reconnectDelayMs(attempt, random)` a new socket opens, sends the (possibly updated) join message, and resets the backoff attempt (second close uses attempt 0 delay again).
    4. heartbeat: with `heartbeatIntervalMs: 20_000`, advancing 20 s sends `{t:'hb'}` each interval; `setForeground(false)` stops heartbeats; `setForeground(true)` while open immediately sends `{t:'hb'}` then `{t:'sync'}` and restarts intervals.
    5. `close()` emits `closed`, closes the socket, prevents reconnect after timers advance; `dispose()` drops callbacks.

- [ ] **Step 2: Implement `config.ts`, `backoff.ts`, `roomCode.ts`, `errors.ts`.** Straightforward per signatures; no magic constants outside `@uno/protocol`.

- [ ] **Step 3: Implement `storage/profile.ts` + `store/profile.ts`.** Follow signatures above. `loadRecentRoom` validates shape with `isRecentRoomFresh`; on expiry/malformed, call `AsyncStorage.removeItem(PROFILE_RECENT_KEY)` best-effort.

- [ ] **Step 4: Implement `RoomSocket.ts`.** State machine per tests: internal `status`, `attempt`, `intentional`, `heartbeat` timer handle, `foreground = true`. Open: set `status='open'`, `attempt=0`, send `getJoinMessage()`, start heartbeat if foreground. Close: if `intentional` → emit `closed`; else emit `reconnecting`, schedule reconnect timer with `reconnectDelayMs(attempt++, random)`. Reconnect timer: emit `connecting`, call `openSocket()`. Heartbeat sends `{t:'hb'}` every `heartbeatIntervalMs` (default `HEARTBEAT_INTERVAL_MS`). `send` catches transport throw → `false`. Incoming messages: JSON parse + guard `typeof value === 'object' && value !== null && typeof (value as {t?: unknown}).t === 'string'` and `t` ∈ `joined|state|error|closed`, then `onMessage(value as ServerMessage)`. `onerror` is ignored (the close event drives reconnect). `dispose()` calls `close()` then nulls handlers so no further callbacks run.

- [ ] **Step 5: Verify and commit.** `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`. Commit: `[FEAT] Add mobile networking, storage, and helpers`.

---

### Task 4: Session store and room lifecycle state machine

**Files:**
- Create `apps/mobile/src/store/session.ts`, `session.test.ts`
- Create `apps/mobile/src/net/useAppStateForeground.ts` (wired in Task 8)

**Interfaces:**
- `session.ts` exports:
  - `type SessionStatus = 'idle' | ConnectionStatus`
  - `interface Toast { id: number; message: string }`
  - `interface ChallengeReveal { challengerId: string; sourceId: string; guilty: boolean; drawn: 4 | 6; revealedHand: Card[] }`
  - `interface SessionState`:
    ```ts
    code: string | null;
    status: SessionStatus;
    statusSince: number | null;   // ms timestamp of last transition into a non-'open' status (null when open/idle)
    joining: boolean;             // true from create/join/rejoin click until joined or fatal join error
    seq: number;
    view: RoomView | null;
    events: PublicEvent[];        // events from the latest state frame
    eventKey: number;             // increments on every joined/state frame
    toasts: Toast[];
    notice: string | null;        // Home banner (fatal join error / terminal close reason)
    terminal: ClosedReason | null; // set when the room ended/left; RoomRoute navigates Home on it
    reveal: ChallengeReveal | null; // challenger-only challenge reveal modal
    createRoom(name: string): void;
    joinRoom(code: string, name: string): void;
    rejoinRoom(code: string, token: string, name: string): void;
    leaveRoom(): void;
    closeRoom(): void;
    sync(): void;
    updateSettings(patch: RulesConfigPatch): void;
    startGame(): void;
    startNextRound(): void;
    rematch(): void;
    backToLobby(): void;
    removePlayer(playerId: string): void;
    sendAction(action: Action): void;
    setForeground(foreground: boolean): void;
    toast(message: string): void;
    dismissToast(id: number): void;
    dismissReveal(): void;
    clearNotice(): void;
    reset(): void;
    handleServerMessage(message: ServerMessage): void;
    handleSocketStatus(status: ConnectionStatus): void;
    ```
  - `interface SessionDeps { createSocket: (options: RoomSocketOptions) => RoomSocketLike; generateCode: () => string; now: () => number; saveRecentRoom: (room: SavedRoom) => Promise<void> | void; clearRecentRoom: () => Promise<void> | void }`
  - `type SessionStore = UseBoundStore<StoreApi<SessionState>>`
  - `createSessionStore(overrides?: Partial<SessionDeps>): SessionStore`; `useSession = createSessionStore()`.
- Default deps: real `RoomSocket`, `newRoomCode`, `Date.now`, saveRecentRoom → calls `saveRecentRoom` from storage AND updates `useProfile.setState({ recent: room })`; clearRecentRoom → calls `clearRecentRoom` AND `useProfile.setState({ recent: null })`.
- `useAppStateForeground(onChange: (foreground: boolean) => void): void` subscribes to `AppState` `'change'`.

- [ ] **Step 1: Write `session.test.ts` with a `FakeSocket` implementing `RoomSocketLike`.** Test store via `createSessionStore({ createSocket: (opts) => { fake = new FakeSocket(opts); return fake; }, generateCode, now, saveRecentRoom: jest.fn(), clearRecentRoom: jest.fn() })`. `FakeSocket` keeps `sent: ClientMessage[]`, `disposed: number`, `closed: number`, `foregroundCalls: boolean[]`, and exposes `emitMessage(msg)`, `emitStatus(s)`, `open()` (calls `opts.onStatus('open')`), and `joinMessage()` (`opts.getJoinMessage()`). Message fixtures: `makeView(overrides)` for lobby (2 players) and playing (use a `basicPlayingView()` helper with a fixed 2P game view).
  1. **createRoom:** `createRoom('Aya')` → `code` = generated code, `joining` true, socket URL `roomSocketUrl(getServerUrl(), code)`, join message `{t:'join', create:true, name:'Aya'}`; emit `joined { token: 'tok1', seq: 1, view }` → `view`, `seq`, `status 'open'`, `joining false`, `saveRecentRoom` called with `{ code: view.code, token: 'tok1', name: 'Aya', savedAt: now() }`; `terminal`/`notice` null.
  2. **room_exists retry:** generator returns `['AAAAAA', 'BBBBBB']`; first socket errors `room_exists` while `joining` → old socket disposed, new socket created for `BBBBBB` with join create name `'Aya'`, `code` becomes `BBBBBB`; joined on second socket saves token under `BBBBBB`. Six consecutive `room_exists` → `joining false`, `view null`, `code null`, `notice 'Room code taken'`, socket disposed.
  3. **joinRoom:** lower-case input normalized (`joinRoom('k7m2qx', 'Yacine')` → code `'K7M2QX'`, join `{t:'join', name:'Yacine'}`); error `room_not_found` → `notice 'Room not found'`, `joining false`, `status 'closed'`, `code null`, `view null`, socket disposed; joined `{t:'joined', token:'tok2', seq:1, view}` saves recent and sets view.
  4. **rejoinRoom + bad_token fallback:** `rejoinRoom('K7M2QX', 'tokOld', 'Aya')` → join message `{t:'join', token:'tokOld'}`; error `bad_token` → `clearRecentRoom` called, new socket for same code with join `{t:'join', name:'Aya'}`; then joined saves new token. On successful token join (`joined` without token) → `saveRecentRoom` called with existing token and fresh `savedAt`.
  5. **state frames:** update `seq`/`view`/`events`/`eventKey`; events containing `challengeResolved` with `revealedHand` set `reveal` (fields copied) and `dismissReveal()` clears; `challengeResolved` **without** `revealedHand` pushes a toast: guilty → `Challenge succeeded — ${sourceName} draws ${drawn}`; innocent → `Challenge failed — ${challengerName} draws ${drawn}` (names from `view.players`).
  6. **error frames:** once `view` set, `error { code:'illegal_action', message:'Not your turn' }` pushes toast with server message and keeps `view`/`seq` unchanged; `toast('x')`, `dismissToast(id)` work (unique ids).
  7. **closed frames:** for each reason `removed`, `host_closed`, `expired`, `replaced`, `left`: `terminal` set to reason, `view`/`code`/`events`/`reveal` cleared, socket disposed, `status 'closed'`; `notice` equals `closedReasonCopy(reason)` (null for `left`).
  8. **leaveRoom:** sends `{t:'leaveRoom'}` (if open), disposes socket, sets `terminal 'left'`, clears `view`/`code`, `notice null`. **closeRoom:** sends `{t:'closeRoom'}` and leaves socket open awaiting the server's `closed` frame.
  9. **commands:** each of `sync`, `updateSettings({ stackDraw2: true })`, `startGame`, `startNextRound`, `rematch`, `backToLobby`, `removePlayer('p2')`, `sendAction({ type: 'drawCard' })` sends the exact `ClientMessage` when open; when the fake's status is not open nothing is sent and no throw.
  10. **socket status/foreground:** `handleSocketStatus('connecting')` → `status 'connecting'`, `statusSince = now()`; `handleSocketStatus('open')` → `status 'open'`, `statusSince null`; `setForeground(false/true)` forwards to socket (recorded in `foregroundCalls`). `joined` received on reconnect replaces `view`/`seq` and clears `reveal`.
  11. `reset()` returns to initial state (`status 'idle'`, fields cleared, socket disposed).

- [ ] **Step 2: Implement `session.ts`.** Internals: closure holds `let socket: RoomSocketLike | null`, `let mode: 'create' | 'join' | 'token' | null`, `let targetCode`, `let joinName`, `let joinToken`, `let sessionToken` (token from last `joined`), `let createAttempts`, toast id counter.
  - `currentJoinMessage()`: if `sessionToken` → `{ t:'join', token: sessionToken }`; else if mode `'create'` → `{ t:'join', create: true, name: joinName }`; else if mode `'token'` → `{ t:'join', token: joinToken }`; else `{ t:'join', name: joinName }`.
  - `openSocket(code)`: dispose prior socket; create via `deps.createSocket({ url: roomSocketUrl(getServerUrl(), code), getJoinMessage: currentJoinMessage, onMessage: (m) => get().handleServerMessage(m), onStatus: (s) => get().handleSocketStatus(s), random: Math.random })`; call `connect()`.
  - `handleServerMessage`: as tested above. On `joined`: resolve the active token as `sessionToken = message.token ?? sessionToken ?? joinToken`, update `joinToken`, and when `sessionToken !== null` call `saveRecentRoom({ code: message.view.code, token: sessionToken, name: message.view.you.name, savedAt: now() })`; set view/seq/status open/statusSince null/joining false/terminal null/notice null/reveal null/events `[]`, bump `eventKey`; clear `createAttempts`. On `state`: update seq/view/events/eventKey; process `challengeResolved` events (reveal if `revealedHand` else toast). On `error`: if `view === null` and `joining`: `room_exists` + mode create → if attempts < 5 regenerate code (`attempts++`, `code = newCode`, `openSocket(newCode)`) else fail fatal with notice `joinErrorCopy('room_exists')`; `bad_token` + mode token → `void clearRecentRoom()`, `mode = 'join'`, `joinToken = null`, `openSocket(targetCode)`; otherwise fatal: dispose socket, set `joining false, status 'closed', code null, seq 0, view null, terminal null, notice joinErrorCopy(code), events [], reveal null`. If `view !== null`: push toast `message.message || joinErrorCopy(message.code)`. On `closed`: dispose socket, set `terminal: reason, view: null, code: null, seq: 0, events: [], reveal: null, joining: false, status: 'closed', notice: closedReasonCopy(reason)` (keep `statusSince`).
  - `handleSocketStatus`: on change set `status`; `statusSince` marks when the connection stopped being open: `status === 'open' || status === 'idle' ? null : (store.statusSince ?? now())` (a reconnect sequence keeps the original timestamp until `open` clears it).
  - `leaveRoom`: send leave if open, then dispose socket, set `{ terminal: 'left', view: null, code: null, seq: 0, events: [], reveal: null, joining: false, status: 'closed', notice: null }`.
  - `createRoom`: reset previous socket & transient fields (`reset` internals), `createAttempts = 0`, `mode = 'create'`, `joinName = name`, `sessionToken = null`, `const code = deps.generateCode()`, `targetCode = code`, set `{ code, joining: true, status: 'connecting', statusSince: now(), view: null, seq: 0, events: [], reveal: null, terminal: null, notice: null }`, `openSocket(code)`.
  - `joinRoom(rawCode, name)`: normalize with `normalizeRoomCode`; invalid → set `notice: 'Room not found'`, `joining: false` (no socket); else same pattern with mode `'join'`.
  - `rejoinRoom(rawCode, token, name)`: normalize; mode `'token'`, `joinToken = token`, `joinName = name`, `sessionToken = null`; reset fields; open socket.

- [ ] **Step 3: Implement `useAppStateForeground.ts`** (effect subscribes; cleanup removes; callback invoked with `state === 'active'`).

- [ ] **Step 4: Verify and commit.** `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`. Commit: `[FEAT] Add session store and room lifecycle wiring`.

---

### Task 5: Home screen, navigation shell, ToastHost

**Files:**
- Create `apps/mobile/src/screens/HomeScreen.tsx`, `HomeScreen.test.tsx`
- Create `apps/mobile/src/components/ToastHost.tsx`, `ToastHost.test.tsx`
- Update `apps/mobile/app/_layout.tsx` (mount `<ToastHost />` inside provider, after Stack)
- Update `apps/mobile/app/index.tsx` → `HomeScreen`
- Create placeholder `apps/mobile/app/room/[code].tsx` (minimal screen showing room code / "Connecting…" — replaced in Task 8)

**Interfaces:**
- `HomeViewProps`:
  ```ts
  interface HomeViewProps {
    initialName: string;
    recentRoom: SavedRoom | null;
    joining: boolean;
    notice: string | null;
    onCreate(name: string): void;
    onJoin(code: string, name: string): void;
    onRejoin(room: SavedRoom, name: string): void;
    onDismissNotice(): void;
  }
  ```
  Exports `HomeView` (tested) and `HomeScreen` (connected; uses `useSession`, `useProfile`, `useRouter`).
- `ToastHost({ store = useSession }: { store?: SessionStore })`: renders `toasts` from store top-center over content; each toast is a paper/ink pill with `accessibilityLiveRegion="polite"`, with a pressable to dismiss (`dismissToast(id)`); each toast auto-dismisses after 3 500 ms via `setTimeout` (cleared on unmount).

- [ ] **Step 1: Write `ToastHost.test.tsx`** using a test store from `createSessionStore` (fake socket) or a plain mock store: render `<ToastHost store={store} />`; `store.getState().toast('Something failed')` inside `await act(async () => ...)`; assert text visible; press toast → removed; with fake timers, advancing 3 500 ms removes it.

- [ ] **Step 2: Write `HomeView` tests** (`HomeScreen.test.tsx`):
  - Wordmark `UNO` present; name input (accessibilityLabel `Your name`) defaults to `initialName`; Create room + Join room + valid-code gating.
  - Code input filters/upcases: `changeText` with `'k7m2- qx'` → displays `K7M2QX`; Join room disabled until 6 valid chars; pressing Join calls `onJoin('K7M2QX', 'Aya')` (name trimmed/collapsed via `normalizeDisplayName`).
  - Empty/invalid name (`'   '` or 17 chars): pressing Create shows `Enter a name (1–16 characters)` and does not call `onCreate`.
  - `recentRoom` present → button `Rejoin K7M2QX` visible; pressing calls `onRejoin(room, validName)`; absent → no button.
  - `notice` present → alert banner shows copy; press Dismiss calls `onDismissNotice`.
  - `joining` true → Create/Join/Rejoin disabled; pressing create then rerendering `joining` true shows `Connecting…` on the pressed button.
- [ ] **Step 3: Implement `HomeView`.** `PaperBackground` + `SafeAreaView` + `KeyboardAvoidingView`/`ScrollView` (`keyboardShouldPersistTaps="handled"`), wordmark in `fonts.display` ~88 with yellow highlighter swipe behind (rotated ~−2°), name field in a `PaperPanel`, primary `InkButton label="Create room"`, join panel (`PaperPanel`) with code input styled in `fonts.display` spaced, secondary button `Join room` disabled unless valid; rejoin `InkButton variant="secondary" label={`Rejoin ${recentRoom.code}`}`; notice banner (`accessibilityRole="alert"`) with dismiss button; local error text in `palette.red` (body 15). Inputs: `autoCapitalize="characters"`, `autoCorrect={false}`, `maxLength={6}`, `accessibilityLabel="Room code"`; name input `maxLength={16}`, `accessibilityLabel="Your name"`, `placeholder="Player"`. Local `busy` pressed-action state reset when `joining` becomes false.
- [ ] **Step 4: Implement connected `HomeScreen`.** On mount `void useProfile.getState().hydrate()`; read `profile.name`, `profile.recent`, `profile.hydrated`, session `joining`/`notice`/`view`/`code`. Render `<HomeView key={hydrated ? 'ready' : 'initial'} initialName={profile.name || 'Player'} ...>` with callbacks: create/join/rejoin first `void useProfile.getState().setName(name)` then session action (`createRoom(name)`, `joinRoom(code, name)`, `rejoinRoom(room.code, room.token, name)`); dismiss notice → `clearNotice()`. Navigation effect: when `view !== null && code !== null` → `router.push({ pathname: '/room/[code]', params: { code } })`. (Home no longer renders once view is set? keep rendering; navigation occurs once.)
- [ ] **Step 5: `app/index.tsx` renders `<HomeScreen />`; `app/room/[code].tsx` placeholder** uses `useLocalSearchParams<{ code: string }>()`, `useSession`; shows `paper` screen with room code or "Connecting…" and returns to Home via `router.replace('/')` if `view === null` and `status === 'idle'`; Task 6/8 replace it.
- [ ] **Step 6: Verify and commit.** `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`. Commit: `[FEAT] Add Home screen and join flow`.

---

### Task 6: Rules metadata, rules panel, confirm dialog, lobby screen

**Files:**
- Create `apps/mobile/src/game/rules.ts`, `rules.test.ts`
- Create `apps/mobile/src/components/AvatarDisc.tsx`, `ConfirmDialog.tsx`, `ConfirmDialog.test.tsx`
- Create `apps/mobile/src/components/RulesPanel.tsx`, `RulesPanel.test.tsx`
- Create `apps/mobile/src/screens/LobbyScreen.tsx`, `LobbyScreen.test.tsx`
- Update `apps/mobile/app/room/[code].tsx` → render `LobbyScreen` when `view.phase === 'lobby'`

**Interfaces:**
- `rules.ts`:
  - `type RuleToggleKey = 'stackDraw2' | 'stackDraw4' | 'stackDraw4OnDraw2' | 'stackDraw2OnDraw4' | 'sevenZero' | 'jumpIn' | 'drawUntilPlayable' | 'challengeWild4' | 'callUno'`
  - `interface RuleToggleDef { key: RuleToggleKey; label: string; description: string }`
  - `RULE_TOGGLES: readonly RuleToggleDef[]` in design table order with labels/descriptions:
    - `stackDraw2` — `Stack +2 on +2` — `A player facing an active +2 may play another +2 (any color) to raise the draw count.`
    - `stackDraw4` — `Stack +4 on +4` — `A player facing an active +4 may play another Wild Draw Four to raise the draw count.`
    - `stackDraw4OnDraw2` — `Allow +4 on +2` — `A +4 may be stacked onto an active +2.`
    - `stackDraw2OnDraw4` — `Allow +2 on +4` — `A +2 may be stacked onto an active +4.`
    - `sevenZero` — `7-0` — `Playing a 7 swaps hands with a chosen player; playing a 0 rotates all hands in the current direction.`
    - `jumpIn` — `Jump-in` — `Out-of-turn play of an identical card.`
    - `drawUntilPlayable` — `Draw until playable` — `Drawing keeps going until a playable card appears.`
    - `challengeWild4` — `Wild Draw Four challenge` — `Official challenge on a +4; when off, the app blocks illegal +4 plays.`
    - `callUno` — `Call UNO` — `Call/arm UNO when going to one card; opponents may catch for +2; when off, all UNO mechanics disappear.`
  - `OFFICIAL_RULES: RulesConfig` = engine official defaults (`stackDraw2/4/4On2/2On4/sevenZero/jumpIn/drawUntilPlayable: false`, `challengeWild4: true`, `callUno: true`, `matchMode: 'single'`).
  - `MATCH_MODE_OPTIONS = [{ value: 'single', label: 'Single round' }, { value: 'to500', label: 'First to 500' }] as const`.
  - `isOfficialRules(config: RulesConfig): boolean` — compares only the 9 booleans (match length excluded).
  - `officialRulesPatch(): RulesConfigPatch` — the 9 booleans reset to official values (no `matchMode`).
  - `rulesInPlay(config: RulesConfig): string[]` — first the match length label (`First to 500` or `Single round`), then labels of enabled toggles in `RULE_TOGGLES` order.
- `AvatarDisc({ name, tintIndex, size = 40, online, showPresence = false })`: tinted disc (`seatTints[tintIndex % 4]`), 2 px ink border, initial in `fonts.display`; optional presence dot bottom-right (online: solid ink dot in cream ring; offline: hollow dashed ring with `palette.inkMuted`).
- `ConfirmDialog` props: `{ visible: boolean; title: string; message?: string; confirmLabel: string; cancelLabel?: string; destructive?: boolean; onConfirm(): void; onCancel(): void }` (default cancel label `Cancel`). Uses RN `Modal` `transparent`, `onRequestClose={onCancel}`; `PaperPanel`; title body-bold, message inkMuted; buttons secondary Cancel + primary Confirm (`destructive` → red fill, cream label). `accessibilityViewIsModal`.
- `RulesPanel` props: `{ settings: RulesConfig; isHost: boolean; onChange(patch: RulesConfigPatch): void; onReset(): void }`.
- `LobbyViewProps`:
  ```ts
  interface LobbyViewProps {
    view: RoomView;
    onCopyCode(): void;
    onShare(): void;
    onUpdateSettings(patch: RulesConfigPatch): void;
    onResetRules(): void;
    onRemovePlayer(playerId: string): void;
    onStartGame(): void;
    onLeave(): void;
  }
  ```
  Exports `LobbyView` (tested) and `LobbyScreen({ store = useSession }: { store?: SessionStore })`.

- [ ] **Step 1: `rules.test.ts`** — 9 toggles in order with exact labels; `isOfficialRules(OFFICIAL_RULES)` true; `isOfficialRules({ ...OFFICIAL_RULES, matchMode: 'to500' })` true; `isOfficialRules({ ...OFFICIAL_RULES, sevenZero: true })` false; `officialRulesPatch()` has all 9 keys and no `matchMode`; `rulesInPlay({ ...OFFICIAL_RULES, matchMode: 'to500', sevenZero: true })` → `['First to 500', '7-0', 'Wild Draw Four challenge', 'Call UNO']`.
- [ ] **Step 2: Tests & implementations for `AvatarDisc`, `ConfirmDialog`.**
  - `ConfirmDialog.test.tsx`: hidden renders nothing; visible shows title/message; press confirm → `onConfirm`; press cancel → `onCancel`; default cancel label `Cancel`.
  - AvatarDisc covered inside Lobby tests (initial letter, presence dot when online/offline).
- [ ] **Step 3: `RulesPanel` tests + implementation.**
  - Renders header `Rules`, segmented `Single round` / `First to 500`, all 9 switch labels + descriptions.
  - Host pressing `Stack +2 on +2` calls `onChange({ stackDraw2: true })`; pressing an on switch (e.g. `Wild Draw Four challenge`) calls `onChange({ challengeWild4: false })`.
  - Selecting `First to 500` calls `onChange({ matchMode: 'to500' })`; selecting the already-active mode does not call.
  - Non-host: switches `accessibilityState.disabled` true, pressing does nothing, text `Only the host can change the rules` visible, no Reset.
  - `Official rules` indicator visible iff `isOfficialRules(settings)`; host + non-official shows `Reset to official` pressable calling `onReset`; non-host never sees Reset.
- [ ] **Step 4: `LobbyScreen.test.tsx` (LobbyView tests).** Fixtures: `lobbyView({ players, settings, youId })`. Tests:
  - Header shows code, copy pressable calls `onCopyCode`, share pressable calls `onShare`.
  - Player rows: names, `Host` tag on host, `online`/`offline` microcopy (offline row has `offline` text), empty slots `Waiting for a player…` count = 4 − players.length.
  - Host pressing another non-host player row opens confirm titled `Remove ${name}?`; confirming calls `onRemovePlayer(id)`; cancelling does not; pressing own row does nothing.
  - Host with 2 players: `Start game` enabled → `onStartGame`; host alone: `Start game` disabled and `Need 2–4 players` visible.
  - Non-host: no `Start game`, sees `Waiting for the host to start…`, RulesPanel disabled state visible.
  - `Leave room` press → confirm `Leave the room?`; confirm calls `onLeave`; cancel does not.
  - Settings `matchMode: 'to500'` shows scoring note: `First to 500: the winner of each round scores the cards left in every other hand. First to 500 points wins the match.`; hidden for `single`.
  - Connected `LobbyScreen` integration with a test store/fake socket: seeded joined lobby view; pressing `Start game` sends `{t:'startGame'}`; toggling a rule sends `{t:'updateSettings', patch:{sevenZero:true}}`; confirming leave sends `{t:'leaveRoom'}` (recorded before disposal).
- [ ] **Step 5: Implement `LobbyView`/`LobbyScreen`.**
  - Layout: `PaperBackground` + safe area; header row with back button (`accessibilityLabel="Back"`, opens the same leave confirm), centered room code pressable (`accessibilityLabel={`Copy room code ${code}`}`) + share button (`accessibilityLabel="Share room code"`).
  - Player list panel: row per seat (in `view.players` order): `AvatarDisc` with `showPresence`, name, `Host` tag, presence text (`online`/`offline`); host rows for non-host players are pressable (`accessibilityLabel={`Remove ${name}`}`) opening remove confirm; empty dashed slots `Waiting for a player…` to reach 4.
  - `RulesPanel`; when `settings.matchMode === 'to500'` show scoring note (13 sp inkMuted).
  - Footer: host → `Start game` `InkButton` disabled when `players.length < MIN_PLAYERS` (also impossible > 4) with hint `Need 2–4 players` when disabled; non-host → text `Waiting for the host to start…`; `Leave room` secondary button always → opens confirm (`Leave the room?`, message `You can rejoin with this code while your seat is still open.`).
  - Connected `LobbyScreen`: via `useStore(store, s => s.view)`; returns `null` unless `view?.phase === 'lobby'`; copy calls `void Clipboard.setStringAsync(view.code)` then `store.getState().toast('Room code copied')`; share calls `void Share.share({ message: `Join my UNO table — code ${view.code}` })`; settings callbacks call `updateSettings(patch)` / `updateSettings(officialRulesPatch())`; remove/start/leave call store actions.
- [ ] **Step 6: Update `app/room/[code].tsx`** to render `<LobbyScreen />` for lobby phase (other phases still placeholder until Task 8).
- [ ] **Step 7: Verify and commit.** `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`. Commit: `[FEAT] Add lobby screen and rules panel`.

---

### Task 7: Game table components, prompt/seat derivations, hand interaction machine

**Files:**
- Create `apps/mobile/src/game/derive.ts`, `derive.test.ts`
- Create `apps/mobile/src/game/handInteraction.ts`, `handInteraction.test.ts`
- Create `apps/mobile/src/components/PromptBar.tsx`, `PenaltyBanner.tsx`, `TableCenter.tsx`, `Seat.tsx`, `UnoButton.tsx`, `PenaltyTray.tsx`, `Hand.tsx` + tests (`TableCenter.test.tsx`, `Seat.test.tsx`, `Hand.test.tsx`, `GameHud.test.tsx` for PromptBar/PenaltyBanner/UnoButton/PenaltyTray)
- Create `apps/mobile/src/components/sheets/ColorPickerSheet.tsx`, `SwapTargetSheet.tsx`, `Sheets.test.tsx`

**Interfaces:**
- `derive.ts`:
  ```ts
  export function derivePrompt(view: RoomView): string;
  export function derivePenaltyBanner(view: RoomView): string | null;
  export interface SeatSlot { position: 'topCenter' | 'topLeft' | 'topRight' | 'left' | 'right'; player: RoomPlayerInfo; tintIndex: number }
  export function deriveSeatSlots(view: RoomView): SeatSlot[];
  export type UnoButtonMode = 'hidden' | 'arm' | 'call' | 'armed';
  export function deriveUnoButton(game: PlayerGameView, callUnoEnabled: boolean): UnoButtonMode;
  export function reconnectPrompt(elapsedMs: number): string;
  export function shouldShowReconnectScrim(elapsedMs: number): boolean;
  ```
- `handInteraction.ts`:
  ```ts
  export interface HandUiState { selectedCardId: string | null; sheet: null | { kind: 'color' | 'swapTarget'; cardId: string } }
  export type HandEvent = { type: 'tapCard'; cardId: string } | { type: 'pickColor'; color: Color } | { type: 'pickSwapTarget'; playerId: string } | { type: 'dismissSheet' };
  export interface HandContext { hand: Card[]; playableIds: readonly string[]; sevenZero: boolean; playerCount: number }
  export type PlayCommand = { type: 'playCard'; cardId: string; chosenColor?: Color; swapTargetId?: string };
  export function initialHandUi(): HandUiState;
  export function nextHandUi(state: HandUiState, event: HandEvent, context: HandContext): { state: HandUiState; command: PlayCommand | null };
  export function reconcileHandUi(state: HandUiState, context: { hand: Card[]; playableIds: readonly string[] }): HandUiState;
  ```
- Components:
  - `PromptBar({ text }: { text: string })` — yellow highlighter strip + ink text, `accessibilityLiveRegion="polite"`, testID `prompt-bar`.
  - `PenaltyBanner({ text }: { text: string })` — cream/yellow banner above piles with ink border; testID `penalty-banner`.
  - `TableCenter({ topCard, drawPileCount, activeColor, direction, canDraw, disabled = false, onDraw })` — draw pile left (stacked `CardBack`s, pressable `accessibilityRole="button"` `accessibilityLabel="Draw a card"`, enabled iff `canDraw && !disabled`; lifted with `Draw` label when enabled), discard right (top `CardView size="discard"`, tilt −4°, placeholder when null), active color chip (`Red`/`Yellow`/`Green`/`Blue` with color dot; `No color yet` when null), direction indicator (`accessibilityLabel` `Direction clockwise` for 1 / `Direction counter-clockwise` for −1). Hides draw pile count text? Show small count under draw pile (`${drawPileCount} cards` accessibility? optional).
  - `Seat({ player, tintIndex, isCurrent, unoWindowOpen, canCatchUno, autoPlayInMs, disabled = false, onCatchUno })` — `AvatarDisc showPresence`, name, host star when `player.isHost`, card-count pill (`${player.cardCount}` with mini card icon), current-turn yellow highlight (static in this task; animation Task 9), offline dim; countdown chip `auto-play in ${Math.max(0, Math.ceil(autoPlayInMs / 1000))}s` only when `isCurrent && !player.online && autoPlayInMs !== null`; `UNO!` sticker when `player.cardCount === 1 && !(unoWindowOpen && canCatchUno)`; `Catch UNO!` pressable when `unoWindowOpen && canCatchUno` (accessibilityLabel `Catch UNO, ${player.name}`, calls `onCatchUno(player.id)`, disabled when `disabled`). The seat info block (avatar/name/count/status) is `accessible` with `accessibilityLabel` = `${name}, ${cardCount} cards, ${online ? 'online' : 'offline'}${isHost ? ', host' : ''}${isCurrent ? ', their turn' : ''}`; the `Catch UNO!` pressable is a sibling outside that accessible block so both remain reachable by TalkBack.
  - `UnoButton({ mode, disabled = false, onPress })` — `hidden` → null; `arm` → pressable yellow sticker `UNO!` (accessibilityLabel `Call UNO`); `armed` → filled sticker `UNO! called` (non-pressable); `call` → larger pressable `UNO!` (accessibilityLabel `Call UNO now`). Press calls `onPress` unless disabled.
  - `PenaltyTray({ count, challengeable, canStack, disabled = false, onAccept, onChallenge })` — primary `Take +${count}` → `onAccept`; when `challengeable` a `Challenge` button → `onChallenge`; when `canStack` text `or stack a +2 / +4`; buttons disabled when `disabled`.
  - `Hand({ hand, playableIds, selectedCardId, drawnCardId, canPass, disabled, onTapCard, onPassTurn })` — horizontal `ScrollView` overlapped row computed from measured width (`onLayout`; fallback width 360): `step = n <= 1 ? 0 : Math.min(72, (width - 64) / (n - 1))`; each card `marginLeft: i === 0 ? 0 : step - 64`; `CardView size="hand"` with state: selected → `'selected'`, playable → `'playable'`, else `'dim'`; Pressable wrapper (testID `hand-card-${card.id}`, `accessibilityRole="button"`, `accessibilityLabel={cardAccessibilityLabel(card, effectiveState)}`, `accessibilityState={{ selected: isSelected, disabled: disabled || !isPlayable }}`, `disabled={disabled || !isPlayable}`, `onPress={() => onTapCard(card.id)}`); zIndex selected higher; drawn card shows `+` marker (`testID="drawn-marker"`); when `canPass` render `Keep & pass` button (`accessibilityLabel="Keep and pass"`) → `onPassTurn` (disabled when disconnected).
  - `ColorPickerSheet({ visible, onPick, onDismiss })` — RN Modal `visible` transparent, `onRequestClose={onDismiss}`; backdrop pressable testID `sheet-backdrop`; paper sheet title `Choose a color`; four big buttons `Red`, `Yellow`, `Green`, `Blue` (color dot + name; accessibilityLabel equal to color name) calling `onPick(color)`; cancel button `Cancel` → onDismiss.
  - `SwapTargetSheet({ visible, targets, onPick, onDismiss })` — Modal sheet title `Swap hands with…`; row per target: name + `${target.cardCount} cards` (accessibilityLabel `${name}, ${cardCount} cards`), press → `onPick(target.id)`; backdrop/`Cancel` → onDismiss.

- [ ] **Step 1: `derive.test.ts`** (view fixtures): exact prompt copy for each branch — your turn `Your turn — play a card or draw`; opponent `Aya's turn`; opponent offline with `autoPlayInMs: 12_000` → `Aya is offline — playing for them in 12s`; offline with `autoPlayInMs: 0` → `... in 0s`; opponent offline with `autoPlayInMs: null` → `Aya's turn`; chooseColor yours `Choose a color`, other `Waiting for Aya to choose a color`; penalty yours challengeable `You must take +4 or challenge`, non-challengeable `You must take +4`; opponent challengeable `Aya must take +6 or challenge`; drawn card `You drew a Red 7 — play it or keep it`; jump-in available (not your turn, `jumpInOpen`, playable ids non-empty) `You can jump in — play a matching card`; offline override wins over pending texts for offline other actor. `derivePenaltyBanner`: `+6 to Aya — stack or take` / `+4 to Aya — stack or take` / null. `deriveSeatSlots`: 2P→1 topCenter; 3P→`topLeft`,`topRight` in cyclic order after viewer; 4P→`left`,`topCenter`,`right`; `tintIndex` equals original players index. `deriveUnoButton`: switch off→`hidden`; `canCallUnoNow`→`call`; `canArmUno`→`arm`; armed state (canArmUno false, canDraw true, 2 cards, current=you, phase playing)→`armed`; otherwise hidden. `reconnectPrompt(0)` → `Reconnecting…`; `reconnectPrompt(9_999)` → `Reconnecting…`; `reconnectPrompt(10_000)` → `Still reconnecting… retrying`; `shouldShowReconnectScrim(2999)` false, `3000` true.
- [ ] **Step 2: `handInteraction.test.ts`** — first tap selects only; second tap on non-wild numeric plays `{type:'playCard', cardId}` and clears selection; third tap before state update sends nothing; tapping another playable moves selection; tapping unplayable ignored; tapping while a sheet is open ignored; wild and wild4 second tap opens `{kind:'color'}` with no command; `pickColor('blue')` returns command with `chosenColor:'blue'` and clears state; `dismissSheet` clears with no command; 7 with `sevenZero:true, playerCount:3` opens `{kind:'swapTarget'}` and `pickSwapTarget('p2')` returns `swapTargetId:'p2'`; 7 with `sevenZero:true, playerCount:2` plays immediately with no `swapTargetId`; 7 without 7-0 plays immediately; 4-player +4 stack play requiring color works through the same color path. `reconcileHandUi`: selected card removed from hand → cleared; selected card no longer playable → selection kept? Pin: selection cleared only when the card is absent from `hand`; open sheet cleared when its card is absent from `hand` or not in `playableIds`; otherwise state unchanged.
- [ ] **Step 3: Component tests + implementations** per the interface/copy contract above (`TableCenter.test.tsx` draw press/disabled/color/direction; `Seat.test.tsx` accessibilityLabel, countdown text, Catch UNO press, sticker, online dim; `GameHud.test.tsx` PromptBar text/testID, PenaltyBanner, UnoButton modes/press/disabled, PenaltyTray accept/challenge/stack hint; `Hand.test.tsx` render labels, press playable vs unplayable/disabled, selected accessibilityState, Keep & pass visibility + press, drawn marker; `Sheets.test.tsx` color pick & dismiss, swap target pick & dismiss, hidden when `visible=false`). Implement components with Paper & Ink styles from tokens (hard shadows, ink borders, Space Grotesk 15–16 copy, Archivo Black counts/stickers); no `elevation`.
- [ ] **Step 4: Verify and commit.** `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`. Commit: `[FEAT] Add game table components and hand logic`.

---

### Task 8: Results, menu, challenge reveal, GameScreen, final room route

**Files:**
- Create `apps/mobile/src/game/results.ts`, `results.test.ts`
- Create `apps/mobile/src/components/sheets/ChallengeRevealModal.tsx`, `RoundResultSheet.tsx`, `MatchResultSheet.tsx`, `MenuSheet.tsx`, `sheets/Results.test.tsx`
- Create `apps/mobile/src/screens/GameScreen.tsx`, `GameScreen.test.tsx`
- Replace `apps/mobile/app/room/[code].tsx` with the final `RoomRoute`

**Interfaces:**
- `results.ts`:
  ```ts
  export interface ResultRow { playerId: string; name: string; isWinner: boolean; remainingCards: Card[]; handPoints: number; totalScore: number }
  export interface ResultSummary { winnerId: string; winnerName: string; roundPoints: number; rows: ResultRow[]; isSingleRound: boolean; matchWinnerId: string | null }
  export function summarizeResult(view: RoomView): ResultSummary | null;
  ```
  From `view.game?.roundResult` (`winnerId`, `roundPoints`, `scores`, `hands`, `matchWinnerId`): rows for each seated player in `view.players` order; `remainingCards = hands[id] ?? []`; `handPoints = sum(cardPoints(c))`; `totalScore = scores[id] ?? 0`; `isWinner = id === winnerId`; `isSingleRound = view.settings.matchMode === 'single'`; `winnerName` from `view.players` (fallback `Player`); `matchWinnerId = roundResult.matchWinnerId ?? null`. Null when no `roundResult`.
- Sheets:
  - `ChallengeRevealModal({ reveal, sourceName, onClose }: { reveal: ChallengeReveal | null; sourceName: string; onClose(): void })`: null when `reveal === null`; Modal title `Challenge!`; verdict `Guilty — ${sourceName} draws 4` / `Innocent — you draw 6`; renders `revealedHand` as `CardView size="hand"` wrapped grid with each card wrapped in an accessible View labelled `cardLabel(card)`; non-wild cards get a yellow ring highlight when guilty; button `Continue` → `onClose`.
  - `RoundResultSheet({ summary, isHost, onNextRound, onBackToLobby })`: bottom sheet overlay (non-dismissable Modal) headline `${winnerName} wins the round`; `+${roundPoints} points`; rows for each player (opponents' remaining cards as `CardView size="mini"` with point labels using `cardPoints`, `handPoints`, running total `totalScore`); primary `Next round` → `onNextRound`; host-only secondary `Back to lobby` → `onBackToLobby`.
  - `MatchResultSheet({ summary, isHost, onRematch, onBackToLobby })`: headline `single` → `${winnerName} wins!`; `to500` → `${winnerName} wins the match!`; score table (single: winner `roundPoints`, others `handPoints`; to500: `totalScore` for every row); primary `Rematch` → `onRematch`; host-only `Back to lobby` → `onBackToLobby`.
  - `MenuSheet({ visible, view, onCopyCode, onRemovePlayer, onBackToLobby, onLeave, onCloseRoom, onDismiss })`: sheet with room code + copy pressable (`Copy room code ${code}`); `Rules in play` list from `rulesInPlay(view.settings)`; host extras only when `view.you.isHost`: offline players rows `Remove ${name}` (only in `playing`/`roundOver`/`matchOver`, for seats `online === false`), `Back to lobby` only when phase `roundOver`/`matchOver`, `Close room`; everyone: `Leave room`; backdrop / `onRequestClose` → `onDismiss`.
- `GameScreen({ store = useSession }: { store?: SessionStore })` — full game table assembled from Task 7 components; returns `null` when `view === null` or `view.phase === 'lobby'`.
- `RoomRoute` (`app/room/[code].tsx`): `useLocalSearchParams<{ code: string }>()`; `useSession`; `useRouter`; `useAppStateForeground((fg) => useSession.getState().setForeground(fg))`; navigation effect: when `terminal !== null` → `router.canGoBack() ? router.back() : router.replace('/')`; render:
  - `view === null`: if `joining`/`status === 'connecting' || 'reconnecting'` → `PaperBackground` + "Joining room…" text; else `<Redirect href="/" />` (expo-router `Redirect`).
  - `view.phase === 'lobby'` → `<LobbyScreen />`.
  - `view.phase` in `playing`/`roundOver`/`matchOver` → `<GameScreen />`.

- [ ] **Step 1: `results.test.ts`** — fixture `roundResult` 2P single round (winner A, A hand empty, B hand `[red 5 (5), wild (50)]`, roundPoints 55, scores `{ A: 55, B: 0 }`): rows, handPoints (0/55), totalScore (55/0), isSingleRound true. to500 fixture with matchWinnerId + cumulative scores → `isSingleRound false`, totals carried. `summarizeResult` returns null when `roundResult` null / game null.
- [ ] **Step 2: Sheet tests + implementations** (`Results.test.tsx`):
  - ChallengeRevealModal: null reveal renders nothing; guilty shows `Guilty — Aya draws 4`, revealed cards labelled (`Red 2`), press `Continue` → `onClose`; innocent shows `Innocent — you draw 6`.
  - RoundResultSheet: shows winner headline + `+55 points`, opponent remaining cards' point values (5, 50), `Next round` → `onNextRound`, host sees `Back to lobby` → `onBackToLobby`, non-host doesn't.
  - MatchResultSheet: single headline `Aya wins!`, to500 headline `Aya wins the match!`, column values differ per mode, `Rematch` → `onRematch`, host-only `Back to lobby`.
  - MenuSheet: rules in play lines; host sees `Remove Aya` for offline seat, `Back to lobby` only at roundOver/matchOver, `Close room` + `Leave room`; non-host sees only `Leave room` + rules; callbacks fire.
- [ ] **Step 3: `GameScreen.test.tsx`** with `createSessionStore` + `FakeSocket` (reuse a small local helper; not shared with Task 4):
  Build a playing `RoomView` fixture (`2P`: you = A with hand `[red 5 (playable), wild (playable), blue skip (dim)]`, top red 5, opponent B `Aya` 4 cards online, `autoPlayInMs: null`) → seed via `handleServerMessage(joined)` + `state`.
  Tests:
  1. Renders prompt `Your turn — play a card or draw`, hand card labels `Red 5, playable`, `Wild, playable`, `Blue Skip`; double-tap red 5 → fake socket received exactly one `{t:'action', action:{type:'playCard', cardId:'red5'}}`; a third immediate tap sends nothing.
  2. Double-tap wild → `Choose a color` sheet appears and no message sent; pick `Blue` → sends `{type:'playCard', cardId:'wild', chosenColor:'blue'}`; dismissing the sheet sends nothing.
  3. Draw pile press → `{type:'drawCard'}`; post-draw fixture (`drawnCardId:'red5'`, `canPass:true`) shows prompt `You drew a Red 5 — play it or keep it` and `Keep & pass` → `{type:'passTurn'}`.
  4. Penalty responder fixture (`pending penalty count 6, challengeable true, stackableCardIds ['d2']`): `Take +6` → `acceptPenalty`; `Challenge` → `challengeWild4`; stack hint visible.
  5. UNO: 2-card turn arm mode press → `{type:'callUno'}`; call window mode press → `{type:'callUno'}`; opponent seat with `canCatchUno` and `unoWindowOpen` → pressing `Catch UNO, Aya` sends `{type:'action', action:{type:'catchUno'}}`.
  6. Offline: opponent current offline with `autoPlayInMs: 12_000` → prompt `Aya is offline — playing for them in 12s`; advance fake timers 1000 ms (state `autoPlayInMs` recomputed? countdown is from static prop; skip ticking here—Task 9) — assert seat shows `auto-play in 12s`.
  7. Disconnected: `handleSocketStatus('reconnecting')` → prompt `Reconnecting…`, hand/draw/pass/UNO/catch presses do not send; with fake timers/setSystemTime, after 3 000 ms scrim testID `reconnect-scrim` visible; after 10 000 ms prompt `Still reconnecting… retrying`.
  8. Results: `roundOver` state → RoundResultSheet rendered, `Next round` sends `{t:'startNextRound'}`; `matchOver` state → MatchResultSheet, `Rematch` sends `{t:'rematch'}`; host `Back to lobby` sends `{t:'backToLobby'}`.
  9. Menu: open menu (`accessibilityLabel="Menu"`); `Leave room` → confirm `Leave the room?` with mid-round message `Leaving mid-round returns your cards to the draw pile.` → confirm sends `{t:'leaveRoom'}`; host `Close room` confirm `Close the room?` → `{t:'closeRoom'}`; host offline player row in menu → confirm `Remove ${name}?` → `{t:'removePlayer', playerId}`.
  10. Reveal: state frame with `challengeResolved` event carrying `revealedHand` → `Challenge!` modal shown; `Continue` calls `dismissReveal` (modal disappears from store `reveal`).
  11. Phase change while sheet open: open color sheet, then deliver a new state where phase is `matchOver` (or the card is no longer playable) → sheet closes (via `reconcileHandUi`/phase effect) and MatchResultSheet shows. Terminal: `closed {reason:'removed'}` → GameScreen renders `null` (view cleared) and store notice set.
- [ ] **Step 4: Implement `GameScreen.tsx`.** Composition top→bottom: `PaperBackground`; top-right `Menu` button; opponent seat arc from `deriveSeatSlots(view)` (absolute positions: `topCenter` top 0 centered; `topLeft` left 8 top 16; `topRight` right 8 top 16; `left` left 4 top 96; `right` right 4 top 96); `PenaltyBanner` when `derivePenaltyBanner(view)` non-null; `TableCenter` (`topCard: game.topCard`, `drawPileCount`, `activeColor`, `direction`, `canDraw: game.you.canDraw && connected`, `disabled: !connected`, `onDraw` → `sendAction({type:'drawCard'})`); `PromptBar` text = `connected ? promptText : reconnectPrompt(elapsed)`; when `game.pending?.youAreResponder` render `PenaltyTray` with `count`, `challengeable: game.pending.challengeable`, `canStack: game.you.stackableCardIds.length > 0`, `disabled: !connected`, `onAccept` → `sendAction({type:'acceptPenalty'})`, `onChallenge` → `sendAction({type:'challengeWild4'})`; `Hand` + `UnoButton` (`deriveUnoButton(game, view.settings.callUno)`; `onPress` → `sendAction({type:'callUno'})`); sheets `ColorPickerSheet`/`SwapTargetSheet` driven by `HandUiState`; `MenuSheet`; `ChallengeRevealModal` from `store(s => s.reveal)`; `RoundResultSheet` when `view.phase === 'roundOver'` (`summarizeResult(view)`, `isHost: view.you.isHost`); `MatchResultSheet` when `view.phase === 'matchOver'`; `ConfirmDialog` for leave/close/remove; reconnect scrim overlay (`testID="reconnect-scrim"`) when `shouldShowReconnectScrim(elapsed)` while `!connected` (absolute fill, `rgba(23,23,23,0.45)`, `PaperPanel` text `reconnectPrompt(elapsed)`). All callbacks use `store.getState()` actions; hand reducer dispatches commands via `sendAction({ type: 'playCard', ...command })` omitting `type` mismatch carefully (PlayCommand.type is `'playCard'`, same shape as engine Action). `connected = status === 'open'`; elapsed ticker hook: `useEffect` interval 500 ms while `!connected && statusSince !== null`, state `now = Date.now()`; `elapsed = statusSince === null ? 0 : Math.max(0, now - statusSince)`. Reset `HandUiState` via `reconcileHandUi` on each `eventKey` change and when phase !== 'playing'; close menu/confirm on phase change or `terminal`. Menu open/confirm state local.
  - `GameScreen` should keep card animations/haptics placeholders minimal (Task 9 adds motion): reuse Task 7 components as-is.
- [ ] **Step 5: Replace `app/room/[code].tsx`** with `RoomRoute` per interface. Import `Redirect` from `expo-router`. Note `room` routes hidden header via root layout.
- [ ] **Step 6: Verify and commit.** `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck && pnpm --filter @uno/mobile exec expo export --platform android --output-dir /tmp/uno-mobile-export`. Commit: `[FEAT] Add results, menu, and room screen`.

---

### Task 9: Animations, haptics, reduced motion, final assets, accessibility pass, docs, final verification

**Files:**
- Create `apps/mobile/src/game/haptics.ts`, `haptics.test.ts`
- Create `apps/mobile/src/theme/motion.ts`, `useReducedMotion.ts`
- Create `apps/mobile/scripts/generate_assets.py`; regenerate `apps/mobile/assets/{icon.png,adaptive-icon.png,splash-icon.png}`
- Update `apps/mobile/src/components/{Seat,Hand,TableCenter}.tsx`, `src/components/sheets/*.tsx`, `src/screens/GameScreen.tsx`, `app/room/[code].tsx` with motion/haptics/reduced-motion wiring
- Create `apps/mobile/README.md`
- Update `apps/mobile/app.json` if splash/icon settings need final touches

**Interfaces:**
- `motion.ts`: `export const durations = { fast: 180, normal: 240, slow: 320 } as const`.
- `useReducedMotion(): boolean` — reads `AccessibilityInfo.isReduceMotionEnabled()` and subscribes to `'reduceMotionChanged'`; defaults `false`; unsubscribes on unmount.
- `haptics.ts`: `export type HapticCue = 'select' | 'play' | 'draw' | 'win' | 'warning'`; `export async function haptic(cue: HapticCue, reducedMotion: boolean): Promise<void>` — no-op when `reducedMotion`; maps: `select`/`play`/`draw` → `impactAsync(ImpactFeedbackStyle.Light)`; `win` → `notificationAsync(NotificationFeedbackType.Success)`; `warning` → `notificationAsync(NotificationFeedbackType.Warning)`; swallow all errors.
- Motion helpers/wiring (all skipped when `reducedMotion` is true):
  - `Seat`: current-turn highlight gentle scale pulse (`withRepeat(withSequence(withTiming(1.03,{duration:240}), withTiming(1,{duration:240})), -1, true)`), UNO sticker pop on appearance (`scale 0.8→1.12→1`), `Catch UNO!` quick shake on press acknowledgement.
  - `TableCenter`: discard top card enters with `FadeIn` + rotation settle (`key={topCard.id}` on an `Animated.View`), direction indicator rotates 180° with `withTiming(..., {duration: durations.normal})` when `direction` flips, draw pile press feedback translate.
  - `Hand`: selected card lift/scale animated (or rely on state styles + `LinearTransition` for hand reflow); behavior unchanged.
  - Sheets (`ColorPickerSheet`, `SwapTargetSheet`, `MenuSheet`, `RoundResultSheet`, `MatchResultSheet`, `ChallengeRevealModal`, `ConfirmDialog`): slide-up / fade-in entering using Reanimated entering presets; round result rows stagger (`FadeInDown.delay(index * 60)`); `ChallengeRevealModal` cards stagger.
  - `GameScreen`: reconnect scrim `FadeIn`; card-count tick — when `events` contain `cardsDrawn`/`penaltyAccepted`, briefly animate a small `CardView size="mini"` flying between the draw pile and the affected seat while pulsing that seat's count pill (approximate transforms; public info only); haptic calls — `select` when selecting a card, `play` on sending `playCard`, `draw` on draw press, `win` when entering `matchOver` with `roundResult.matchWinnerId === view.you.id` (handle once per match via ref), `warning` on `unoCaught`/`challengeResolved` events where viewer is target/challenger loser (dedupe by `eventKey`). Haptics only when `connected`.
- Asset script: `scripts/generate_assets.py` using PIL:
  - `icon.png` 1024×1024 RGB: paper `#F5EFE2` background with 9 px grid ink dots at 8 % alpha, yellow rotated swipe polygon (`#FFC71F`) behind ink `UNO` in Archivo Black (`../node_modules/@expo-google-fonts/archivo-black/400Regular/ArchivoBlack_400Regular.ttf`), wordmark centered ~65 % width.
  - `adaptive-icon.png` 1024×1024 RGBA: transparent background, ink `UNO` + yellow swipe within the central safe zone (~66 %), so Android's paper `backgroundColor` shows through.
  - `splash-icon.png` 1024×1024 RGBA: transparent, ink `UNO` + yellow swipe centered (splash plugin uses `#F5EFE2` background).
  - Script is deterministic and re-runnable; commit the generated PNGs; verify sizes/modes with PIL.
- README (`apps/mobile/README.md`): stack + versions; env (`EXPO_PUBLIC_SERVER_URL`); local dev with `pnpm --filter @uno/server dev`, USB device `adb reverse tcp:8787 tcp:8787` (+ `tcp:8081` if Metro needs it) vs LAN IP vs emulator `10.0.2.2`; `pnpm --filter @uno/mobile start` / `android`; tests/typecheck/export commands; deploy (`wrangler deploy`, set production URL); EAS preview APK (`eas build -p android --profile preview`, login required) / local build notes; manual playtest checklist from design §8 (create/join by code, full official round, each toggle set, wild/7/+4/challenge/UNO flows, airplane-mode disconnect → auto-play → reconnect, background/foreground, host transfer, expiry message, TalkBack pass, fontScale 1.3, 360 dp + large phone); troubleshooting (Expo Go SDK 58, `room_not_found` when env URL unreachable).

- [ ] **Step 1: Write tests** `haptics.test.ts` (mock `expo-haptics`: each cue maps to expected mock fn; `reducedMotion: true` → no calls; rejection from haptics swallowed without throwing) and `useReducedMotion` test via `await renderHook(() => useReducedMotion())` with mocked `AccessibilityInfo.isReduceMotionEnabled` resolving true/false and captured listener firing `true`.
- [ ] **Step 2: Implement motion/haptics + wire into components.** Add Reanimated imports and `useReducedMotion()` inside the components; with the jest Reanimated mock, entering animations are no-ops and all existing component/game tests must stay green unchanged. Do not change any pinned copy, accessibility labels, or testIDs from Tasks 7–8. Manual accessibility pass: verify every interactive element has role+label (add any missing, update tests only if a label was genuinely missing in Task 7/8 and note it), ensure `PromptBar` has `accessibilityLiveRegion="polite"`, sheets have `accessibilityViewIsModal`, touch targets ≥ 44 dp (icon buttons use `hitSlop`).
- [ ] **Step 3: Generate assets** with `python3 apps/mobile/scripts/generate_assets.py`; verify PNGs (1024×1024, icon RGB, adaptive/splash RGBA); commit PNGs + script. Do not commit temporary files.
- [ ] **Step 4: Write README.**
- [ ] **Step 5: Full verification (all from worktree root):**
  - `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`
  - `pnpm -r test && pnpm -r typecheck` (engine 239, protocol 54, server 75, mobile suite all green; pristine output)
  - `pnpm --filter @uno/mobile exec expo export --platform android --output-dir /tmp/uno-mobile-export` (exit 0; no repo artifacts)
  - `git status --short` clean.
- [ ] **Step 6: Commit** `[FEAT] Add polish, assets, and mobile docs`. Report any deviations (e.g., a dependency needed for jest or Metro) and the final manual-device checklist items still to run on hardware.

---

## Done criteria for Plan 3

- `apps/mobile` exists with the routes, stores, networking, screens, cards, sheets, and tests described above; `pnpm -r test` and `pnpm -r typecheck` green across all four packages; `expo export --platform android` succeeds.
- Home / Lobby / Game table / Results / Menu / Challenge reveal / reconnect & error UX match design §5.4 and the copy pinned here; every `RoomView` phase and terminal reason is handled.
- No client-side legality decisions; all hints come from `PlayerGameView`; privacy and token handling follow Global Constraints.
- Final assets/icon/splash generated; README documents dev, device, deploy, and the manual two-device playtest checklist (the physical playtest and APK/deploy remain manual user steps).
