# UNO Mobile — Online Fair-Play, Notifications, Sound & Table Polish (design)

**Date:** 2026-12-28
**Status:** Approved 2026-12-28
**Amends:** `docs/superpowers/specs/2026-12-25-uno-mobile-app-design.md` (§5.4 table/results/menu, §6 server presence, §7.4–7.7 protocol/server/mobile), `2026-12-27-uno-shop-and-polish-design.md` (wallet points), and `2026-12-27-uno-training-mode-design.md` (protocol view field rename only; Training stays offline, official rules, no wallet changes). Dark mode stays in force.

## 1. Intent

Make online rooms fair and obvious without auto-playing for absent friends, surface wallet points on the table, let players concede intentionally, add local turn notifications and in-game sound effects (with mute), make the draw action unmistakable, let everyone leave the result screen for the lobby, and remember the host's last-used rules.

## 2. Goals / non-goals / anti-goals

**Goals (user-approved rules)**
- Online auto-play is removed. The match waits at an offline player's turn for up to **60 seconds**; if they reconnect play resumes; if the wait expires the match **aborts back to the lobby with everyone still seated and no points changing**.
- **Forfeit** only happens from the explicit Forfeit button (confirm dialog) while playing. Forfeiter's wallet stays untouched. The award is **the forfeiter's current hand card points + 100**:
  - 2 players: match ends immediately (`matchOver`) with the other player as winner; winner's `roundResult.roundPoints = handPoints + 100`.
  - 3–4 players: the match continues; the forfeiter is removed from the room (host transfers if needed) and **every remaining player** receives `handPoints + 100` in their wallet immediately.
- Table shows **wallet points** next to the opponent's card count, mirrored by a self summary (own card count + wallet points) on the player's side; wallets stay device-local/trust-based, but each app reports its balance to the room so others can see it.
- Local notifications when it becomes your turn/decision while the app is not in the foreground.
- In-game sound effects with a persisted mute setting.
- Draw deck pulses (scale ~1→1.06→1) and haptics nudge every 2 seconds when it is your turn and you have no playable card.
- Online result screen shows **Rematch** and **Back to lobby** to every player; server allows any seated player to return to lobby at `roundOver`/`matchOver`.
- Last-used rule toggles are remembered on-device and auto-applied to newly created online rooms.

**Non-goals**
- Server push notifications/FCM when the app is killed (user chose local notifications only); iOS parity; notification center actions/deep links.
- Server-verified wallets; wallets remain trust-based. Sound customization/volume slider (mute toggle only). Bot/forfeit in Training (Training keeps no-wallet, Rematch-only, official rules, no forfeit/notifications).
- Rematch auto-start/countdown; offline-timeout = forfeit (explicitly not: timeout aborts with no points).

**Anti-goals**
- Do not award/remove any wallet points on offline timeout.
- Do not treat going offline as forfeiting; do not auto-play offline seats.
- Do not alter Training's wallet isolation or offline-only behavior.
- Online game rules stay server-authoritative; mobile never computes opponent hands/points.

## 3. Approaches

**Chosen (user picked option 1) — One combined, server-authoritative pass.** One plan/Worker redeploy/APK covering protocol/server/engine + mobile. The changes share state (forfeit/wallet awards/wallet reporting, offline timer, view field rename, Back to lobby), so one coherent design avoids touching the same screens/protocol twice. Cost: larger diff and a Worker redeploy before the APK smoke.

**Rejected — Two phases (server rules first, mobile feedback second).** Lower risk per step but two plans/reviews/merges/APKs and duplicate edits to GameScreen/protocol; user preferred one pass.

Single sensible technical routes (no real alternative): wallets are device-local, so showing opponent balances requires client-reported `walletPoints` over the room protocol; local alerts require `expo-notifications` scheduled by the app; controllable game SFX require `expo-audio` with bundled audio assets.

## 4. Design

### 4.1 Protocol (`packages/protocol`)

