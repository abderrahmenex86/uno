# UNO Mobile Dark Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a runtime Light / Dark / System appearance setting to `apps/mobile` — an inverted Ink & Paper dark palette, persisted preference (default System), toggle on Home and in the room Menu sheet, dark splash/status bar, and all existing components converted to theme tokens while light mode stays pixel-identical.

**Architecture:** `src/theme/tokens.ts` keeps fixed brand tokens (fonts, radii, shadow offsets, card sizes, suit colors, seat tints, yellow/red/blue/green, fixed dark ink `#171717`/cream `#FFFDF6`) and adds two frozen semantic color sets `lightTheme`/`darkTheme: ThemeColors`. A small zustand store (`src/store/theme.ts`) persists `ThemePreference = 'system' | 'light' | 'dark'` via AsyncStorage (`src/storage/theme.ts`, key `uno.theme.preference`), and `src/theme/useTheme.ts` resolves `{ mode, colors }` from the preference + React Native `useColorScheme()`; `useThemedStyles(factory)` memoizes a component's `StyleSheet` per color set. Components call `useTheme()`/`useThemedStyles()` directly (no provider). A shared `ThemeToggle` segmented control is rendered on Home and inside `MenuSheet`. `app/_layout.tsx` hydrates the theme before hiding the splash, drives StatusBar style/Stack background/`SystemUI` root color, and `app.json` switches to `userInterfaceStyle: "automatic"` with a dark splash variant.

**Tech Stack:** Existing Expo SDK 58 app (React Native 0.88, React 19.3, TypeScript strict, zustand 5, jest-expo + RNTL 14, Reanimated 4 mocked in Jest, `expo-splash-screen`, `expo-system-ui` already installed) + Python PIL asset script.

**Spec:** `docs/superpowers/specs/2026-12-27-uno-dark-mode-design.md` (binding; amends `2026-12-25-uno-mobile-app-design.md` §2/§5.5). Design doc wins on behavior; this plan pins token names/values, store/hook signatures, component mapping, and test values.

## Global Constraints

- TypeScript strict; no `any`/`@ts-ignore`/`@ts-expect-error`; **no new runtime dependencies** (use `react-native` `useColorScheme`, existing `expo-system-ui`, `react-native-svg`, etc.).
- **Light mode stays pixel-identical:** every `lightTheme` value equals the current light token value (table below); no copy, accessibility label, testID, layout, or motion changes except adding `ThemeToggle`.
- **Token discipline:** neutral surfaces/text/borders/shadows/scrims/buttons come from `colors` (`useTheme()`); fixed brand/on-color elements keep `palette` (`palette.ink` = `#171717`, `palette.cream` = `#FFFDF6`, `palette.yellow`, `palette.yellowOffset`, `palette.red/blue/green`, `suitColors`, `seatTints`) — **never** invert text/borders drawn on yellow, pastel discs, danger red, or card faces.
- **Theme tokens (exact values):**
  | token | lightTheme | darkTheme |
  |---|---|---|
  | `background` | `#F5EFE2` | `#161513` |
  | `backgroundDot` | `rgba(23,23,23,0.08)` | `rgba(242,235,221,0.07)` |
  | `surface` | `#FFFDF6` | `#24211C` |
  | `ink` | `#171717` | `#F2EBDD` |
  | `inkMuted` | `rgba(23,23,23,0.55)` | `rgba(242,235,221,0.62)` |
  | `shadow` | `#171717` | `#000000` |
  | `scrim` | `rgba(23,23,23,0.45)` | `rgba(0,0,0,0.6)` |
  | `primaryFill` / `primaryLabel` / `primaryShadow` | `#171717` / `#FFFDF6` / `#F0A000` | `#F2EBDD` / `#171717` / `#F0A000` |
  | `secondaryFill` / `secondaryBorder` / `secondaryLabel` / `secondaryShadow` | `#FFFDF6` / `#171717` / `#171717` / `#171717` | `#24211C` / `#F2EBDD` / `#F2EBDD` / `#000000` |
  | `ghostLabel` | `#171717` | `#F2EBDD` |
  | `dangerFill` / `dangerLabel` / `dangerShadow` | `#E33D4A` / `#FFFDF6` / `#171717` | `#E33D4A` / `#FFFDF6` / `#000000` |
