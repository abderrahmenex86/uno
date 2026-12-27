# UNO Mobile — Dark Mode Design (amendment)

**Date:** 2026-12-27
**Status:** Draft for user approval
**Amends:** `docs/superpowers/specs/2026-12-25-uno-mobile-app-design.md` (removes "dark theme" from §2 non-goals; adds dark appearance to §5.5).

## 1. Intent

Add a dark appearance to the Android app without diluting the Paper & Ink + Offset Press identity, and let each player choose **Light**, **Dark**, or **System** (follow the phone). The default is **System**.

## 2. Decided approach (chosen by user)

**System-following theme + in-app Light / Dark / System toggle persisted on device.** The alternative (system-only, no toggle) was rejected by the user.

Appearance is a runtime theme: two complete semantic color sets (light, dark) selected by a zustand store (`preference`: `'system' | 'light' | 'dark'`, persisted in AsyncStorage) combined with React Native's `useColorScheme()`. No app restart or rebuild is needed to switch.

## 3. Dark visual direction — inverted "Ink & Paper"

The dark theme keeps the exact Paper & Ink structure — 2 px ink outlines, hard offset sibling shadows, cream panels, yellow highlighter, Offset Press cards — but inverts the paper/ink polarity to warm charcoal paper with warm cream ink, and swaps ink shadows for pure black ones.

| Semantic token (theme) | Light | Dark | Use |
|---|---|---|---|
| `background` | `#F5EFE2` (paper) | `#161513` | app background, paper field |
| `backgroundDot` | `rgba(23,23,23,0.08)` | `rgba(242,235,221,0.07)` | dotted paper grid |
| `surface` | `#FFFDF6` (cream) | `#24211C` | panels, sheets, inputs, toasts, chips |
| `ink` | `#171717` | `#F2EBDD` | primary text, borders, icons on paper/surface |
| `inkMuted` | `rgba(23,23,23,0.55)` | `rgba(242,235,221,0.62)` | secondary text/hints |
| `shadow` | `#171717` | `#000000` | hard offset shadows |
| `scrim` | `rgba(23,23,23,0.45)` | `rgba(0,0,0,0.6)` | reconnect scrim, modal backdrops |
| `primaryFill` / `primaryLabel` | `#171717` / `#FFFDF6` | `#F2EBDD` / `#171717` | primary buttons, ink-circle Menu-style buttons |
| `secondaryFill` / `secondaryLabel` | `#FFFDF6` / `#171717` | `#24211C` / `#F2EBDD` | secondary buttons/panels |
| `ghostLabel` | `#171717` | `#F2EBDD` | ghost buttons/links |
| `dangerFill` / `dangerLabel` | `#E33D4A` / `#FFFDF6` | `#E33D4A` / `#FFFDF6` | destructive confirm buttons |

**Fixed brand colors (identical in both themes):** suit colors (`#E33D4A`, `#2C66E0`, `#1D9A63`, `#FFC71F`), `#F0A000` yellow offset (primary-button shadow in both themes), `#FFC71F` highlighter, seat pastel tints, and the fixed dark ink `#171717` used **on** yellow/pastel/card faces (e.g. PromptBar text/border, UNO sticker text, seat initials, active-color chip on yellow).

**Cards are theme-independent.** Offset Press faces (colored suits, ink wild faces, cream keylines/ovals, halftone, corner indices) and card backs do not change colors in dark mode. Wild/CardBack ink faces already carry cream keylines/rings for definition. Card hard shadows use the theme `shadow` token.

## 4. Behavior

- **Preference:** `'system'` (default) follows the phone's color scheme (`useColorScheme()`); `'light'`/`'dark'` override it. Stored in AsyncStorage key `uno.theme.preference`; unreadable/invalid values fall back to `'system'`; storage failures are swallowed like profile storage. Hydrated at app start **before** the splash screen is hidden (together with fonts) so a stored Dark preference never flashes light.
- **Toggle:** a shared `ThemeToggle` segmented control (System / Light / Dark, `accessibilityRole="radio"`-style buttons with `accessibilityState.selected`) appears:
  - on **Home** below the Join panel (always visible), and
  - in the **room MenuSheet** under "Rules in play" (so appearance can change mid-room).
  Tapping persists immediately and re-renders the whole app.
