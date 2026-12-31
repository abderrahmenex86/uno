# UNO Mobile — Quick Emotes Design

**Date:** 2026-12-31
**Status:** Approved in conversation 2026-12-31

## 1. Intent

Add free, lightweight in-room emotes so players can react during online UNO
without free-text chat. A compact emote tray sends one of a fixed set of nine
reactions; everyone in the room sees a transient bubble near the sender's
seat/name.

## 2. Emote set

Nine fixed emotes, in tray order:

| id | glyph | accessibility label |
|---|---|---|
| `laugh` | 😂 | Laugh |
| `cry` | 😭 | Cry |
| `angry` | 😡 | Angry |
| `cool` | 😎 | Cool |
| `clap` | 👏 | Clap |
| `handshake` | 🤝 | Handshake |
| `gg` | GG | GG |
| `oops` | Oops | Oops |
| `middle_finger` | 🖕 | Middle finger |

Emotes are free (no points, no wallet inventory), available in online rooms
only, and hidden in Training. No free-text chat, no custom emoji picker, no
moderation filter (friends-only room).

## 3. Placement and timing

- Available in online rooms in **lobby and all match phases** (playing,
  roundOver, matchOver) while the seat is bound and connected.
- **GameScreen:** compact emote button (`accessibilityLabel="Emotes"`) in the
  top bar next to Menu opens `EmoteSheet`; bubbles render near opponent seats
  (on `Seat`) and near the local player's self-status row.
- **LobbyScreen:** compact Emote button in the wallet/actions row next to Shop
  opens the same `EmoteSheet`; bubbles render on each player's lobby row.
- Selecting an emote closes the sheet, sends it, and shows a bubble for
  **2,500 ms** (`EMOTE_VISIBLE_MS`).
- One active emote per player: a newer emote replaces that player's previous
  bubble and restarts its 2.5 s timer.
- Per-player send cooldown **2,000 ms** (`EMOTE_COOLDOWN_MS`): enforced
  server-side (authoritative, rejects rapid repeats) and locally in the session
  (`sendEmote` returns false while cooling down; no message sent). Disconnected
  or Training clients cannot send.
- Bubbles are ephemeral: not persisted in room state, not replayed on
  reconnect/sync, disappear on leaving/closing/reset.
- No new sound or haptic cues. Bubbles follow existing Paper & Ink/dark-mode
  tokens and reduced-motion rules.

## 4. Protocol (`@uno/protocol`)

- `constants.ts`: `EMOTE_IDS = ['laugh','cry','angry','cool','clap','handshake','gg','oops','middle_finger'] as const`, `type EmoteId`; `EMOTE_COOLDOWN_MS = 2_000`.
- Client message (strict zod): `{ t: 'emote', emoteId: z.enum(EMOTE_IDS) }`.
- Server message: `{ t: 'emote', playerId: string; emoteId: EmoteId }` added to `ServerMessage` union.
- No RoomView/snapshot changes.

## 5. Server (`@uno/server`)

- Add `case 'emote'` in `handleBoundMessage` (after existing bound-seat
  validation, no phase restriction while room is alive):
  - Check per-seat cooldown using an in-memory `Map<playerId, readyAtMs>`
    (ephemeral like emotes; reset on DO restart is acceptable). If
    `now < readyAt`, `rejectBoundCommand`/send error `illegal_action` with
    message `"Wait a moment before sending another emote"`; no broadcast/state
    change.
  - On success set `readyAt = now + EMOTE_COOLDOWN_MS`, `touchRoom`, persist
    touch without seq bump, and broadcast `{ t:'emote', playerId: seat.id,
    emoteId }` to every socket whose attachment is the seat's active
    connection (including sender). No `broadcastState`, no `seq` change, no
    room snapshot field.
  - Clean up cooldown entries when seats leave/are removed (optional hygiene).
- Mobile `RoomSocket.isServerMessage` must accept `'emote'` (and tests must pin
  delivery, including regression against silent drops).

## 6. Mobile state and UI

- `apps/mobile/src/game/emotes.ts`: ordered `EMOTE_CATALOG` entries
  `{ id: EmoteId; glyph: string; label: string }` from §2, helper
  `emoteById(id)`; `EMOTE_VISIBLE_MS = 2_500`; `EMOTE_COOLDOWN_MS` imported
  from protocol.