- **Cards are theme-independent:** `CardView`/`CardBack`/glyphs/suit colors do not change (only their hard shadow uses `colors.shadow`). `PromptBar` keeps yellow fill + fixed `palette.ink` border/text in both themes (no conversion).
- **Preference:** `'system'` default; AsyncStorage key `uno.theme.preference`; invalid/missing/read-error → `'system'`, write errors swallowed; resolved mode: preference `system` → `useColorScheme() === 'dark' ? 'dark' : 'light'`, else preference. Hydrated before splash hides.
- **Toggle:** shared `ThemeToggle` segmented control (`System`, `Light`, `Dark`; accessible buttons with `accessibilityState.selected`), placed on **Home** (below Join panel) and in **MenuSheet** (under Rules in play / Appearance row). Switching is immediate, persists, and must not reset local screen/sheet state.
- **System surfaces:** `app.json` `userInterfaceStyle: "automatic"`; expo-splash-screen plugin adds `dark: { image: "./assets/splash-icon-dark.png", backgroundColor: "#161513" }`; `scripts/generate_assets.py` writes a 1024×1024 RGBA `splash-icon-dark.png` (cream `#F2EBDD` `UNO` + yellow swipe, transparent); StatusBar light icons in dark / dark icons in light; Stack background follows theme; `SystemUI.setBackgroundColorAsync(colors.background)` best-effort on mode change.
- **Testing:** jest-expo + RNTL 14 async APIs; existing 357 mobile tests must stay green unchanged in light mode (additive dark-mode tests allowed; existing tests may only be adapted if they asserted colors that legitimately move to theme tokens — keep light expectations identical). Test files reset `useThemeStore` (`preference: 'system', hydrated: false`) and restore `Appearance`/`useColorScheme` mocks. Test output pristine. Commit messages `[ACTION]` under 60 chars; branch `feat/dark-mode`; never push. No subagents by implementers.
- **Git hub:** worktree `/home/abderrahmene/portfolio/projects/UNO/.worktrees/feat-dark-mode`, branch `feat/dark-mode` off `main` (`f1aa5e4`).

## Review Focus

1. **Live theme switching without losing state** — toggling Dark/Light/System on Home or inside an open MenuSheet re-renders every mounted surface (sheet panels, prompt bar, toasts, status bar, shadows) without remounting components or resetting hand selection / confirm targets / menu open state. Pinned in Tasks 1–3 tests.
2. **Preference vs system at launch and live system changes** — stored `dark` beats a light system (and vice versa); missing/invalid/error → `system`; hydration completes before splash hides (no light flash); while preference is `system`, an OS scheme change updates the UI live. Pinned in Task 1 tests.
3. **On-color contrast traps** — yellow highlighter surfaces (PromptBar, UNO stickers, selection rings, highlight swipes, switch on-state, active-color chip), pastel seat discs, destructive red buttons and card faces keep fixed dark ink/cream text in dark mode (never cream-on-yellow). Pinned in Tasks 2–3 dark render tests + manual Pixel check.
4. **Light-mode pixel regression** — light theme exact values, existing CardView/card tests untouched, existing component tests green; `ThemeToggle` default selected `System`. Pinned in Tasks 1–4.
5. **Storage failure resilience** — AsyncStorage read/write failures degrade to default `system` / in-memory toggle without throwing; toggle still updates instantly. Pinned in Task 1 tests.

---

## File map