- Replace `RoomView.autoPlayInMs: number | null` with **`RoomView.offlineWaitInMs: number | null`** (server computes remaining wait while an offline current actor holds the game; `null` otherwise). Update all fixtures/tests.
- `RoomPlayerInfo` gains optional **`walletPoints?: number`** (server always sends; missing/legacy = 0).
- Add `WalletAwardInfo { id: string; playerId: string; points: number }` (positive) and **`RoomView.walletAwards?: WalletAwardInfo[]`** (server always sends; optional for legacy fixtures).
- Client messages (`.strict()`):
  - `{ t: 'forfeit' }`
  - `{ t: 'wallet', points: number }` where `points` is a finite non-negative integer (zod `z.number().int().nonnegative()`).
- Constants: `FORFEIT_BONUS_POINTS = 100`.
- `ClosedReason` gains `'forfeited'` (used when a 3–4 player forfeiter is removed); `CLOSE_CODES.forfeited = 4003`.
- Engine `Action`/events unchanged except a new pure engine helper (below); protocol server message/event shapes otherwise unchanged.

### 4.2 Engine (`packages/engine`)

- Export `FORFEIT_BONUS_POINTS = 100` (or reuse protocol constant; engine must not import protocol — keep engine-local value equal to protocol's) and a pure helper:
  `forfeitPlayer(state: GameState, forfeiterId: string, bonusPoints = FORFEIT_BONUS_POINTS): { state: GameState; events: EngineEvent[]; handPoints: number; remainingPlayerIds: string[] }`
  - `handPoints` = sum of `cardPoints` of the forfeiter's current hand.
  - **2 players:** end match immediately (`phase = 'matchOver'`, clear pending/uno/jump state, winner = other player, reveal forfeiter's hand, winner.score += handPoints + bonus, `roundResult = { round, winnerId, roundPoints: handPoints + bonus, scores, hands: { winner: [], forfeiter: hand }, matchWinnerId: winner }`). `remainingPlayerIds = [winner]`.
  - **3–4 players:** delegate to existing `removePlayer(state, forfeiterId)` semantics (hand goes back into draw pile via reshuffle, turn/pending adjusted, game continues) and return its state/events plus computed `handPoints`/remaining ids.
  - Unknown/not-seated/forfeiter/phase not `playing` returns unchanged state/events? Better throw or return error? Pin: helper throws `Unknown player: <id>` for unknown id (engine convention) and returns no-op for phase not playing? Server validates phase playing and seat membership first; keep helper throwing for unknown/non-playing. Tests cover 2P/3P/4P, hand points, bonus, card conservation, host/turn handling.
- Existing `removePlayer` stays for host removal/leave; Training unchanged.

### 4.3 Server (`apps/server`)

**Snapshot/state (`room-state.ts`)**
- `SeatState` gains `walletPoints: number` (default 0; normalize legacy to finite non-negative int 0).
- `RoomSnapshot` gains `walletAwards: WalletAwardState[]` (default `[]`), `offlineAbortAt: number | null` (default `null`); normalize in `normalizeRoomSnapshot`.
- `WalletAwardState { id, playerId, points }`.

**Offline wait / auto-play removal**
- Remove `AUTOPLAY_DELAY_MS`, `autoPlayAt`, `computeAutoPlayInMs`, `runAutoPlay` and the server's `autoPlayActions` import/use. Engine `autoPlayActions` remains for Training.
- Add `OFFLINE_ABORT_MS = 60_000` in `timings.ts`.
- `offlineAbortAt` is set to `now + OFFLINE_ABORT_MS` whenever (phase `playing` and engine current actor's seat is offline) and `offlineAbortAt` is currently null; cleared whenever the current actor is online, the phase leaves `playing`, or the room lapses. On reconnect/join and after any action/state transition, recompute (if next actor offline → start a fresh 60s wait; if online → clear). Also detect offline transitions in `handleSocketClose`/heartbeat-stale in `handleAlarm`. The wait does **not** pause when every seat is offline (the persisted alarm still runs); backgrounding counts as offline once the server detects it via socket close or the existing 45s heartbeat-stale check.
- `nextDeadline`/`persist` include `offlineAbortAt`; `handleAlarm` expires it when `offlineAbortAt <= now`: abort the match to `phase = 'lobby'`, `engine = null`, `matchId = null`, `offlineAbortAt = null`, keep all seats (including offline seat), no `roundResult`/wallet changes; existing host-transfer behavior stays; `seq++`, persist, broadcast state (events `[]`). `buildRoomView` sets `offlineWaitInMs = offlineAbortAt !== null ? max(0, offlineAbortAt - now) : null`.
- Starting/rematching a game resets `offlineAbortAt` appropriately if the initial actor is offline.

**Forfeit handler (`forfeit` message)**
- Bound seat only; requires `phase === 'playing'` and engine present (`wrong_phase` otherwise, message `Forfeit is only allowed while playing`).
- Compute engine `forfeitPlayer(engine, seat.id, FORFEIT_BONUS_POINTS)`.
  - **2 players:** replace engine with result state (`matchOver`), keep both seats, `seq++`, persist, broadcast state with events (or `[]`; result sheet driven by view). No walletAwards records (winner's wallet credits via existing `roundResult` match-scoped sync; forfeiter wallet untouched).
  - **3–4 players:** before/from helper get `handPoints`; replace engine with continuing state; for each remaining seat append `WalletAward { id: uuid, playerId, points: handPoints + FORFEIT_BONUS_POINTS }`; remove forfeiter seat; prune pendingItems involving them; if forfeiter was host transfer host to next online seat (same logic as leave); `seq++`, persist, close forfeiter socket with `closed` reason `'forfeited'` + code 4003, broadcast state to remaining with removal events. Forfeiter gets no award; wallet untouched.
- Emit no forfeit wallet credit to the forfeiter. Persistence across DO eviction; idempotent awards only applied once on devices. `walletAwards` (like `walletPenalties`) are retained for the room's lifetime (including back-to-lobby/rematch) so an offline remaining player still receives them on reconnect; bounded by room TTL and normal forfeit volume; devices dedupe via existing `creditedRounds` (last 200).

**Wallet reporting handler (`wallet` message)**
- Bound seat only; update `seat.walletPoints = msg.points`; if changed: touch room, `seq++`, persist, broadcast state (events `[]`). If unchanged do nothing. Allowed in lobby/playing/result phases. No server verification (trust model).
- `buildRoomView` includes `walletPoints: seat.walletPoints ?? 0` in every `RoomPlayerInfo` and `walletAwards` copy.

**Back to lobby**
- Remove host-only check in `backToLobby`: any bound seat may send at `roundOver`/`matchOver`; still `wrong_phase` otherwise. Room settings kept.

### 4.4 Mobile — state, wallet, rules, session (`apps/mobile/src`)

- **Protocol integration:** update all RoomView fixtures/tests for `offlineWaitInMs` and new optional fields. TrainingSocket sets `offlineWaitInMs: null`, `walletAwards: []`, and human/Bot `walletPoints` (human balance from the local wallet store via passed getter or 0; Bot 0); local store still has zero `walletSync` and no wallet writes.
- **Session store:**
  - `forfeit(): boolean` sends `{ t: 'forfeit' }` through the existing open/synced gate.
  - `reportWallet(points: number): boolean` sends `{ t: 'wallet', points }` through gate.
  - Handle `closed` reason `'forfeited'` with notice copy `You forfeited the match` (terminal `'forfeited'`, route returns Home).
  - `syncWalletFromView(view)` continues round credit + penalties; also applies `view.walletAwards ?? []` for `view.you.id` via `creditRound('award:' + award.id, award.points)` (idempotent via existing `creditedRounds`, capped 200). Fixed order within one frame: **round credit → penalties (floor 0) → wallet awards** (matches gameplay chronology: lobby penalties precede in-match forfeit awards). No toast required; seat/self wallet points update via store. Tests for replay idempotence, other-player awards ignored, both awards+penalties in one frame (verify documented order/floor result).
  - `createRoom(name, rules?: RulesConfig)`: optional rules remembered internally; on `joined` for a created room, if rules provided and differ from `view.settings`, send `updateSettings` patch with those rules once (server broadcast updates; only for newly created rooms, never joins/host-transfer/rematch).
  - `syncWalletFromView` default dep unchanged (Training injects zero).
- **Wallet balance reporter (`WalletReporter` mounted in `_layout.tsx`):** subscribes to `useWalletStore.points` and global `useSession` status/synced; whenever the online session is open+synced (and on points change) calls `reportWallet(points)`. Training uses its own store and never reports to the server; GameScreen reads own balance from local wallet store.
- **Rules memory:**
  - Storage `src/storage/rules.ts`: key `uno.rules.last`, JSON validated `RulesConfig` (load invalid/missing → null; save/load failures swallowed). Store `src/store/rules.ts` (`lastRules: RulesConfig | null`, `hydrated`, `hydrate()`, `setLastRules(config)` persisting best-effort), hydrated alongside theme/wallet/sound in `_layout.tsx` ready gate.
  - Save last rules only from **explicit host rule edits**: `session.updateSettings(patch)` when the local player is host merges `patch` onto `view.settings` and calls `setLastRules(next)` (best-effort). Do **not** save merely from receiving a lobby view (initial joined view contains `OFFICIAL_RULES`, which would overwrite saved rules before auto-apply lands). Joining another host's room, host transfer, and Training never overwrite local saved rules. On Home Create, HomeScreen passes `useRulesStore.getState().lastRules` into `session.createRoom(name, rules)`; automatic apply as above (the auto-apply socket send does not re-save; same value anyway). Training keeps official rules.
- **GameScreen own points + self summary:**
  - Add a compact self status row at the top of `bottomArea` (mirroring opponent seat info): label/name `You` (or player name), mini card icon + your hand count (`game.you.hand.length`) and wallet points from `useWalletStore((s) => s.points)`, using existing pill/typography/theme tokens; testIDs `self-card-count` and `self-wallet-points` (text `${points} pts`). In Training the same local balance shows; Bot shows 0.
  - Seat (`Seat.tsx`): status row adds a wallet-points pill next to card count: `${player.walletPoints ?? 0} pts`, testID `seat-points-${player.id}`, themed tokens; accessible seat label adds `, ${walletPoints} points`.
- **Offline wait UI:**
  - Replace auto-play countdown logic in GameScreen (`autoPlayDeadline` → `offlineDeadline` based on `view.offlineWaitInMs`) and copy: `derivePrompt` when the non-local actor is offline: `${name} is offline — waiting for them (stops in ${s}s)` (or without countdown when `offlineWaitInMs` null); Seat countdown pill becomes `stops in ${s}s` (testID `offline-stop-countdown`); remove all "auto-play"/"playing for them" copy. Reducer/prompt/seat/dark tests updated.
- **Forfeit UI:**
  - `MenuSheet` shows destructive `Forfeit` action only when `!training && view.phase === 'playing'`; opens `ConfirmDialog` in GameScreen: title `Forfeit match?`, message for 2 players `You concede the match. ${opponentName} gets your hand points + 100.`; for 3–4 players `You concede and leave the room. Every other player gets your hand points + 100.`; confirm label `Forfeit`, destructive; calls `store.getState().forfeit()`. Hide/disable when disconnected. MenuSheet/GameScreen tests; server handles outcome; 2P result sheet shown to both; 3–4P forfeiter returns Home via `closed` reason `'forfeited'`.
- **Result/menu Back to lobby for all:**
  - `MatchResultSheet`: remove host-only gating; show `Back to lobby` for every player whenever `!training` (still disabled when disconnected); keep `Rematch` + `Menu`. `MenuSheet` shows `Back to lobby` to every seated player at `matchOver` online. Update tests/dark mode; server allows.

### 4.5 Mobile — draw cue

- `needsDraw` computed in GameScreen: `connected && game?.phase === 'playing' && game.you.canDraw && game.you.playableCardIds.length === 0`.
- Pass `needsDraw` to `TableCenter`: while true (and not reduced motion) the draw stack animates a gentle repeating scale `1 → 1.06 → 1` (~900 ms per cycle) via Reanimated shared value; cancels/resets on false/unmount/reduced-motion.
- GameScreen effect while `needsDraw && !reducedMotion`: interval every 2000 ms triggers a new `'nudge'` haptic (`Haptics.selectionAsync()` via `haptic(cue, reducedMotion)`), cleaned up on false/unmount; no immediate extra haptic (first at 2s). Tests with fake timers assert 2s cadence/cleanup/disabled under reduced motion; TableCenter pulse tests with Reanimated mock (prop-driven state/timing cleanup).
- Prompt bar unchanged; draw pile remains tappable.

### 4.6 Mobile — local notifications

- Add `expo-notifications` (SDK-58-compatible via `expo install`), configured in `app.json` (notifications plugin + Android `POST_NOTIFICATIONS` permission as required by the SDK; verify prebuild manifest).
- `src/notifications/turnNotifications.ts`:
  - `configureTurnNotifications()`: sets Android notification channel `turn-alerts` (name `Turn alerts`, high importance, default sound/vibration) and requests permission once (store flag `uno.notifications.asked` in AsyncStorage; best-effort, never throws; only for online rooms, not Training).
  - Pure selector `turnNotificationFor(view: RoomView): { title: string; body: string; key: string } | null`: non-null only when an online room `view.game.phase === 'playing'` and the local player is the actor/decision-maker (`game.currentPlayerId === you.id`, pending chooseColor `playerId === you`, pending penalty `responderId === you`, or `game.you.canCallUnoNow` / `canCatchUno`? — scope: current actor or pending chooser/responder). `title = 'UNO — your turn'`, `body = derivePrompt(view)` (e.g. `Your turn — play a card or draw`, `Choose a color`, `You must take +4`); `key` includes room code, round, actor/pending ids and action flags so repeat state frames for the same demand do not re-notify. Exclude Training (checks `!view.code.startsWith('TR4')`? No—Training uses its own store not global `useSession`; global session only has online rooms; selector itself works on any view).
  - `presentTurnNotification(notification)`: `Notifications.scheduleNotificationAsync({ content: { title, body, sound: 'default' }, trigger: null })` best-effort; swallow errors; no-op if permission not granted.
- `TurnNotificationBridge` mounted in `_layout.tsx`: tracks `AppState.currentState` (listener) and subscribes to global `useSession` (`view`, `eventKey`); when app is not `'active'` and `turnNotificationFor(view)` returns a key different from the last-notified key (ref), calls `presentTurnNotification`. Reset last key when leaving room or when view/phase changes. No notification in foreground, no training notifications, no duplicate per turn. Tests mock expo-notifications/AppState and cover foreground/background, duplicate frames, new turn, pending decisions, no view.

### 4.7 Mobile — sound effects & mute

- Add `expo-audio` (SDK-58-compatible) and commit small generated WAV assets under `apps/mobile/assets/sounds/`: `select.wav`, `play.wav`, `draw.wav`, `turn.wav`, `uno.wav`, `win.wav`, `warning.wav` (short synthesized tones, mono PCM, small files; add/extend generation script under `apps/mobile/scripts/`).
- `src/game/sounds.ts`: `SoundCue = 'select' | 'play' | 'draw' | 'turn' | 'uno' | 'win' | 'warning'`; `playSound(cue): void` best-effort wrapper around preloaded/created `expo-audio` players (`AudioPlayer` seek/replay; swallow errors; silently skip when muted or before hydration). Tests mock expo-audio; verify muted skip/best-effort.
- Persisted mute setting: storage `uno.sound.muted` (`'1'`/`'0'`, default unmuted `false`), zustand `src/store/sound.ts` (`muted`, `hydrated`, `hydrate()`, `setMuted(muted)` best-effort save), hydrated in `_layout.tsx` ready gate alongside theme/wallet/rules.
- `SoundToggle` component (theme tokens, accessible switch/button, testID `sound-toggle`, label `Sound`, state text `On`/`Off` or equivalent clear toggle) rendered in `MenuSheet` Appearance section and on Home near `ThemeToggle`; toggling updates store immediately and persists.
- Cue triggers:
  - `select`: first tap selecting a hand card (alongside select haptic).
  - `play`: any `cardPlayed`/`cardStacked` event (self/opponent) in GameScreen event handling (alongside play haptic for local play).
  - `draw`: any `cardsDrawn`/`penaltyAccepted` event.
  - `turn`: when a state frame makes the local player the current actor/pending decision (foreground; same selector idea as notification).
  - `uno`: `unoCalled`/UNO catch events when present; `win`: match end where `roundResult.winnerId === you.id` (alongside win haptic); `warning`: existing warning haptic paths (penalty/challenge/catch warnings).
  - Mute suppresses all SFX immediately; reduced motion does not mute sound (only haptics/motion).
- README documents sound/mute and notification behavior/limits.

### 4.8 Testing & verification

- Protocol: schema tests for `forfeit`/`wallet` (strict, negative/fractional rejected, max/NaN), views optional fields, ClosedReason/constant.
- Engine: `forfeitPlayer` 2P (points = handPoints+100, scores, result hands, matchOver, conservation), 3P/4P (continues via removePlayer semantics, handPoints computed, events/turn correct, conservation), invalid/unknown/phase errors, bonus override.
- Server: auto-play removed (no state progression while waiting); offline wait set/cleared on disconnect/reconnect/action; 60s alarm abort → lobby with seats kept, no result/wallet changes, idle rooms unaffected; forfeit 2P ends match/result/wallet-ready; forfeit 3P/4P continues + walletAwards for every remaining player, host transfer, pending cleanup, closed reason forfeited, forfeiter no award; wallet report validation/update/broadcast/persistence/legacy defaults; backToLobby allowed for non-host at matchOver/roundOver, rejected in playing/lobby; walletAwards persistence/eviction; existing tests updated.
- Mobile: wallet sync awards/penalties/round credits idempotent; reporter sends points on sync/change; rules storage/store + createRoom auto-apply only on create (not join/rematch) + Lobby host save; session forfeit/reportWallet/closed forfeited; derivePrompt/Seat offline waiting copy/countdown; Seat points + self status + dark tokens; draw cue pulse/haptic 2s/reduced-motion/cleanup; notifications selector/channel/permission/bridge background dedupe/foreground suppress/training untouched; sound wrapper/mute store/toggle/triggers; Back to lobby all players result/menu + server; Training unaffected (zero wallet sync, official rules, own tests updated for renamed view field).
- Full workspace `pnpm -r test`, `pnpm -r typecheck`, Android `expo export`, Worker deploy + release APK build, Pixel device smoke: notifications while backgrounded (permission/channel), sound cues + mute persistence, draw pulse/haptic, 2P/3P forfeit + wallet awards + result/lobby, 60s offline abort, wallet points shared, Back to lobby non-host, last rules auto-selected on new room, dark mode.

## 5. Decisions & builder latitude

- **User decisions:** approach 1 combined; wallet points = local wallet balance shared trust-style; forfeit only via button (offline timeout is not forfeit, abort to lobby all seated no points); forfeit award = forfeiter hand card points + 100 to opponent(s), forfeiter wallet untouched, all remaining players get it in 3–4P and game continues; local notifications; in-game SFX with mute; draw pulse + 2s haptic; Rematch + Back to lobby for everyone online; last-used rules remembered.
- **Pinned copy/values:** `FORFEIT_BONUS_POINTS = 100`, `OFFLINE_ABORT_MS = 60_000`; notification title `UNO — your turn`, body `derivePrompt(view)`, channel `turn-alerts`; forfeit confirm title `Forfeit match?`, confirm label `Forfeit`, 2P message `You concede the match. ${opponentName} gets your hand points + 100.`, 3–4P message `You concede and leave the room. Every other player gets your hand points + 100.`; offline prompt `${name} is offline — waiting for them (stops in ${s}s)` / without `(stops in …)` when no timer, seat `stops in ${s}s`; closed forfeited copy `You forfeited the match`; seat/self points `${points} pts`.
- **Builder latitude:** exact WAV synthesis, audio player implementation details, notification plugin config/API specifics for SDK 58, component styles using theme tokens, test mocks/seeds; 2P forfeit keeps forfeiter seated for result/rematch while 3–4P removes forfeiter (revisit only if UX testing suggests otherwise); rules auto-apply only to newly created online rooms, Training remains `OFFICIAL_RULES`.