- Session store:
  - `emotes: ActiveEmote[]` where `ActiveEmote = { id: number; playerId:
    string; emoteId: EmoteId }`; unique local id counter.
  - `sendEmote(emoteId: EmoteId): boolean` — requires open+synced and local
    cooldown elapsed; sends `{ t:'emote', emoteId }`; on send success sets
    local cooldown to `now + EMOTE_COOLDOWN_MS`; returns success.
  - `handleServerMessage` handles `{ t:'emote' }`: replace existing active
    emote for that `playerId` (clear its timer), add new active emote, schedule
    removal after `EMOTE_VISIBLE_MS`. Timer map cleared and emotes cleared on
    reset/leave/closed/joined/failJoin; cooldown reset on room changes.
  - No `emotes`/`sendEmote` behavior in Training socket/server; UI hidden.
- `EmoteSheet` (`src/components/sheets/EmoteSheet.tsx`): reuse Modal bottom
  sheet/PaperPanel pattern; title `Emote`; 3×3 grid of buttons with large
  glyph (`GG`/`Oops` text sized down), `accessibilityRole="button"`,
  `accessibilityLabel` = catalog label (middle finger label `Middle finger`),
  `testID={`emote-${id}`}`, disabled support; backdrop/onRequestClose closes;
  dark-mode tokens.
- `EmoteBubble` (`src/components/EmoteBubble.tsx`): small Paper pill showing
  glyph/text with offset shadow, subtle pop animation respecting reduced
  motion, `accessible` with label `${playerName}: ${label}` or equivalent,
  `testID={`emote-bubble-${playerId}`}`.
- `Seat` gains optional `activeEmote?: ActiveEmote | null` and renders bubble
  near the player info/avatar without colliding with UNO sticker/catch.
- GameScreen: emote trigger button next to Menu (hidden/disabled when training
  or disconnected), `EmoteSheet`, map session `emotes` by `playerId` to Seat
  bubbles and self-status bubble; `onSelect` calls `store.sendEmote` and
  closes sheet only on success.
- LobbyScreen/LobbyView: props for `emotes` and `onSendEmote` (LobbyView
  defaults empty/no-op for existing fixtures), compact Emote button near Shop,
  `EmoteSheet`, bubbles on each player row.
- Accessibility: buttons labeled, bubbles announce player + emote label; no
  layout shift (bubble positioned above/overlay); dark mode and reduced motion
  supported.

## 7. Tests and verification

- Protocol: constants/ids; strict emote client message validation (valid all
  9, reject unknown/missing/extra); server `emote` message type compatibility.
- Server: emote broadcast reaches all active bound seats including sender;
  unbound/stale sockets excluded; works in lobby/playing/roundOver/matchOver;
  cooldown rejects second immediate emote with no broadcast, allowed after
  2,000 ms; no seq/view/snapshot mutation; invalid emote parsed before handler.
- Mobile transport: `RoomSocket` delivers `emote` frames (and still rejects
  malformed/unknown).
- Session: incoming emote starts bubble; timer removes after 2,500 ms; newer
  emote from same player replaces previous and resets timer; multiple players
  coexist; sendEmote sends when open/synced, enforces local cooldown, returns
  false when closed/cooling down; resets clear timers/emotes.
- UI: EmoteSheet renders all 9 labels including Middle finger and dark theme;
  GameScreen trigger/sheet/send/bubbles for opponent and self, disabled when
  disconnected, hidden in Training; LobbyScreen trigger/sheet/bubbles; dark
  mode tests; existing suites updated.
- README updated (features/emotes list).
- Rollout: merge local main, deploy Worker first (protocol/server), build
  release APK v1.0.9, install on Pixel if connected, push main and publish
  GitHub release.

## 8. Builder defaults

- In-room phases allowed: lobby, playing, roundOver, matchOver.
- One active bubble per player (replace on newer emote).
- Cooldown enforced both client (local guard) and server (in-memory map).
- Training hides all emote UI; no emote socket handling.
- No persistence/history across reconnect; no sounds/haptics; no moderation.