```
apps/mobile/
├── app.json                                  # automatic UI style + dark splash plugin option
├── app/_layout.tsx                           # theme hydration, dynamic StatusBar/Stack/SystemUI
├── scripts/generate_assets.py                # + splash-icon-dark.png
├── assets/splash-icon-dark.png               # new 1024×1024 RGBA
├── README.md                                 # + Appearance section
└── src/
    ├── theme/tokens.ts                       # + ThemeMode, ThemeColors, lightTheme, darkTheme; palette cleanup in Task 4
    ├── theme/useTheme.ts                     # useTheme, useThemedStyles
    ├── theme/tokens.test.ts                  # + theme assertions
    ├── theme/useTheme.test.ts                # new
    ├── storage/theme.ts + theme.test.ts      # new
    ├── store/theme.ts + theme.test.ts        # new
    ├── components/ThemeToggle.tsx + .test.tsx# new
    ├── components/{PaperBackground,PaperPanel,InkButton,ToastHost,ConfirmDialog,AvatarDisc,RulesPanel}.tsx
    ├── components/{PenaltyBanner,TableCenter,Seat,UnoButton,PenaltyTray,Hand}.tsx
    ├── components/sheets/{ColorPickerSheet,SwapTargetSheet,ChallengeRevealModal,RoundResultSheet,MatchResultSheet,MenuSheet}.tsx
    ├── screens/{HomeScreen,LobbyScreen,GameScreen}.tsx
    └── **/*.test.tsx                         # existing tests unchanged in light; new dark assertions
```
`CardView.tsx`/`CardBack` consume `colors.shadow` for the hard shadow only (faces/keylines/glyphs fixed); `icons.tsx` and `PromptBar.tsx` stay fixed brand/card colors (PromptBar yellow + `palette.ink` in both themes).

---

### Task 1: Theme tokens, storage, store, hooks, ThemeToggle, root chrome + dark splash

**Files:**
- Modify `apps/mobile/src/theme/tokens.ts` (add `ThemeMode`, `ThemeColors`, `lightTheme`, `darkTheme`; keep all existing exports unchanged in this task)
- Create `apps/mobile/src/storage/theme.ts`, `theme.test.ts`
- Create `apps/mobile/src/store/theme.ts`, `theme.test.ts`
- Create `apps/mobile/src/theme/useTheme.ts`, `useTheme.test.ts`
- Create `apps/mobile/src/components/ThemeToggle.tsx`, `ThemeToggle.test.tsx`
- Modify `apps/mobile/app/_layout.tsx`
- Modify `apps/mobile/app.json`
- Modify `apps/mobile/scripts/generate_assets.py`; regenerate `apps/mobile/assets/splash-icon-dark.png`
- Modify `apps/mobile/src/theme/tokens.test.ts` (append theme assertions)