- **System surfaces:** `StatusBar` uses light icons in dark mode / dark icons in light mode; the Router Stack background and native root background follow the theme; `app.json` sets `userInterfaceStyle: "automatic"`. The splash screen gains a dark variant (`assets/splash-icon-dark.png`, cream `UNO` + yellow swipe) configured via the `expo-splash-screen` plugin's `dark` option on `#161513`; the adaptive launcher icon stays as-is.
- **Existing light look is pixel-identical:** every light token keeps its current value and component layout/copy/accessibility labels are unchanged. Copy and behavior are not altered.

## 5. Architecture

- `src/theme/tokens.ts`: keep static tokens (`fonts`, `radii`, `shadows` offsets, `cardSizes`, `fontSizes`, `suitColors`, `seatTints`, brand palette incl. fixed `#171717`/`#FFFDF6`/yellow/red/blue/green/seat tints). Add `ThemeColors` interface, `lightTheme: ThemeColors`, `darkTheme: ThemeColors` (frozen), `ThemeMode = 'light' | 'dark'`.
- `src/theme/useTheme.ts`: `useTheme(): { mode: ThemeMode; colors: ThemeColors }` reading the theme store preference + `useColorScheme()`; `useThemedStyles(factory)` = `useMemo(() => factory(colors), [colors])`. No provider required (store + system hook only).
- `src/storage/theme.ts`: `THEME_PREFERENCE_KEY = 'uno.theme.preference'`, `loadThemePreference()`, `saveThemePreference(pref)` with failure swallowing and value validation.
- `src/store/theme.ts`: zustand store `{ preference, hydrated, hydrate(), setPreference(pref) }` (persists on set).
- Component conversion: every component currently using `palette.paper/cream/ink/inkMuted` moves to theme colors inside its stylesheet (module-level `createStyles(colors)` + `useThemedStyles`); fixed brand/on-color uses keep the static palette. Rules: text/borders/icons on paper/surface → `colors.ink`/`inkMuted`; panels/sheets/inputs → `colors.surface`; paper field → `colors.background`; shadows → `colors.shadow`; modal/reconnect scrims/backdrops → `colors.scrim`; anything drawn on yellow/red/pastel/card faces → fixed brand colors (never inverted).
- `src/components/ThemeToggle.tsx`: 3-option segmented control (`System`, `Light`, `Dark`) reading/writing the store; reusable on Home and MenuSheet.
- `app/_layout.tsx`: waits for fonts + theme hydration; `StatusBar style={mode === 'dark' ? 'light' : 'dark'}`; Stack `contentStyle.backgroundColor = colors.background`; syncs `SystemUI.setBackgroundColorAsync(colors.background)` on mode change (best-effort).
- `app.json`: `userInterfaceStyle: "automatic"`, splash-plugin `dark` config pointing at `assets/splash-icon-dark.png` on `#161513`; `scripts/generate_assets.py` gains the dark splash asset (cream wordmark + yellow swipe, transparent, 1024×1024 RGBA) and stays deterministic/re-runnable.

## 6. Testing and verification

- Unit tests: light theme equals existing token values (regression guard); dark token completeness; storage/store persistence, default `'system'`, invalid value fallback, swallowed failures; `useTheme` resolves preference vs system scheme (mocked `useColorScheme`) and updates on changes; `useThemedStyles` returns expected colors; `ThemeToggle` selected state + persistence.
- Component tests: key surfaces rendered in dark preference assert dark tokens are applied (PaperBackground background/dots, InkButton primary fill/label, panels/sheets, PromptBar keeps fixed yellow/dark-ink treatment, CardView face colors unchanged); existing light-mode tests stay green (default light in Jest).
- Verification: `pnpm --filter @uno/mobile test`, `typecheck`, `pnpm -r test`, `expo export --platform android`, and on-device smoke (Pixel 8a) in both themes — Home, Lobby, Game table, Menu + toggle, result sheet, reconnect scrim; rebuild release APK against the deployed Worker and install on the Pixel.

## 7. Non-goals

- No new accent palettes/high-contrast themes or theme-aware card face art.
- No system-only auto-grayscale/AMOLED pure-black variant; no follow-system animation between themes.
- No web/iOS theme handling (Android only, unchanged).