**Interfaces:**
- `tokens.ts`: `export type ThemeMode = 'light' | 'dark'`; `export interface ThemeColors { background: string; backgroundDot: string; surface: string; ink: string; inkMuted: string; shadow: string; scrim: string; primaryFill: string; primaryLabel: string; primaryShadow: string; secondaryFill: string; secondaryBorder: string; secondaryLabel: string; secondaryShadow: string; ghostLabel: string; dangerFill: string; dangerLabel: string; dangerShadow: string }`; `export const lightTheme: ThemeColors`; `export const darkTheme: ThemeColors` (both frozen with exact values from Global Constraints).
- `storage/theme.ts`: `export type ThemePreference = 'system' | 'light' | 'dark'`; `export const THEME_PREFERENCE_KEY = 'uno.theme.preference'`; `export function isThemePreference(value: unknown): value is ThemePreference`; `export async function loadThemePreference(): Promise<ThemePreference>` (missing/invalid/error → `'system'`); `export async function saveThemePreference(preference: ThemePreference): Promise<void>` (catch/ignore storage errors).
- `store/theme.ts`: `export const useThemeStore = create<{ preference: ThemePreference; hydrated: boolean; hydrate(): Promise<void>; setPreference(p: ThemePreference): Promise<void> }>()(...)`; hydrate loads storage and sets `{ preference, hydrated: true }`; setPreference sets state immediately then persists.
- `theme/useTheme.ts`: `export function useTheme(): { mode: ThemeMode; colors: ThemeColors }` (`const preference = useThemeStore(s => s.preference); const scheme = useColorScheme(); const mode: ThemeMode = preference === 'system' ? (scheme === 'dark' ? 'dark' : 'light') : preference; return { mode, colors: mode === 'dark' ? darkTheme : lightTheme }`); `export function useThemedStyles<T>(factory: (colors: ThemeColors) => T): T` (memoized on `colors` + factory).
- `ThemeToggle`: `export function ThemeToggle({ testID, style }: { testID?: string; style?: StyleProp<ViewStyle> }): JSX.Element` — renders `System`, `Light`, `Dark` buttons in a compact surfaced segmented row (uses theme colors already: `surface`, `ink`, selected fill `primaryFill`/`primaryLabel`), each `accessibilityRole="button"`, `accessibilityState={{ selected: preference === value }}`, `accessibilityLabel={label}`; press → `void useThemeStore.getState().setPreference(value)`.
- `app/_layout.tsx`: calls `useThemeStore(s => s.hydrate)` on mount; `ready = (fontsLoaded || fontError !== null) && themeHydrated`; hide splash when ready; `StatusBar style={mode === 'dark' ? 'light' : 'dark'}`; `Stack contentStyle: { backgroundColor: colors.background }`; effect `SystemUI.setBackgroundColorAsync(colors.background).catch(() => {})` on `colors.background` change.
- `app.json`: `"userInterfaceStyle": "automatic"`; splash plugin config gains `"dark": { "image": "./assets/splash-icon-dark.png", "backgroundColor": "#161513" }`.
- `scripts/generate_assets.py`: adds dark splash: 1024×1024 RGBA, transparent background, cream `#F2EBDD` `UNO` wordmark + yellow `#FFC71F` swipe (same geometry/placement as `splash-icon.png`), verified size/mode; script remains deterministic.

- [ ] **Step 1: Write failing tests** (`tokens.test.ts` additions, `storage/theme.test.ts`, `store/theme.test.ts`, `useTheme.test.ts`, `ThemeToggle.test.tsx`) first and run them to see module-not-found/assertion failures:
  - tokens: `lightTheme` equals exact light values (`background '#F5EFE2'`, `backgroundDot 'rgba(23,23,23,0.08)'`, `surface '#FFFDF6'`, `ink '#171717'`, `inkMuted 'rgba(23,23,23,0.55)'`, `shadow '#171717'`, `scrim 'rgba(23,23,23,0.45)'`, primary/secondary/ghost/danger values per table); `darkTheme` equals exact dark values per table; both `Object.isFrozen`; existing palette assertions still pass.
  - storage: missing → `'system'`; saved `'dark'`/`'light'`/`'system'` round-trips; invalid stored string → `'system'`; `getItem`/`setItem` rejection swallowed (load → `'system'`, save resolves).
  - store: reset in `beforeEach`; initial `{ preference: 'system', hydrated: false }`; `hydrate()` loads stored `'dark'` and sets hydrated true; empty storage → `'system'`; `setPreference('light')` updates state immediately and persists (AsyncStorage mock); storage write failure still updates in-memory preference.
  - `useTheme`: mock `react-native` `useColorScheme` (jest.spyOn or module mock returning `'light'`/`'dark'`/null) and set store preference; `await renderHook(() => useTheme())`: system+light→`{mode:'light', colors: lightTheme}`, system+dark→dark, system+null→light, preference 'dark' + system light→dark, preference 'light' + system dark→light; `rerender` after store `setState({ preference: 'dark' })` (wrapped in `act`) yields dark colors (live switch). `useThemedStyles`: returns factory result; unchanged reference across rerender with same mode; changes when preference changes.
  - `ThemeToggle`: renders three options `System`/`Light`/`Dark`; default selected System (`accessibilityState.selected`); press `Dark` → store preference `'dark'` and `dark` selected; press `Light` → `'light'`; persistence asserted via AsyncStorage mock or spy.
- [ ] **Step 2: Implement `tokens.ts` additions, `storage/theme.ts`, `store/theme.ts`, `useTheme.ts`, `ThemeToggle.tsx`.** Keep existing exports untouched so the remaining components still compile.
- [ ] **Step 3: Update `_layout.tsx`, `app.json`, and asset script.** Hydrate theme before ready; dynamic StatusBar/Stack/SystemUI; run `python3 scripts/generate_assets.py` and verify `assets/splash-icon-dark.png` is 1024×1024 RGBA; commit the PNG. (Jest has no direct `_layout` render test; typecheck + export verify it.)
- [ ] **Step 4: Run `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`**; all existing 357 tests plus new ones green, pristine.
- [ ] **Step 5: Commit** `[FEAT] Add runtime theme tokens, store, and toggle`.

---

### Task 2: Convert shared components, Home, and Lobby to theme tokens

**Files (modify):** `src/theme/PaperBackground.tsx`, `src/components/PaperPanel.tsx`, `src/components/InkButton.tsx`, `src/components/ToastHost.tsx`, `src/components/ConfirmDialog.tsx`, `src/components/AvatarDisc.tsx`, `src/components/RulesPanel.tsx`, `src/screens/HomeScreen.tsx`, `src/screens/LobbyScreen.tsx` (+ their tests for dark assertions).

**Interfaces / mapping:**
- `PaperBackground`: root `backgroundColor: colors.background`; SVG `<Circle fill={colors.backgroundDot}>` (drop fixed ink + 0.08 opacity; token is rgba), `Rect` fills `url(#unoDotGrid)` unchanged.
- `PaperPanel`: panel `backgroundColor: colors.surface`, `borderColor: colors.ink`; shadow view `backgroundColor: colors.shadow`; wrapper layout unchanged.
- `InkButton`: primary → `primaryFill`/`primaryLabel`/`primaryShadow`; secondary → `secondaryFill`/`secondaryBorder`/`secondaryLabel`/`secondaryShadow`; ghost label → `ghostLabel`; disabled opacity/press-in translate unchanged; convert styles to `useThemedStyles(createStyles)` + `useTheme().colors`.
- `ToastHost`: pill `surface`, border `ink`, text `ink`, shadow `shadow`; timers/dismiss unchanged.
- `ConfirmDialog`: backdrop `colors.scrim`; panel `surface`/`ink`; title `ink`, message `inkMuted`; cancel button secondary tokens; confirm: destructive → `dangerFill`/`dangerLabel`/`dangerShadow`, non-destructive → primary tokens; behavior/props unchanged.
- `AvatarDisc`: disc tints fixed `seatTints`; border `colors.ink`; initial fixed `palette.ink` (`#171717` — stays dark on pastels in both themes); presence dot colors fixed as before (ink dot/cream ring or theme? presence "solid ink dot inside cream ring": use `palette.ink` + `palette.cream` fixed so it reads on pastel; offline ring `colors.inkMuted`? keep `palette.inkMuted` currently → use `colors.inkMuted`).
- `RulesPanel`: panel via PaperPanel; header/title/description text `colors.ink`/`colors.inkMuted`; segmented: selected option stays **fixed** yellow fill `palette.yellow` + fixed `palette.ink` text/border, unselected `colors.surface` fill + `colors.ink` border/text; switches: track off `colors.surface` + `colors.ink` border + knob `colors.ink`? (preserve light look: inspect current and map neutral parts to `colors`, on-state yellow/knob fixed ink, thumb on yellow fixed `palette.ink`); `Official rules` pill yellow + fixed ink; `Reset to official` uses `colors.ink`/`palette.yellow` as currently; non-host disabled unchanged; `disabled` prop behavior unchanged.
- `HomeView` (`HomeScreen.tsx`): root via `PaperBackground`; wordmark `colors.ink`; yellow swipe fixed `palette.yellow`; labels `colors.inkMuted`; inputs `colors.surface` bg, `colors.cream`? (input inner field in light uses `palette.cream`? inspect: Name field is PaperPanel panel + inner TextInput; theme: input bg `colors.surface`, border `colors.ink`, text `colors.ink`, placeholder `colors.inkMuted`); `InkButton` themed automatically; error text fixed `palette.red`; notice banner themed (`colors.surface`/`colors.ink`/`palette.red` border? inspect and map neutral to colors, keep red accent fixed); **add `<ThemeToggle />`** below the Join panel inside the ScrollView (after the Join `PaperPanel`, before bottom padding; Home stays scrollable). All existing props/copy/testIDs/labels unchanged.
- `LobbyView`/`LobbyScreen`: `HeaderAction` shadows/fills/text → `colors` (secondary-style: surface/ink/border/shadow; or InkButton tokens); code/headline text `colors.ink`; code card/rows `colors.surface`/`colors.ink`; offline/dim + presence; empty slots dashed `colors.inkMuted`/`colors.surface`; `Waiting for…` text `colors.inkMuted`; scoring note `colors.inkMuted`; footer hints `colors.inkMuted`; reconnect banner themed; `RulesPanel` themed via its conversion. No copy/layout changes.
- **Tests to add** (keep existing light tests green; new file or per-component additions): a `src/theme/dark-mode.test.tsx` (or component-specific tests) using a `styleOf`/`StyleSheet.flatten` helper: with `useThemeStore.setState({ preference: 'dark' })`:
  - `PaperBackground`: root bg `#161513`; dot circle fill `rgba(242,235,221,0.07)`.
  - `InkButton` primary: fill `#F2EBDD`, label `#171717`, shadow `#F0A000`; secondary: fill `#24211C`, border/label `#F2EBDD`, shadow `#000000`.
  - `PaperPanel`: panel bg `#24211C`, border `#F2EBDD`, shadow `#000000`.
  - `ConfirmDialog` destructive: backdrop `rgba(0,0,0,0.6)`, confirm fill `#E33D4A`, label `#FFFDF6`.
  - `HomeView` dark: wordmark color `#F2EBDD`; renders `ThemeToggle` (press Dark/Light updates store); light default remains `#171717`.
  - `LobbyView` dark: code text `#F2EBDD`; RulesPanel yellow selected segment keeps dark ink text `#171717` (contrast trap).
- Reset `useThemeStore` preference to `'system'` in `afterEach` for any test that changes it.

- [ ] **Step 1:** Add the dark-render tests listed above first (they fail before conversion since components use `palette` light values).
- [ ] **Step 2:** Convert each listed file per mapping using `const createStyles = (colors: ThemeColors) => StyleSheet.create({...}); ... const colors = useTheme().colors; const styles = useThemedStyles(createStyles);` (helper factories at module scope; inline color props via `colors`). Keep light values identical.
- [ ] **Step 3:** Run `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`; all existing + new tests green.
- [ ] **Step 4:** Commit `[FEAT] Theme shared components, Home, and Lobby`.

---

### Task 3: Convert game table, sheets, MenuSheet toggle, and GameScreen

**Files (modify):** `src/components/PenaltyBanner.tsx`, `TableCenter.tsx`, `Seat.tsx`, `UnoButton.tsx`, `PenaltyTray.tsx`, `Hand.tsx`, `CardView.tsx` (shadow color only), `src/components/sheets/{ColorPickerSheet,SwapTargetSheet,ChallengeRevealModal,RoundResultSheet,MatchResultSheet,MenuSheet}.tsx`, `src/screens/GameScreen.tsx` (+ dark render tests). **Leave fixed:** `PromptBar.tsx` (yellow + `palette.ink` border/text), `icons.tsx` (glyph brand colors), and all CardView/CardBack face/keyline/glyph colors.

**Mapping:**
- `CardView`/`CardBack`: only the sibling hard-shadow View background switches to `colors.shadow` (via `useTheme().colors.shadow`); face fills, border, keyline, oval, dots, glyphs, corner indices and card back stay exactly as-is in both themes (CardView existing light tests unchanged; add a dark assertion that shadow is `#000000` while a red number face is still `#E33D4A`).
- `PenaltyBanner`: neutral surface `PaperPanel`/`colors.surface`, border `colors.ink`, text `colors.ink`; yellow accents fixed `palette.yellow` with fixed dark ink text/border where on yellow; shadow `colors.shadow`.
- `TableCenter`: draw pile text `colors.ink`/`colors.inkMuted`; `ReverseGlyph`/direction icon `colors.ink`; active color chip `colors.surface` bg + `colors.ink` border/text; `Draw` pill stays fixed yellow + `palette.ink` text/border (read on yellow); placeholder dashed card `colors.surface`/`colors.inkMuted`; card backs/discard fixed; counts `colors.inkMuted`.
- `Seat`: name/count text `colors.ink`; card-count pill `colors.surface` + `colors.ink` border; host star yellow + fixed ink; current-turn highlight yellow + fixed ink; `UNO!` sticker yellow + fixed ink; countdown chip `colors.surface` + `colors.ink`/border; `Catch UNO!` button uses primary tokens (`primaryFill`/`primaryLabel`/`primaryShadow`) so it reads on dark; offline dim unchanged; AvatarDisc themed via Task 2.
- `UnoButton`: `arm`/`call` — yellow sticker fill/border + fixed `palette.ink` text/shadow (unchanged); `armed` — filled sticker: fixed `palette.ink` fill + `palette.yellow` text in both themes (do **not** invert); test dark unchanged on-color contrast.
- `PenaltyTray`: PaperPanel themed; `Take +N` primary tokens; `Challenge` secondary tokens; hint `colors.inkMuted`.
- `Hand`: `Keep & pass` InkButton themed; drawn `+` badge fixed yellow + `palette.ink`; cards fixed; no card face changes.
- Sheets (`ColorPickerSheet`, `SwapTargetSheet`, `ChallengeRevealModal`, `RoundResultSheet`, `MatchResultSheet`, `MenuSheet`): backdrop `styles.backdrop` background `colors.scrim`; sheet panel `colors.surface` + `colors.ink` border + `colors.shadow` offset; titles `colors.ink`, descriptions/subtitles `colors.inkMuted`; rows/chips `colors.surface`/`colors.ink`; buttons via theme tokens (InkButton where used; custom buttons map primary/secondary/danger tokens); color dots `suitColors` fixed; cards (`CardView` in reveal/result rows) fixed; reconnect banners themed; result score text `colors.ink`/`inkMuted`.
- `MenuSheet`: add an **Appearance** section (label `Appearance`, then `<ThemeToggle />`) directly under `Rules in play` list, above host extras/actions, with the same divider/padding style as other sections; toggling inside the open sheet updates colors live without dismissing the sheet (component must re-render in place; no remount of MenuSheet state).
- `GameScreen`: reconnect scrim uses `colors.scrim`; Menu button circle uses `primaryFill`/`primaryLabel` + `primaryShadow` (dark: cream disc, dark `⋯`); Seat arc/TableCenter/PromptBar/etc. inherit; confirm dialogs/results themed via components; keep `PaperBackground` root. Remove the hardcoded `rgba(23,23,23,0.45)`.
- **Tests to add (dark preference)** in a new `src/theme/dark-mode-game.test.tsx` (or component tests), reusing existing GameScreen store/fixture helpers/`styleOf` patterns:
  - `TableCenter` dark: active color chip surface `#24211C`, ink `#F2EBDD`; `Draw` pill keeps yellow `#FFC71F` + fixed ink `#171717`.
  - `UnoButton` dark: arm yellow `#FFC71F` with text `#171717`; armed fill `#171717` + text `#FFC71F`.
  - `Seat` dark: name `#F2EBDD`; `UNO!` sticker text stays `#171717` on `#FFC71F`; Catch UNO uses `#F2EBDD` fill / `#171717` label.
  - `PromptBar` dark: yellow `#FFC71F` + `#171717` text/border unchanged (explicit test).
  - `GameScreen` dark: reconnect scrim background `rgba(0,0,0,0.6)`; hand/seat/table surfaces use dark tokens; existing gameplay interactions unchanged.
  - `MenuSheet` dark: sheet surface `#24211C`; contains `ThemeToggle`; pressing `Dark`/`Light` updates `useThemeStore` while sheet remains visible (assert sheet content still mounted / visible).
  - `ChallengeRevealModal`/`RoundResultSheet` dark: backdrop `rgba(0,0,0,0.6)`; revealed/result card faces keep light suit colors (e.g. red `#E33D4A`).
- Reset theme store after tests.

- [ ] **Step 1:** Add the dark-render tests first (fail before conversion).
- [ ] **Step 2:** Convert the listed files per mapping; keep light styles byte-identical values; keep pinned copy/labels/testIDs/motion.
- [ ] **Step 3:** Run `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`; all green.
- [ ] **Step 4:** Commit `[FEAT] Theme game table, sheets, and game screen`.

---

### Task 4: Cleanup tokens, README appearance section, full verification

**Files:** `apps/mobile/src/theme/tokens.ts` (remove light-only keys `paper`, `inkMuted`, `inkDot` from the static `palette` export; keep fixed brand keys `ink`, `cream`, `red`, `blue`, `green`, `yellow`, `yellowOffset`, `seatBlush/seatYellow/seatSky/seatMint`), `apps/mobile/src/theme/tokens.test.ts` (update palette assertions accordingly, keeping light/dark theme assertions exact), `apps/mobile/README.md` (new "Appearance" section), any leftover component usages that typecheck flags.

- [ ] **Step 1:** Remove `paper`, `inkMuted`, `inkDot` from `palette` and update `tokens.test.ts`; run `pnpm --filter @uno/mobile typecheck` and fix any remaining references by converting them to theme tokens (verify `grep -rnE "palette\.(paper|inkMuted|inkDot)" apps/mobile/src apps/mobile/app` returns nothing; grep `palette.` remaining uses are only fixed brand/on-color roles).
- [ ] **Step 2:** README: add an **Appearance** section documenting Light/Dark/System (default System), toggles on Home and in the room Menu, persistence key, dark palette summary, and that cards/highlighter stay fixed; keep it short.
- [ ] **Step 3: Full verification:** `pnpm --filter @uno/mobile test && pnpm --filter @uno/mobile typecheck`; `pnpm -r test && pnpm -r typecheck`; `pnpm --filter @uno/mobile exec expo export --platform android --output-dir /tmp/uno-mobile-export` (exit 0, no repo artifacts); verify `assets/splash-icon-dark.png` is committed and 1024×1024 RGBA; `git status --short` clean.
- [ ] **Step 4:** Commit `[DOCS] Document dark mode and clean theme tokens`.
- [ ] **Controller follow-up (outside subagent tasks):** rebuild release APK with `EXPO_PUBLIC_SERVER_URL=https://uno-server.abderrahmene-uno.workers.dev` (bundling task forced), copy to `~/Downloads`, install on the Pixel 8a, and smoke-test light + dark (Home toggle, Lobby, Game table, Menu toggle, reload persistence).
