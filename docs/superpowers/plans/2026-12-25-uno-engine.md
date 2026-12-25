# UNO Rules Engine Implementation Plan (Sub-project 1 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `@uno/engine`, the pure deterministic TypeScript rules engine implementing official UNO plus every room toggle, personalized views, event sanitization, and auto-play — with a Vitest suite that proves the rules.

**Architecture:** A dependency-free package in a pnpm monorepo. All game state is one plain `GameState` holding a seeded PRNG state; every operation is a pure function (`createMatch`, `dealRound`, `reduce`, `removePlayer`, `startNextRound`, `toPlayerView`, `toPublicEvents`, `autoPlayActions`) that clones input, mutates the clone, returns the new state plus events. No IO, clock, timers, or randomness outside `state.rngState`.

**Tech Stack:** TypeScript (strict, ESM), pnpm workspaces, Vitest (Node). No runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-uno-mobile-app-design.md` — implements §6, §7.2, engine parts of §8. The design doc wins on behavior; this plan pins names, signatures, file layout, and exact test values.

**Scope:** Only `@uno/engine` + workspace scaffold. Sub-project 2 (Worker + RoomDO + protocol) and sub-project 3 (Expo app) get their own plans built on the exports defined here.

## Global Constraints

- TypeScript strict; engine has zero runtime deps and zero IO/clock/DOM/Cloudflare imports (`structuredClone`, plain math only).
- Every exported operation is pure: never mutate the input `GameState`, arrays, or card objects.
- Classic 108-card deck: per color (red/yellow/green/blue) one 0 + two each 1–9, two Skip, two Reverse, two Draw Two; four Wild; four Wild Draw Four. Points: numbers face value; Skip/Reverse/Draw Two 20; Wild and Wild Draw Four 50.
- Defaults (`OFFICIAL_RULES`): `stackDraw2`, `stackDraw4`, `stackDraw4OnDraw2`, `stackDraw2OnDraw4`, `sevenZero`, `jumpIn`, `drawUntilPlayable` all `false`; `challengeWild4`, `callUno` `true`; `matchMode: 'single'`.
- Binding rule decisions from the spec: challenge guilt = holding a non-wild card printed in the previous active color; 7/0 as last card never wins; jump-in only identical number (not 7/0 while 7-0 is on), Skip, or Reverse outside pending responses; stacked cards ignore color; a stack play that empties the hand wins and the next active player draws the accumulated count for scoring; UNO window closes on any non-`callUno`/non-`catchUno` successful action; removal voids pending decisions involving the removed player; fewer than 2 players aborts the round.
- Hidden information leaves the engine only via `toPlayerView` / `toPublicEvents`.
- Work on a feature branch off `main` (e.g. `feat/engine`); never push to `main`. Commit at each task end with `[ACTION] short message` under 60 chars.

## Review Focus

Inputs/failure modes the spec implies but whose tests are easy to forget — each pinned below:

1. **Replayed/duplicate action frames** (double-tapped play, repeated draw/catch/challenge): second call returns `ok: false`, state deep-equals before the call. Tests in Tasks 4, 7, 14.
2. **Forced draws with a nearly empty draw pile** (reshuffle with 0 or 1 discardable cards): only available cards move, all 108 cards conserved, no infinite loop. Tests in Tasks 2, 7, 10, 14.
3. **Draw-until-playable exhausting both piles mid-draw**: all drawn cards kept, turn passes automatically. Test in Task 10.
4. **Actions from unknown/removed players or after round end**: clean `ok: false`, state untouched. Tests in Tasks 4, 11, 14.
5. **Challenge-off +4 when the only "matches" are Wild cards or off-color numbers**: +4 allowed (only a printed active-color card blocks it). Test in Task 5.

---

## File map

```
packages/engine/
├── package.json / tsconfig.json
├── src/
│   ├── index.ts        # public exports
│   ├── types.ts        # Card, rules, state, actions, events, view types
│   ├── config.ts       # OFFICIAL_RULES, makeConfig
│   ├── deck.ts         # createDeck, cardPoints
│   ├── rng.ts          # nextRandom, shuffle
│   ├── piles.ts        # Piles, takeCards (draw + discard reshuffle)
│   ├── players.ts      # playerAfter
│   ├── setup.ts        # createMatch, dealRound, startNextRound
│   ├── matching.ts     # playableCardIds, stackableCardIds, legality helpers
│   ├── round.ts        # finishRound (internal scoring helper)
│   ├── reduce.ts       # reduce(state, actorId, action) + action handlers
│   ├── remove.ts       # removePlayer
│   ├── view.ts         # toPlayerView, toPublicEvents
│   └── autoplay.ts     # autoPlayActions, mostCommonColor
└── test/
    ├── helpers.ts      # card(), makeTable()
    ├── deck.test.ts, rng.test.ts, piles.test.ts, setup.test.ts, reduce-core.test.ts,
    ├── scoring.test.ts, action-cards.test.ts, challenge.test.ts, stacking.test.ts,
    ├── uno.test.ts, seven-zero.test.ts, jump-in.test.ts, draw-until.test.ts,
    ├── remove.test.ts, view.test.ts, autoplay.test.ts, simulation.test.ts
```

---

### Task 1: Workspace scaffold + deck and card values

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `packages/engine/package.json`, `packages/engine/tsconfig.json`, `packages/engine/src/types.ts`, `packages/engine/src/deck.ts`, `packages/engine/src/index.ts`
- Test: `packages/engine/test/deck.test.ts`

**Interfaces:**
- `src/types.ts`:
  ```ts
  export type Color = 'red' | 'yellow' | 'green' | 'blue';
  export type CardKind = 'number' | 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild4';
  export interface Card { id: string; kind: CardKind; color: Color | null; value: number | null }
  ```
- `src/deck.ts` (re-exported from `src/index.ts`):
  ```ts
  export function createDeck(): Card[];
  export function cardPoints(card: Card): number;
  ```
- Card id convention: numbers `${color}:number:${value}:${'a'|'b'}` (0 has only `a`), actions `${color}:${kind}:${'a'|'b'}`, wilds `wild:${1..4}`, wild4s `wild4:${1..4}`. Wild cards: `color: null, value: null`; numbers: `value` 0–9; actions: `value: null`.

- [ ] **Step 1: Write the failing test** — `packages/engine/test/deck.test.ts`:
  - `createDeck` returns 108 cards with 108 unique ids; per color 19 number cards (one 0, two each 1–9), two Skip, two Reverse, two Draw Two; four `wild` and four `wild4` all with `color === null && value === null`.
  - `cardPoints`: number 0 → 0, 9 → 9, 5 → 5; Skip/Reverse/Draw Two → 20; Wild and Wild Four → 50.
- [ ] **Step 2: Run test to verify it fails** — `pnpm install && pnpm --filter @uno/engine exec vitest run test/deck.test.ts` → FAIL (module missing).
- [ ] **Step 3: Create workspace and implement deck/points** — root `package.json` (private, `type: module`, scripts `test: pnpm -r test`, `typecheck: pnpm -r typecheck`), `pnpm-workspace.yaml` (`packages: ["packages/*", "apps/*"]`), `tsconfig.base.json` (`target ES2023`, `module ESNext`, `moduleResolution Bundler`, `strict`, `noEmit`, `skipLibCheck`, `esModuleInterop`, `forceConsistentCasingInFileNames`). Root dev deps: `pnpm add -Dw typescript vitest @types/node` (if pnpm ignores esbuild build scripts, run `pnpm approve-builds` or add `onlyBuiltDependencies: [esbuild]` to `pnpm-workspace.yaml`). `packages/engine/package.json`: name `@uno/engine`, `type: module`, `main`/`types`/`exports["."]` → `./src/index.ts`, scripts `test: vitest run`, `typecheck: tsc --noEmit`. Engine `tsconfig.json` extends base, includes `src` + `test`, `types: ["node"]`. Implement `types.ts`, `deck.ts` (loop builder following the id convention; `cardPoints` switch), `index.ts`.
- [ ] **Step 4: Run tests to verify they pass** — `pnpm --filter @uno/engine test && pnpm --filter @uno/engine typecheck` → all pass, tsc exits 0.
- [ ] **Step 5: Commit** — `git add package.json pnpm-workspace.yaml tsconfig.base.json pnpm-lock.yaml packages/engine` and `git commit -m "[FEAT] Scaffold engine workspace and deck"`.

---

### Task 2: Seeded RNG, shuffle, and pile draws with reshuffle

**Files:**
- Create: `packages/engine/src/rng.ts`, `packages/engine/src/piles.ts`
- Modify: `packages/engine/src/index.ts`
- Test: `packages/engine/test/rng.test.ts`, `packages/engine/test/piles.test.ts`

**Interfaces:**
```ts
// rng.ts
export function nextRandom(rngState: number): { value: number; rngState: number }; // pure mulberry32-style uint32 step; value in [0,1)
export function shuffle<T>(items: readonly T[], rngState: number): { items: T[]; rngState: number }; // Fisher–Yates; never mutates input
// piles.ts
export interface Piles { drawPile: Card[]; discardPile: Card[]; rngState: number } // top of each pile = last element
export function takeCards(piles: Piles, count: number): { piles: Piles; cards: Card[] };
```
`takeCards` draws from the top of `drawPile`. When `drawPile` is empty and `discardPile.length > 1`, it keeps the top discard card aside, shuffles the rest into a new `drawPile` (advancing `rngState`), and keeps drawing. Stops when no cards exist anywhere (never loops). Input `piles` untouched.

- [ ] **Step 1: Write the failing tests**
  - `rng.test.ts`: `nextRandom` same state → identical 20-value sequence, values in `[0, 1)`, > 15 distinct values; `nextRandom(1).value !== nextRandom(2).value`. `shuffle(Object.freeze([1..10]), 7)` → sorted output equals input, deterministic across two calls, input unchanged, output order differs from input.
  - `piles.test.ts` (use unique deck cards `d0..d5`): draw takes from end of `drawPile` (`[d0,d1,d2]` count 2 → `[d2,d1]`, remaining `[d0]`, discard untouched, rngState unchanged, input untouched). Draw pile empty + `discardPile [d0,d1,d2]` count 2 → 2 cards whose id set is `{d0,d1}`, discard becomes `[d2]`, drawPile empty. Same piles count 10 → only 2 cards drawn, all card ids across result + piles = `{d0,d1,d2}`. Both piles empty count 3 → `cards: []`, piles empty.
- [ ] **Step 2: Run tests to verify they fail** — `pnpm --filter @uno/engine exec vitest run test/rng.test.ts test/piles.test.ts` → FAIL (exports missing).
- [ ] **Step 3: Implement `rng.ts`, `piles.ts`, export from `index.ts`** — mulberry32-style step for `nextRandom`; `shuffle` copies then Fisher–Yates end→start; `takeCards` per interface (copy piles, reshuffle only when `discardPile.length > 1`, stop early).
- [ ] **Step 4: Run tests to verify they pass** — `pnpm --filter @uno/engine test && pnpm --filter @uno/engine typecheck` → PASS, tsc 0.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add seeded RNG, shuffle, and pile draws"`.

---

### Task 3: Match creation, round deal, and initial-card rules

**Files:**
- Create: `packages/engine/src/config.ts`, `packages/engine/src/players.ts`, `packages/engine/src/setup.ts`
- Modify: `packages/engine/src/types.ts`, `packages/engine/src/index.ts`
- Test: `packages/engine/test/setup.test.ts`

**Interfaces:**
- Add to `types.ts`:
  ```ts
  export type MatchMode = 'single' | 'to500';
  export interface RulesConfig {
    stackDraw2: boolean;        // +2 on +2
    stackDraw4: boolean;        // +4 on +4
    stackDraw4OnDraw2: boolean; // +4 on +2
    stackDraw2OnDraw4: boolean; // +2 on +4
    sevenZero: boolean; jumpIn: boolean; drawUntilPlayable: boolean;
    challengeWild4: boolean; callUno: boolean; matchMode: MatchMode;
  }
  export interface Player { id: string; name: string; hand: Card[]; score: number }
  export interface TurnState { hasDrawn: boolean; drawnCardId: string | null }
  export type Pending =
    | { kind: 'chooseColor'; playerId: string }
    | { kind: 'penalty'; responderId: string; count: number; topKind: 'draw2' | 'wild4'; challenge?: { sourceId: string; guilty: boolean } };
  export interface RoundResult {
    round: number; winnerId: string; roundPoints: number;
    scores: Record<string, number>; hands: Record<string, Card[]>; matchWinnerId?: string;
  }
  export interface GameState {
    config: RulesConfig; players: Player[]; phase: 'playing' | 'roundOver' | 'matchOver' | 'aborted';
    round: number; dealerId: string; currentPlayerId: string; direction: 1 | -1;
    drawPile: Card[]; discardPile: Card[]; activeColor: Color | null;
    turn: TurnState; pending: Pending | null; unoWindow: { playerId: string } | null;
    armedUno: boolean; jumpInOpen: boolean; lastActorId: string | null;
    rngState: number; roundResult: RoundResult | null;
  }
  export interface EngineEvent { type: 'roundStarted'; round: number; dealerId: string } // widened later
  ```
- `config.ts`:
  ```ts
  export const OFFICIAL_RULES: RulesConfig; // defaults from Global Constraints
  export function makeConfig(overrides?: Partial<RulesConfig>): RulesConfig;
  ```
- `players.ts`:
  ```ts
  export function playerAfter(players: readonly { id: string }[], fromId: string, direction: 1 | -1, steps?: number): string; // default steps 1, wraps, throws if fromId missing
  ```
- `setup.ts`:
  ```ts
  export interface DealRoundInput { players: Player[]; config: RulesConfig; round: number; dealerId: string; deck: Card[]; rngState: number } // deck top = end
  export function dealRound(input: DealRoundInput): { state: GameState; events: EngineEvent[] };
  export interface CreateMatchInput { players: { id: string; name: string }[]; config: RulesConfig; seed: number; dealerId?: string }
  export function createMatch(input: CreateMatchInput): GameState;
  ```
  `createMatch`: throws on < 2 / > 4 players, duplicate ids, or unknown `dealerId` (default first player); clears hands/scores; `shuffle(createDeck(), seed)` → `dealRound`.
  `dealRound`: deals 7 cards one at a time round-robin starting left of dealer (clockwise seat order). Flips the initial card; if Wild Draw Four → put it back into the draw pile, shuffle the pile, flip again (loop). Initial effects: Wild → `pending = { kind: 'chooseColor', playerId: firstPlayer }`, `activeColor = null`, current = firstPlayer, emit `roundStarted`. Skip → firstPlayer skipped (current = next after first). Reverse → `direction = -1`, current = dealer. Draw Two → firstPlayer draws 2 via `takeCards`, skipped (current = next after first). Number → current = firstPlayer. `activeColor = initial.color` for non-wild. Everything else reset (`turn`, `pending` unless wild, `unoWindow`, `armedUno`, `jumpInOpen`, `lastActorId`, `roundResult`). Players' scores preserved, hands replaced.
- [ ] **Step 1: Write the failing test** — `packages/engine/test/setup.test.ts`. Build rigged full decks with local helpers: `pile(topFirst)` = reversed copy (so pop order = `topFirst`); `rigged(n, initial, after = [])` → full 108-card deck arranged so pop order is `n*7` dealt cards, then `initial`, then `after`, then the rest (use real deck cards by id, synthetic cards allowed if not in deck); `players(n)` → `p1..pn` with empty hands/0 scores.
  - `playerAfter([a,b,c,d])`: a→b, d→a, a step -1 → d, a steps 2 → c, b,-1,5 → c; unknown id throws.
  - `createMatch` for n = 2, 3, 4: phase `playing`, round 1, dealer `p1`, 108 cards total and 108 unique ids, deterministic for same seed (`toEqual`), differs across seeds (draw pile differs), throws for 1 player, 5 players, duplicate ids, unknown dealer.
  - Initial **number** (red 5, 4P, seed-free `dealRound`): current `p2`, `activeColor 'red'`, discard `[red5]`, hand sizes `[7,7,7,7]`, 108 cards.
  - Initial **wild**: `activeColor null`, `pending { kind: 'chooseColor', playerId: 'p2' }`, current `p2`.
  - Initial **Skip** (blue): 4P current `p3`; 2P current `p1`.
  - Initial **Reverse** (green): 4P `direction -1`, current `p1`.
  - Initial **Draw Two** (blue) with 2 extra cards: 4P `p2` has 9 cards, current `p3`, activeColor blue, 108 total; 2P `p2` 9 cards, current `p1`.
  - Initial **Wild Draw Four** (2P, deck arranged wild4 then a red 5 then rest, seed via `rngState: 11`): discard top is not wild4, the wild4 is in `drawPile`, 108 total, hands `[7,7]`.
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/engine exec vitest run test/setup.test.ts` → FAIL (`createMatch` missing).
- [ ] **Step 3: Implement config, players, setup; update types/index**.
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add match setup and initial card rules"`.

### Task 4: Core reducer — number/Wild plays, draw/pass, round scoring, next round

**Files:**
- Create: `packages/engine/src/matching.ts`, `packages/engine/src/round.ts`, `packages/engine/src/reduce.ts`, `packages/engine/test/helpers.ts`, `packages/engine/test/reduce-core.test.ts`, `packages/engine/test/scoring.test.ts`
- Modify: `packages/engine/src/types.ts`, `packages/engine/src/setup.ts` (add `startNextRound`), `packages/engine/src/index.ts`
- Task scope: number cards and Wild only; Skip/Reverse/Draw Two/Wild Four arrive in Tasks 5–6 (`playCard` on them returns `illegal_action` until then). `drawCard` is official single-draw only. `callUno`/`catchUno`/`acceptPenalty`/`challengeWild4` return `illegal_action` until later tasks.

**Interfaces:**
- Add to `types.ts`:
  ```ts
  export type Action =
    | { type: 'playCard'; cardId: string; chosenColor?: Color; swapTargetId?: string }
    | { type: 'drawCard' } | { type: 'passTurn' } | { type: 'callUno' } | { type: 'catchUno' }
    | { type: 'acceptPenalty' } | { type: 'challengeWild4' } | { type: 'chooseColor'; color: Color };
  export type ErrorCode = 'wrong_phase' | 'unknown_player' | 'not_your_turn' | 'illegal_action'
    | 'color_required' | 'swap_target_required' | 'invalid_swap_target' | 'not_pending';
  export interface EngineError { code: ErrorCode; message: string }
  export type ReduceResult = { ok: true; state: GameState; events: EngineEvent[] } | { ok: false; error: EngineError };
  export type EngineEvent =
    | { type: 'roundStarted'; round: number; dealerId: string }
    | { type: 'cardPlayed'; playerId: string; card: Card; chosenColor?: Color; jumpIn?: boolean }
    | { type: 'cardsDrawn'; playerId: string; cards: Card[] }
    | { type: 'turnChanged'; currentPlayerId: string }
    | { type: 'colorChosen'; playerId: string; color: Color }
    | { type: 'roundEnded'; result: RoundResult };
  ```
  (Tasks 5–11 widen `EngineEvent`.)
- `src/matching.ts`: `export function playableCardIds(state: GameState, playerId: string): string[]`.
- `src/reduce.ts`: `export function reduce(state: GameState, actorId: string, action: Action): ReduceResult`.
- `src/setup.ts`: `export function startNextRound(state: GameState, seed: number): GameState` — throws unless `phase === 'roundOver'`; dealer rotates clockwise via `playerAfter(players, dealerId, 1)`; scores kept; `round + 1`; fresh `createDeck()` shuffled with `seed` → `dealRound`.
- Errors: `wrong_phase` unless `phase === 'playing'`; `unknown_player` if actor not seated; `not_your_turn` for another player's action; `illegal_action` for unplayable/absent card, replayed actions, invalid state actions; `color_required` when Wild/Wild Four lacks valid `chosenColor`. Input state never mutated (`structuredClone` at entry).
- Matching (current player only in this task): Wild always matches; a number card matches when `card.color === state.activeColor` **or** top card is a number with equal `value`; after a Wild top (kind `wild`/`wild4`) only the active color matches. `turn.hasDrawn` restricts play to `drawnCardId`. `activeColor` becomes Wild's `chosenColor` or the card's printed color.
- `drawCard`: allowed only for current player with `!turn.hasDrawn`; draw 1 card via `takeCards` (drawing is legal even when holding playable cards). If the drawn card is playable for the actor → `turn = { hasDrawn: true, drawnCardId }`, actor stays current. Otherwise advance `currentPlayerId = playerAfter(players, actorId, direction)`, reset turn, emit `turnChanged`. Emit `cardsDrawn` when cards moved. Drawing with empty piles draws nothing and advances.
- `passTurn`: valid only when `actorId === currentPlayerId && turn.hasDrawn`; advance to next player, reset turn, emit `turnChanged` (drawn card stays in hand).
- `playCard`: remove card, push to discard, set `activeColor` (require `chosenColor` for Wild), emit `cardPlayed`. If hand empty → `finishRound(draft, actorId, 0)` + `roundEnded`; else `currentPlayerId = playerAfter(players, actorId, direction)`, reset turn, emit `turnChanged`.
- Internal `finishRound(draft, winnerId, bonusDrawCount)` in `round.ts`: if `bonusDrawCount > 0`, next player after winner in current direction draws that many via `takeCards`; `roundPoints` = sum of `cardPoints` over every other player's remaining hand; add to winner's score; `roundResult = { round, winnerId, roundPoints, scores, hands, matchWinnerId? }` with hands revealed (winner `[]`). `single` → `phase 'matchOver'`, `matchWinnerId = winnerId`; `to500` → `matchOver` + `matchWinnerId` if winner's score ≥ 500, else `phase 'roundOver'`.
- `chooseColor`: only while `pending.kind === 'chooseColor'` and actor is `pending.playerId`; sets `activeColor`, clears pending, emits `colorChosen`.
- `test/helpers.ts`:
  ```ts
  export function card(color: Color | null, kind: CardKind, value?: number | null): Card; // unique id per call
  export interface TableOptions {
    hands: Record<string, Card[]>; // key order = seat order; names = ids
    top: Card; activeColor?: Color | null; discardUnder?: Card[]; drawPile?: Card[]; // top = end
    config?: Partial<RulesConfig>; currentPlayerId?: string; dealerId?: string; direction?: 1 | -1;
    scores?: Record<string, number>; round?: number; pending?: Pending | null; turn?: TurnState;
    unoWindow?: { playerId: string } | null; armedUno?: boolean; jumpInOpen?: boolean; lastActorId?: string | null; rngState?: number;
  }
  export function makeTable(opts: TableOptions): GameState; // phase 'playing'; defaults: first player current/dealer, direction 1, turn reset, scores 0, round 1, rngState 1, discardPile = [...(discardUnder ?? []), top]
  ```

- [ ] **Step 1: Write the failing tests**
  - `reduce-core.test.ts` (top-level cards `red7`(red 7), `blue9`, `green7`, `greenSkip`, `wild`, `redSkip`; `base()` = p1 hand `[red7, blue9, green7, greenSkip, wild, redSkip]`, p2 `[yellow 1]`, top `blue 7`):
    - matching: `playableCardIds(base(),'p1')` = `{red7, blue9, green7, wild}`; for p2 `[]`. Wild top with `activeColor 'green'`, hand `[green5, red5, greenSkip, wild]` → playable kinds `[number, skip, wild]`, colors `[green, green, null]`.
    - validation: phase `matchOver` → `wrong_phase`; actor `zz` → `unknown_player`; p2 `drawCard` → `not_your_turn`; state unchanged (snapshot compare).
    - unplayable `greenSkip` → `illegal_action`; p1 plays `red7` → ok, discard top `red7`, `activeColor 'red'`, current `p2`, `red7` gone from p1 hand, `cardPlayed` event, input equals snapshot; replaying the same action → `ok:false`.
    - Wild: without color → `color_required`; with `'green'` → ok, `activeColor 'green'`, current `p2`, discard top wild.
    - pending chooseColor for p1: p2 `chooseColor 'red'` → `not_your_turn`; p1 → ok, `activeColor 'red'`, pending null, current p1.
    - draw unplayable: p1 `[redSkip]`, top `blue 7`, drawPile `[green 3]` → p1 hand 2, current p2, turn reset.
    - post-draw: p1 `[red7, redSkip]`, top `blue 7`, drawPile top `yellow 7`: `passTurn` first → `illegal_action`; `drawCard` → ok, stays p1, turn `{hasDrawn:true, drawnCardId: yellow7}`, `playableCardIds(p1) = [yellow7]`, playing `red7` → `illegal_action`; playing `yellow7` → ok; `passTurn` from the drawn state → ok, current p2, drawn card kept.
    - drawing with empty draw + only top discard (p1 `[redSkip]`, top `blue 7`) → hand still 1, current p2.
  - `scoring.test.ts`:
    - single round: p1 `[red7]`, p2 `[blue 9, wild, greenSkip]`, top `blue 7`, scores 0: p1 plays `red7` → `phase 'matchOver'`, `roundResult {round:1, winnerId:'p1', roundPoints:79, scores:{p1:79,p2:0}, matchWinnerId:'p1'}`, `hands.p1 []`, `hands.p2` intact, event `roundEnded`.
    - to500 below target: config `matchMode:'to500'`, dealer `p1`, scores `{p1:400,p2:300}`, p1 `[red7]`, p2 `[blue9]`, top `blue 7` → `phase 'roundOver'`, roundPoints 9, `matchWinnerId` undefined. `startNextRound(state, 99)` → `phase 'playing'`, round 2, dealer `p2`, scores `[409, 300]`, hands `[7,7]`; `startNextRound` on a `playing` state throws.
    - exact 500: to500, p1 score 100, p1 `[red7]`, p2 8 Wilds (400 pts), top `blue 7` → `matchOver`, `matchWinnerId 'p1'`; same with p1 score 99 → `roundOver`.
    - 3 opponents: p2 `[blue9]`, p3 `[green draw2]`, p4 `[wild4]` → roundPoints 79; after match end `reduce(state,'p2',{type:'drawCard'})` → `wrong_phase`.
- [ ] **Step 2: Run tests to verify they fail** — `pnpm --filter @uno/engine exec vitest run test/reduce-core.test.ts test/scoring.test.ts` → FAIL (exports missing).
- [ ] **Step 3: Implement `matching.ts`, `round.ts`, `reduce.ts`, `startNextRound`, update `index.ts`.**
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add core reducer, scoring, and round flow"`.

---

### Task 5: Action cards, penalties, and the Wild Draw Four challenge

**Files:**
- Modify: `packages/engine/src/types.ts`, `packages/engine/src/matching.ts`, `packages/engine/src/reduce.ts`
- Test: `packages/engine/test/action-cards.test.ts`, `packages/engine/test/challenge.test.ts`

**Interfaces:**
- New events: `penaltyCreated { responderId, count, topKind, challengeable }`, `penaltyAccepted { playerId, count }`, `challengeResolved { challengerId, sourceId, guilty, drawn, revealedHand: Card[] }`.
- Matching adds Skip/Reverse/Draw Two (match by color, or same kind as a non-wild top) and Wild Four (playable if `challengeWild4` is on; if off, only when the actor holds no card with `color === activeColor` — Wild cards have `color: null` and never block it; cards of other colors matching number/symbol never block it).
- Effects (no stacking in this task):
  - Skip → next player skipped: `current = playerAfter(players, playerAfter(players, actorId, direction), direction)` (2P → actor again).
  - Reverse → `direction *= -1`; 2P current stays actor (acts again); else `current = playerAfter(players, actorId, newDirection)`.
  - Draw Two → next draws 2 via `takeCards`, skipped, `current = playerAfter(players, next, direction)`. If it was the last card → skip penalty resolution and `finishRound(draft, actorId, 2)`.
  - Wild Four → requires `chosenColor`. `previousActiveColor` captured before overwrite. `guilty = remainingHand.some(c => c.color === previousActiveColor)` (after removing the +4). Last card → `finishRound(draft, actorId, 4)`, no pending. Else if `challengeWild4` on → `pending = { kind: 'penalty', responderId: next, count: 4, topKind: 'wild4', challenge: { sourceId: actorId, guilty } }`, current = responder, reset turn, emit `penaltyCreated { challengeable: true }`. If off → responder draws 4 and is skipped immediately.
  - `acceptPenalty`: valid only with `pending.kind === 'penalty'` and actor = `responderId` (else `not_pending` / `not_your_turn`): responder draws `pending.count`; `pending = null`; `current = playerAfter(players, responderId, direction)`; reset turn; events `cardsDrawn`, `penaltyAccepted`, `turnChanged`.
  - `challengeWild4`: valid only with pending penalty that has `challenge` and actor = `responderId` (else `not_pending` / `not_your_turn`). `revealed = source.hand` snapshot before any penalty draws; `pending = null`. Guilty → source draws 4, `current = challengerId` (takes a normal turn, not skipped); events `cardsDrawn` (source), `challengeResolved { challengerId, sourceId, guilty: true, drawn: 4, revealedHand: revealed }`, `turnChanged`. Innocent → challenger draws 6 (`4 + 2`), `current = playerAfter(players, challengerId, direction)`; events `cardsDrawn`, `challengeResolved { ..., guilty: false, drawn: 6, revealedHand: revealed }`, `turnChanged`. Chosen color stays active either way.
- `acceptPenalty`/`challengeWild4` with no matching pending → `not_pending`; by any non-responder (including the +4 player) → `not_your_turn`; failed actions never mutate state.

- [ ] **Step 1: Write the failing tests**
  - `action-cards.test.ts`:
    - Skip: 4P top `blue 7`, p1 plays `blue skip` → current `p3`; 2P with extra card → current stays `p1`.
    - Reverse: 4P → `direction -1`, current `p4`; 2P → `direction -1`, current `p1`.
    - Draw Two (blue): 3P drawPile top-first `[red4, red5]` → p2 hand ends with `[red4, red5]`, current `p3`, discard top draw2, `activeColor 'blue'`; 2P → p2 hand 3 cards, current `p1`.
    - Draw Two as last card: p1 `[blue draw2]`, p2 `[]`, drawPile top-first `[green 5, wild]` → `phase 'matchOver'`, `roundPoints 55` (5 + 50), `hands.p2` ids equal those two cards.
    - Symbol matching: top `blue skip`, p1 hand `[redSkip, greenRev]` → `playableCardIds` = `[redSkip]`.
  - `challenge.test.ts`:
    - default config, p1 `[wild4, blue 3]`, p2 `[red 1]`, p3 `[red 2]`, top `blue 7`, drawPile 4 cards: wild4 in `playableCardIds`; play without color → `color_required`; play `chosenColor 'red'` → pending `{kind:'penalty', responderId:'p2', count:4, topKind:'wild4', challenge:{sourceId:'p1', guilty:true}}`, current `p2`, `activeColor 'red'`.
    - accept (same setup): p2 `acceptPenalty` → p2 hand 5, pending null, current `p3`, activeColor red, discard top wild4.
    - guilty challenge (chosenColor `'green'`): p2 `challengeWild4` → p1 hand 5 (no wild4), p2 hand 1, current `p2`, pending null, activeColor green, event `challengeResolved {challengerId:'p2', sourceId:'p1', guilty:true, drawn:4, revealedHand:[blue3]}`.
    - innocent challenge: p1 `[wild4, red 2]`, drawPile 6 cards, chosenColor `'yellow'` → pending.challenge.guilty false; p2 challenges → p2 hand 7, p1 hand 1, current `p3`, pending null, activeColor yellow, event `{guilty:false, drawn:6}`.
    - last-card +4: p1 `[wild4]`, p2 `[blue 9]`, 4 draws (values 1,2,3,4), chosenColor `'green'` → `phase 'matchOver'`, pending null, p2 hand 5, `roundPoints 19` (9+10), activeColor green.
    - permissions: `acceptPenalty`/`challengeWild4` with no pending → `not_pending`; p3 or p1 after the lead → `not_your_turn`.
    - challenge off (`challengeWild4:false`): p1 `[wild4, blue 2]`, p2 `[red 1]`, top `blue 7` → wild4 not in playable, play → `illegal_action`. For each companion `[red 7]`, `[red skip]`, `[wild]`: wild4 is playable; playing it `chosenColor 'red'` (2P, 4 draws) → pending null, p2 hand 5, current `p1`. 3P (p1 `[wild4, red 2]`, p2, p3 `[red 4]`) → immediate: p2 hand 5, current `p3`, `activeColor 'yellow'`.
- [ ] **Step 2: Run tests to verify they fail** — `pnpm --filter @uno/engine exec vitest run test/action-cards.test.ts test/challenge.test.ts` → FAIL.
- [ ] **Step 3: Implement matching additions, card effects, pending penalty handlers in `reduce.ts`** (guard Wild/Wild Four color validation before mutating; capture `previousActiveColor` first).
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add action cards and +4 challenge"`.

---

### Task 6: Penalty stacking (all four switches)

**Files:**
- Modify: `packages/engine/src/types.ts` (event `cardStacked`), `packages/engine/src/matching.ts`, `packages/engine/src/reduce.ts`, `packages/engine/src/index.ts`
- Test: `packages/engine/test/stacking.test.ts`

**Interfaces:**
- Event: `cardStacked { playerId, card, count, topKind, chosenColor? }`.
- `matching.ts` exports `stackableCardIds(state, playerId): string[]` (re-exported from `index.ts`): `[]` unless `phase === 'playing'`, `pending?.kind === 'penalty'`, and `playerId === pending.responderId`; otherwise the responder's hand cards whose `kind` is in `stackableKinds(pending.topKind, config)`:
  - `topKind 'draw2'` → `'draw2'` if `stackDraw2`; `'wild4'` if `stackDraw4OnDraw2`.
  - `topKind 'wild4'` → `'wild4'` if `stackDraw4`; `'draw2'` if `stackDraw2OnDraw4`.
  - `playableCardIds` includes those stackable ids for the responder and `[]` for non-responders while a penalty is pending. During a penalty pending, other players cannot play or jump in.
- Penalty creation on a normal lead (Draw Two, or non-winning Wild Four):
  - If the responder holds ≥ 1 card of a stackable kind → `pending = { kind: 'penalty', responderId, count: 2|4, topKind, challenge? }` (challenge only for +4 with challenge on; +4 with challenge on is always pending even without stack cards), current = responder.
  - Otherwise: +2 or +4-with-challenge-off → resolve immediately as accept (responder draws count, skipped, current = next after responder, events `cardsDrawn`/`penaltyAccepted`/`turnChanged`); +4-with-challenge-on → pending remains (accept/challenge choice).
- Stack play (`playCard` by pending responder with a card kind in `stackableKinds`; ignores color matching and +4 hand restriction; Wild Four still requires `chosenColor`):
  - Close any open UNO window; remove card, push to discard, `activeColor = wild4 ? chosenColor : card.color`; `pending.count += 2|4`; `pending.topKind = card.kind`; delete `pending.challenge`; emit `cardStacked`.
  - If the stacker's hand is now empty → `finishRound(draft, actorId, pending.count)` (next active after stacker draws the accumulated count for scoring), `pending = null`, round ends.
  - Else new responder = `playerAfter(players, actorId, direction)`; `pending = { kind: 'penalty', responderId: newResponder, count, topKind: card.kind }` (no challenge); current = newResponder; reset turn. If new responder holds no card of a stackable kind → auto-accept immediately (draw `count`, `pending = null`, `current = playerAfter(players, newResponder, direction)`, events `cardsDrawn`, `penaltyAccepted`, `turnChanged`).
- Responder with a stack card may still `acceptPenalty` voluntarily. Wild Four stack card requires `chosenColor` → otherwise `color_required` with state unchanged.

- [ ] **Step 1: Write the failing test** — `packages/engine/test/stacking.test.ts`:
  - `stackDraw2`: 4P, p1 `[blue d2, blue 9]` plays d2 → pending `{responderId:'p2', count:2, topKind:'draw2'}` (challenge undefined), current p2; p2 `[red d2, red 1]` plays d2 → pending `{responderId:'p3', count:4, topKind:'draw2'}`, activeColor red, p1 hand 1; p3 `[green d2, red 2]` plays d2 → p4 (no d2) auto-accepts 6: p4 hand 7, pending null, activeColor green, current p1, drawPile empty, events include `penaltyAccepted {playerId:'p4', count:6}` and `cardStacked`.
  - `stackDraw2` auto-accept on lead: p2 has no d2 → after p1 plays d2, pending null, p2 hand 3, current p3.
  - `stackDraw2` voluntary accept: p2 holds d2 but calls `acceptPenalty` → p2 hand 3, pending null, current p3.
  - `stackDraw4` + challenge on: p1 `[w4a, blue 2]` leads `chosenColor 'red'` → pending challenge guilty true; p2 `[w4b, red 1]` stacks `chosenColor 'green'` → pending `{responderId:'p3', count:8, topKind:'wild4'}` with no `challenge` (`(pending as any).challenge` undefined, `challengeWild4` by p3 → `ok:false`), activeColor green; p3 `[w4c, yellow 1]` stacks `chosenColor 'blue'` → p4 (no w4) auto-accepts 12: p4 hand 13, current p1, pending null, activeColor blue.
  - `stackDraw4` auto-accept after stack: p3 has no w4 → after p2's stack (count 8) p3 hand 9, pending null, current p4.
  - `stackDraw4OnDraw2` only: p1 d2; p2 `[w4, red 1]` sees pending `{responderId:'p2', count:2, topKind:'draw2'}`; p2 stacks w4 `'red'` → count 6 topKind wild4 activeColor red; p3 has no stack option → p3 hand 7, pending null, current p4. Same lead with p2 holding only another d2 (no w4) → auto-accepts 2: p2 hand 4, current p3, pending null.
  - `stackDraw2OnDraw4` only (challengeWild4 false): p1 `[w4, red 2]` leads `'yellow'` → pending `{responderId:'p2', count:4, topKind:'wild4'}`; p2 `[green d2, red 1]` stacks → activeColor green, p3 (no stack card) auto-accepts 6: p3 hand 7, current p4, pending null.
  - all four switches: p1 d2 → p2 w4 `'red'` → p3 w4 `'yellow'` → pending `{responderId:'p4', count:10, topKind:'wild4'}`; p4 `[green d2, yellow 1]` stacks → p1 auto-accepts 12 (hand 13), activeColor green, current p2, pending null.
  - +4 stack requires color: p1 leads w4 `'red'`, p2 holds w4b → playing w4b without color → `color_required` and state equals snapshot.
  - stack play emptying the hand: `stackDraw2`, 4P, p1 `[blue d2, blue 9]`, p2 `[green d2]` only, p3 `[red 5]`, p4 `[yellow 1]`, drawPile values 1–4 (red numbers): p2 stacks → `phase 'matchOver'`, pending null, `roundResult {winnerId:'p2', roundPoints:25 (9 + (5+1+2+3+4) + 1), matchWinnerId:'p2'}`, `hands.p3` length 5.
  - `stackableCardIds(r1.state,'p2')` after p1 d2 with config `{stackDraw2:true, stackDraw4OnDraw2:true}` and p2 hand `[d2, w4, red 1]` → `{d2, w4}`; `playableCardIds(r1.state,'p2')` same set; for p3 and p1 → `[]`.
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/engine exec vitest run test/stacking.test.ts` → FAIL (`stackableCardIds` missing; +2 auto-accepts).
- [ ] **Step 3: Implement `stackableKinds`/`stackableCardIds`, pending creation rule, stack-play branch, auto-accept for responders without options; export `stackableCardIds`.**
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add penalty stacking house rules"`.

### Task 7: Calling UNO — arming, catch window, and penalty

**Files:**
- Modify: `packages/engine/src/types.ts` (events `unoArmed {playerId}`, `unoWindowOpened {playerId}`, `unoCalled {playerId}`, `unoCaught {targetId, catcherId, count: 2}`), `packages/engine/src/reduce.ts`
- Test: `packages/engine/test/uno.test.ts`

**Interfaces:**
- Meta actions `callUno` / `catchUno` never close an open window themselves. Every other **successfully accepted** action first closes any existing `unoWindow` (failed actions leave it open). Any accepted non-meta action also clears `armedUno` (a play reads it before clearing).
- `callUno` (requires `config.callUno`, else `illegal_action`):
  1. `unoWindow?.playerId === actorId` → clear window (late call), emit `unoCalled`, ok.
  2. Else if `actorId === currentPlayerId && pending === null && !turn.hasDrawn && actor.hand.length === 2` → if not armed: `armedUno = true`, emit `unoArmed`; if already armed: ok, no event. (Allowed for the current player even if someone else's window is open.)
  3. Else `illegal_action`.
- `catchUno`: requires `config.callUno`, open `unoWindow`, `actorId !== unoWindow.playerId`; clears window, target draws 2 via `takeCards`, emits `cardsDrawn` + `unoCaught { targetId, catcherId: actorId, count: 2 }`; turn pointer unchanged. Else `illegal_action`.
- Window creation: after a successful play (normal or stack; jump-in/7-0 handled in Tasks 8–9) leaving the actor with exactly 1 card that does not end the round: if `!config.callUno` → nothing; else if `armedUno` was true before the play → emit `unoCalled`, no window; else `unoWindow = { playerId: actorId }` + emit `unoWindowOpened`.
- `config.callUno === false`: both meta actions always `illegal_action`; no arming/window.

- [ ] **Step 1: Write the failing test** — `packages/engine/test/uno.test.ts`:
  - arm + play: p1 `[red7, blue9]`, p2 `[yellow 1]`, top `blue 7`, drawPile `[green3, green4]`: `callUno` → ok, `armedUno true`, event `unoArmed`; second `callUno` → ok, no events; play `red7` (matches value 7) → p1 hand 1, window null, `armedUno false`, event `unoCalled`, p2 `catchUno` → `ok:false`.
  - arming rejected: 3-card hand → `illegal_action`; p2 (not current) → `illegal_action`; after p1 draws `green3` (unplayable → turn passes to p2), p1 `callUno` → `illegal_action`.
  - unarmed play to 1: p1 `[red7, blue9]`, p2 `[yellow 1]`, p3 `[green 5]`, top `blue 7`, drawPile `[green 3, green 4]` → p1 plays `red7`: `unoWindow {playerId:'p1'}`, event `unoWindowOpened`; p2 catches → ok, window null, p1 hand 3, current still p2, event `unoCaught {targetId:'p1', catcherId:'p2', count:2}`.
  - late call: same state window open → p1 `callUno` ok, window null, p1 hand 1; p2 catch after → `ok:false`.
  - window closes on next action, not on failed action: window open for p1, current p2 → p3 `playCard` with bogus id fails and window stays; p3 `catchUno` succeeds; separately, from window-open state p2 `drawCard` (draws `green3`, unplayable, passes to p3) → window null → p3 catch fails.
  - stack plays: config `stackDraw2`, 4P: p1 `[blue d2, blue 9]`, p2 `[red d2, red 5]`, p3 `[green d2, yellow 5]`, p4 `[red 1]`, top `blue 7`, drawPile `[yellow 2, yellow 3]`: p1 d2 → window p1; p2 d2 → window p2 (not p1); p3 d2 → window p3, p4 auto-draws 6 (p4 hand 7), pending null, current p1; p2 catches p3 → ok, p3 hand 3.
  - switch off: config `callUno:false`, p1 `[red7, blue9]`: `callUno` → `illegal_action`; after playing red7 → window null, `armedUno false`, no `unoWindowOpened` event, p2 catch → `illegal_action`.
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/engine exec vitest run test/uno.test.ts` → FAIL.
- [ ] **Step 3: Implement meta handlers, window closing, window creation, `armedUno` reset in `reduce.ts`** (all validated actions including accept/challenge/chooseColor/draw/pass clear window + armed; `callUno`/`catchUno` exempt).
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add UNO calling, catch window, and penalties"`.

---

### Task 8: The 7-0 house rule

**Files:**
- Modify: `packages/engine/src/types.ts` (events `handsSwapped {actorId, targetId}`, `handsRotated {direction}`), `packages/engine/src/reduce.ts`
- Test: `packages/engine/test/seven-zero.test.ts`

**Interfaces:**
- Applies only when `config.sevenZero` and a number 0 or 7 is played on a normal turn (and jump-in once Task 9 exists — jump-in never offers 7/0 while 7-0 is on).
- Resolution order: the 7/0 effect happens **instead of** the win check (never a winner, even with an empty hand beforehand). No UNO window opens; existing windows, `armedUno`, `jumpInOpen` are cleared; `lastActorId = actorId`; `turn` reset.
  - **7:** swap hands with another player. With 2 players the only opponent is the target automatically. With 3–4 players `swapTargetId` required (`swap_target_required`) and must be another existing player (`invalid_swap_target`), validated before any mutation. Swap the two `hand` arrays entirely; emit `handsSwapped`.
  - **0:** every player gives their whole hand to the next player in the current direction (player at index `i` receives the hand of the previous player in direction order). Direction unchanged; emit `handsRotated`.
  - Then `currentPlayerId = playerAfter(players, actorId, direction)` and emit `turnChanged`.
- Empty-handed players created by 7/0 are legal during play (`phase` stays `'playing'`): `playableCardIds` returns `[]`, `drawCard` works normally (then normal play-or-pass when the drawn card is playable).
- `sevenZero: false`: 7 and 0 are ordinary numbers (7/0 as last card wins; `swapTargetId` ignored).

- [ ] **Step 1: Write the failing test** — `packages/engine/test/seven-zero.test.ts`:
  - 7 swap 4P: config `{sevenZero:true}`, p1 `[red7, blue 3]`, p2 `[green 9, wild]`, p3 `[red 2]`, p4 `[red 4]`, top `red 5`: p1 plays red7 `swapTargetId:'p2'` → p1 hand `[green9, wild]`, p2 hand `[blue3]`, discard top red7, activeColor red, current p2, event `handsSwapped {actorId:'p1', targetId:'p2'}`.
  - target validation: 3P, p1 `[red7, blue3]` → no target `swap_target_required`; target `p1` or `zz` → `invalid_swap_target`; 2P auto-swap: p1 `[red7, blue3]`, p2 `[green9]` → after play p1 hand ids `[p2 old green9 id]`, p2 hand ids `[p1 old blue3 id]`.
  - 7 as last card: p1 `[red7]`, p2 `[green9, wild]`, p3 `[red2]`, p4 `[red4]`, top `red 5`, drawPile `[blue3]`: p1 plays red7 target p2 → phase `playing`, `roundResult null`, p1 hand `[green9, wild]`, p2 hand `[]`, current p2, window null, `playableCardIds(p2) = []`; p2 `drawCard` → p2 hand `[blue3]`, blue3 unplayable on top red7 with activeColor red → current p3, phase still playing.
  - 0 rotates 4P (p1 `[red0, blue 1]`, p2 value 2, p3 value 3, p4 value 4, top `red 5`): direction 1 → p1 `[4]`, p2 `[1]`, p3 `[2]`, p4 `[3]`, direction 1, current p2, event `handsRotated`; direction -1 → p1 `[2]`, p2 `[3]`, p3 `[4]`, p4 `[1]`, direction -1, current p4.
  - 0 as last card 3P: p1 `[red0]`, p2 `[red2]`, p3 `[green3]`, top `red 5` → phase playing, p1 `[3]`, p2 `[]`, p3 `[2]`, current p2.
  - swap into one card clears arming and never opens a window: 3P p1 `[red7, blue9]`, p2 `[green3]`, p3 `[yellow2]`, top `red 5`: p1 `callUno` (arms) then plays red7 target p2 → p1 `[green3]`, p2 `[blue9]`, `armedUno false`, window null, p3 `catchUno` → `ok:false`, p1 `callUno` → `ok:false`.
  - sevenZero off: p1 `[red7]`, p2 `[green9]`, top `red 5` → plays red7 → `phase 'matchOver'`.
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/engine exec vitest run test/seven-zero.test.ts` → FAIL.
- [ ] **Step 3: Implement the 7/0 branch in the play-resolution helper before the win check.** Validate `swapTargetId` first; swap/rotate hand arrays on copies; skip win check and UNO window; advance turn.
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add the 7-0 house rule"`.

---

### Task 9: Jump-in house rule

**Files:**
- Modify: `packages/engine/src/matching.ts`, `packages/engine/src/reduce.ts`
- Test: `packages/engine/test/jump-in.test.ts`

**Interfaces:**
- `isJumpInEligibleCard(card, config): boolean` → `true` for `number` (except value 7 or 0 when `config.sevenZero`), `skip`, `reverse`; `false` for `wild`, `wild4`, `draw2`.
- Only when `config.jumpIn`:
  - **Opening:** after a normal play that leaves the game `playing` with no pending penalty/challenge and is not a 7-0 play, `jumpInOpen = isJumpInEligibleCard(card, config)` and `lastActorId = actorId`. Wild, Draw Two, Wild Draw Four, and 7/0 under 7-0 never open it. A jump-in play of an eligible card re-opens the window (`lastActorId` = jumper). Stack plays, penalty acceptance, challenges, `chooseColor`, `drawCard`, `passTurn`, `removePlayer`, and 7-0 all leave/put `jumpInOpen = false`. Any successful normal play by the current player replaces the window state.
  - **Legal jump-in:** `playCard` by a non-current actor is accepted only when `config.jumpIn && jumpInOpen && pending === null && !turn.hasDrawn && actorId !== lastActorId`, the top card is jump-eligible, and the card is identical to the top discard (same non-null `color`, same `kind`, same `value`). Otherwise `ok: false` without mutation (`illegal_action`/`not_your_turn`).
  - `playableCardIds(state, playerId)` for a non-current player returns their identical copies of the top card only while the window is open and conditions hold; `[]` otherwise. The current player keeps the normal playable list.
  - **Resolution:** treat the jumper as the player taking a turn: remove the card, push to discard, `activeColor = card.color`, reset `turn`, clear `armedUno`, `lastActorId = actorId`, emit `cardPlayed { playerId, card, jumpIn: true }`. Apply the card's effect from the jumper's seat: number → next after jumper; Skip → next player after jumper skipped; Reverse → flip `direction`, then next after jumper (2P: acts like Skip, jumper acts again). Win check applies: empty hand → `finishRound(draft, actorId, 0)` + `roundEnded`. Else if `config.callUno` and jumper has 1 card → open `unoWindow { playerId: actorId }` + `unoWindowOpened` (a jumper is never pre-armed; armed cannot be true for them). Then `jumpInOpen = isJumpInEligibleCard(card, config)` and set `currentPlayerId` per the effect, emit `turnChanged`.
  - The current player playing an identical card is a normal turn play (`jumpIn` absent in the event).
  - Jump-in unavailable while `pending` is non-null or after a draw.

- [ ] **Step 1: Write the failing test** — `packages/engine/test/jump-in.test.ts` (config `{jumpIn:true}` unless noted):
  - basic: 4P, p1 `[red9, green1]`, p2 `[red9(b), yellow1]`, p3 `[red9(c), blue2]`, p4 `[red3]`, top `blue 9`: p1 plays `red9` → window true, lastActor p1, current p2; `playableCardIds(p3) = [c.id]`, `playableCardIds(p1) = []`; p3 plays c → ok, current p4, lastActor p3, window true, activeColor red, discard top c, event `cardPlayed {playerId:'p3', jumpIn:true}`.
  - rejections/current player: top `blue 9`; p1 `[red9(a), red9(p1x)]`, p2 `[red9(b), yellow1]`, p3 `[red8, blue9]`, p4 `[green1]`: p1 plays a → p3 playing `red8` fails, `blue9` fails, p1 playing `p1x` fails; p2 playing b → ok as normal (event has no `jumpIn`), current p3, lastActor p2.
  - switch off (default config): top `blue 9`, p1 plays `red9` → window false, `playableCardIds(p3) = []`, p3's identical red9 fails.
  - window closes on draw: top `blue 9`, p1 plays red9, p2 `[green2]`, drawPile `[yellow4]`: p2 draws (unplayable → turn p3), window false, p3 identical red9 fails.
  - Skip: 4P top `blue 7`, p1 `[blue skip, red1]`, p2 `[blue skip(b), green1]`, p3 `[yellow1]`, p4 `[green1]`: p1 plays skip → p2 skipped, current p3, window true; p2 jumps with b → p3 skipped by jumper's Skip, current p4, window true, lastActor p2.
  - Reverse 4P: top `blue 7`, p1 `[blue reverse, red1]`, p2 `[green1]`, p3 `[blue reverse(b), green2]`, p4 `[green3]`: p1 plays reverse → direction -1, current p4; p3 jumps b → direction 1, current p4, lastActor p3. 2P: p1 `[blue reverse(c), red1]`, p2 `[blue reverse(d)]`: p1 plays c → direction -1, current p1 (2P skip), window true; p2 jumps d → direction 1, current p2 (jumper acts again).
  - chain: top `blue 9`, p1 `[red9, green1]`, p2 `[red9]`, p3 `[red9]`, p4 `[blue2]`: p1 plays → p3 jumps → current p4; p2 jumps → current p3, lastActor p2.
  - exclusions: after p1 leads `blue draw2` (no stacking) window false and p3's identical draw2 fails; after Wild (chosenColor green) window false and p3's Wild fails; after Wild Four (challenge off, p1 `[wild4, red1]`, 4 draws) window false and p3's wild4 fails; with 7-0 on, p1 playing red7 (swapTarget p2) → window false and p3's identical red7 fails; with 7-0 off → window true and p3's identical red7 jump succeeds; pending stack (`jumpIn + stackDraw2`, p1 d2, p2 holds red d2 → pending) → window false and `playableCardIds(p3) = []`.
  - win on jump-in: top `blue 9`, p1 `[red9, green1]`, p2 `[yellow1]`, p3 `[red9]`, p4 `[blue2]`: p1 plays red9, p3 jumps its last card → `phase 'matchOver'`, `roundResult {winnerId:'p3', roundPoints: 1+1+2, matchWinnerId:'p3'}`.
  - jump-in to 1 card opens UNO: top `blue 9`, p1 `[red9, green1]`, p2 `[yellow1]`, p3 `[red9(c), blue2]`, p4 `[green5]`, drawPile 2 cards: p1 plays, p3 jumps c → p3 hand 1, `unoWindow {playerId:'p3'}`, p2 catches → p3 hand 3.
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/engine exec vitest run test/jump-in.test.ts` → FAIL.
- [ ] **Step 3: Implement eligibility helper, non-current jump-in legality in `matching.ts`/`reduce.ts`, window updates across all actions, and jump-in resolution (reuse the play helper with `jumpIn = true`).**
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add jump-in house rule"`.

### Task 10: Draw-until-playable house rule

**Files:**
- Modify: `packages/engine/src/matching.ts` (export a normal-play legality helper for a given hand/card, e.g. `isCardPlayableForHand(state, playerId, card)`), `packages/engine/src/reduce.ts`
- Test: `packages/engine/test/draw-until.test.ts`

**Interfaces:**
- When `config.drawUntilPlayable` is true, `drawCard` keeps drawing one card at a time (updating piles/hand/`rngState` via `takeCards` per draw) until either a card playable for the actor's current hand is drawn (normal matching rules, including challenge-off +4 blocking evaluated against the hand at that moment) or both piles hold nothing more. When off, behavior stays single-draw.
- If the last drawn card is playable → `turn = { hasDrawn: true, drawnCardId }`, actor stays current. If drawing ran out (all drawn cards unplayable, or zero cards drawn) → all drawn cards stay in hand, advance to next player, reset `turn`, `jumpInOpen = false`. One `cardsDrawn` event holds every card drawn in that call (omit if none). After drawing, only the drawn card may be played or kept/passed.

- [ ] **Step 1: Write the failing test** — `packages/engine/test/draw-until.test.ts` (top `blue 9`, p2 `[yellow 1]`, config `{drawUntilPlayable:true}` unless noted; `drawPile` top-first order given):
  - p1 `[redSkip]`, drawPile top-first `[green4, yellow9, red2]` → `drawCard`: p1 hand ids `[redSkip.id, green4.id, yellow9.id]`, drawPile `[red2]`, `turn {hasDrawn:true, drawnCardId:yellow9.id}`, current p1, `playableCardIds(p1) = [yellow9]`, event `cardsDrawn`.
  - challenge-off +4 block: config `{drawUntilPlayable:true, challengeWild4:false}`, p1 `[blue2]`, drawPile top-first `[red4, wild4, yellow9]` → draws all three (red4 unplayable, wild4 blocked because p1 holds blue 2 = active color, yellow9 playable), hand `[blue2, red4, wild4, yellow9]`, `turn.drawnCardId = yellow9`.
  - drawn Wild always playable: p1 `[blue2]`, drawPile top-first `[red4, wild]` → stops at wild, `turn.drawnCardId = wild.id`, hand 3.
  - exhaustion: p1 `[redSkip]`, top `blue 9`, `discardUnder [red8]`, drawPile `[green4]` → draws green4 then reshuffles `[red8]` (top blue9 kept) and draws red8; both unplayable → p1 hand `[redSkip, green4, red8]`, current p2, turn reset, drawPile `[]`, discardPile `[blue9]`, no duplicate ids.
  - only drawn card playable / pass keeps cards: p1 `[red7]`, top `red 5`, drawPile `[blue5, green2]` (pops green2 then blue5) → `turn.drawnCardId = blue5`, `playableCardIds(p1) = [blue5]`, playing red7 fails; `passTurn` → current p2 and p1 hand `[red7, green2, blue5]`.
  - switch off: p1 `[redSkip]`, top `blue 9`, drawPile `[yellow9, green4]` (pops green4) → only green4 drawn, hand 2, current p2 (auto-pass), drawPile `[yellow9]`.
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/engine exec vitest run test/draw-until.test.ts` → FAIL.
- [ ] **Step 3: Implement the draw loop and shared legality helper.**
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add draw-until-playable house rule"`.

---

### Task 11: Removing a player mid-round (leave / host removal)

**Files:**
- Create: `packages/engine/src/remove.ts`
- Modify: `packages/engine/src/types.ts` (events `playerRemoved {playerId}`, `roundAborted`), `packages/engine/src/index.ts`
- Test: `packages/engine/test/remove.test.ts`

**Interfaces:**
```ts
export function removePlayer(state: GameState, playerId: string): { state: GameState; events: EngineEvent[] };
```
Pure; unknown `playerId` → cloned unchanged state, `events: []`.
- During `phase === 'playing'`:
  - Remove the player from `players`; shuffle their hand into `drawPile` via `shuffle([...drawPile, ...hand], rngState)` updating `drawPile`/`rngState` (discard untouched); emit `playerRemoved`.
  - Always clear `unoWindow`, `armedUno`, `jumpInOpen`; clear `lastActorId` if it was the removed player.
  - If fewer than 2 players remain → `phase = 'aborted'`, `pending = null`, `turn` reset, `lastActorId = null`, `roundResult = null`, `currentPlayerId = players[0].id`, emit `roundAborted`; return.
  - Else reconcile (removed old index `i` in now-length-`n` array; next after removed in direction: `+1` → `players[i % n]`, `-1` → `players[(i - 1 + n) % n]`):
    - `pending.kind === 'chooseColor'`: removed was chooser → pending becomes `{ kind: 'chooseColor', playerId: next }` and current = next using clockwise seat order (`players[i % n]`); otherwise unchanged.
    - `pending.kind === 'penalty'`: removed was `responderId` → `pending = null`, current = next after removed in direction, reset turn, emit `turnChanged`. Removed was `pending.challenge.sourceId` (responder stays) → `pending = null`, current = `responderId`, reset turn, emit `turnChanged` (responder takes a normal turn; nobody draws). Otherwise pending/current unchanged.
    - `pending === null` and removed was `currentPlayerId` → current = next after removed in direction, reset turn, emit `turnChanged`; else unchanged.
- During `roundOver | matchOver | aborted`: remove player from `players`, delete `roundResult.scores[playerId]` and `roundResult.hands[playerId]` when present, emit `playerRemoved`; phase and winner fields unchanged.

- [ ] **Step 1: Write the failing test** — `packages/engine/test/remove.test.ts`:
  - non-current removal: 3P, p2 hand `[red2, red3]`, drawPile `[green4, green5]`, p1 `/p3` hands, top `blue 7`: `removePlayer(s,'p2')` → players `[p1, p3]`, current p1, discard unchanged, drawPile 4 cards holding the union of old draw pile + p2 hand, events `[{type:'playerRemoved', playerId:'p2'}]`, input still 3 players, `reduce(state,'p2',drawCard)` → `unknown_player`.
  - removing current player: direction -1, current p1, plus `unoWindow {playerId:'p2'}`, `armedUno true`, `jumpInOpen true`, `lastActorId 'p1'`: remove p1 → current `p4`, turn reset, window null, armed false, window flag false, lastActor null.
  - pending penalty responder removed: p1 leads `wild4` chosenColor green (pending responder p2, challenge on), remove p2 → pending null, current p3, p3 hand still 1 (no draw), activeColor green, discard top wild4, event `turnChanged` to p3.
  - pending challenge source removed: p1 leads wild4 chosenColor red, remove p1 → pending null, current p2, p2 hand still 1, activeColor red, phase playing.
  - chooseColor chooser removed: top wild, activeColor null, pending `{chooseColor, p2}`, current p2, 4P → remove p2 → pending `{chooseColor, p3}`, current p3, activeColor null; p3 `chooseColor blue` succeeds.
  - abort: 2P playing, remove p2 → `phase 'aborted'`, players `[p1]`, roundResult null, pending null, event `roundAborted`, further `reduce` → `wrong_phase`.
  - real match conservation: `createMatch` 3P seed 5 → remove `currentPlayerId` → 108 cards, 108 unique ids; second remove of same id → events `[]` and state unchanged.
  - after round end: 3P, p1 `[red7]`, p2 `[blue9]`, p3 `[green2]`, top `red 5`; p1 wins (matchOver, roundPoints 11); remove p3 → phase matchOver, winnerId/matchWinnerId still p1, players `[p1,p2]`, `scores`/`hands` keys `[p1,p2]`, events `playerRemoved`; remove `zz` → events `[]`.
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/engine exec vitest run test/remove.test.ts` → FAIL (`removePlayer` missing).
- [ ] **Step 3: Implement `remove.ts`, export from `index.ts`.**
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add mid-round player removal"`.

---

### Task 12: Personalized game view and public event sanitization

**Files:**
- Create: `packages/engine/src/view.ts`
- Modify: `packages/engine/src/types.ts` (`PlayerGameView`, `PublicEvent`), `packages/engine/src/index.ts`
- Test: `packages/engine/test/view.test.ts`

**Interfaces:**
- Add to `types.ts`:
  ```ts
  export interface PlayerGameView {
    phase: GameState['phase']; round: number; dealerId: string; currentPlayerId: string; direction: 1 | -1;
    activeColor: Color | null; topCard: Card | null; drawPileCount: number; discardCount: number;
    players: { id: string; name: string; cardCount: number; score: number }[];
    you: { id: string; hand: Card[]; playableCardIds: string[]; stackableCardIds: string[];
      canDraw: boolean; canPass: boolean; canArmUno: boolean; canCallUnoNow: boolean; canCatchUno: boolean;
      canAcceptPenalty: boolean; canChallenge: boolean; drawnCardId: string | null };
    pending: null | { kind: 'chooseColor'; playerId: string }
      | { kind: 'penalty'; responderId: string; count: number; topKind: 'draw2' | 'wild4'; challengeable: boolean; youAreResponder: boolean };
    unoWindow: { playerId: string } | null; jumpInOpen: boolean; roundResult: RoundResult | null;
  }
  export type PublicEvent =
    | Exclude<EngineEvent, { type: 'cardsDrawn' } | { type: 'challengeResolved' }>
    | { type: 'cardsDrawn'; playerId: string; count: number; cards?: Card[] }
    | { type: 'challengeResolved'; challengerId: string; sourceId: string; guilty: boolean; drawn: number; revealedHand?: Card[] };
  ```
- `src/view.ts` (exported from `index.ts`):
  ```ts
  export function toPlayerView(state: GameState, viewerId: string): PlayerGameView;
  export function toPublicEvents(viewerId: string, events: readonly EngineEvent[]): PublicEvent[];
  ```
- Hints (all empty/false when `phase !== 'playing'` or viewer not seated): `playableCardIds`/`stackableCardIds` from the matching helpers; `drawnCardId = turn.drawnCardId` only if viewer is current with `turn.hasDrawn`; `canDraw` = seated & playing & viewer===current & `pending===null` & `!turn.hasDrawn`; `canPass` = same but `turn.hasDrawn`; `canArmUno` = `config.callUno && canDraw && hand.length===2 && !armedUno`; `canCallUnoNow` = `config.callUno && unoWindow?.playerId === viewerId`; `canCatchUno` = `config.callUno && seated && unoWindow !== null && unoWindow.playerId !== viewerId`; `canAcceptPenalty` = seated & playing & pending penalty & responder === viewer; `canChallenge` = `canAcceptPenalty && pending.challenge !== undefined`.
- Privacy: `players[]` only `{id, name, cardCount, score}`; `topCard` = top discard only; `drawPileCount`/`discardCount` only; pending penalty excludes `challenge.sourceId`/`guilty` (only `challengeable` + `youAreResponder`); `you.hand` only viewer's cards; `roundResult` passed through (public after round end). Unknown viewer → `you.id = viewerId`, empty hand/ids, all flags false, no throw. Return fresh copies (mutating view never affects state).
- `toPublicEvents`: `cardsDrawn` → `{type, playerId, count: cards.length}` plus `cards` only when `viewerId === playerId`; `challengeResolved` → `{type, challengerId, sourceId, guilty, drawn}` plus `revealedHand` only when `viewerId === challengerId`; all other events cloned as-is. Inputs never mutated.

- [ ] **Step 1: Write the failing test** — `packages/engine/test/view.test.ts`:
  - privacy: p1 `[red7, red2]`, p2 `[blue1, wild4]`, p3 `[green9]`, drawPile `[yellow3, yellow4]`, top `red5`: view for p1 has p1 hand, `topCard = top`, `drawPileCount 2`, `discardCount 1`; JSON contains none of p2/p3/draw card ids; `Object.keys(view.players[1]).sort()` = `['cardCount','id','name','score']`; `view.players[1]` has no `hand`.
  - no challenge leaks / fresh copies: p1 `[wild4, blue2]` leads chosen red (guilty true), view for p2: `pending` = `{kind:'penalty', responderId:'p2', count:4, topKind:'wild4', challengeable:true, youAreResponder:true}`; JSON lacks `guilty` and `sourceId`; pushing a card into `view.you.hand` leaves `state.players[1].hand` length 1.
  - unseated viewer `'ghost'`: `view.you` id ghost, hand `[]`, ids `[]`, all flags false, `drawnCardId null`; players still 3.
  - hints normal turn: p1 `[red7, red2]`, p2 `[yellow1]`, top `red 5` → p1 `playableCardIds` both, `canDraw true`, `canPass false`, `canArmUno true`, `drawnCardId null`; p2 flags false, playable `[]`.
  - hints post-draw: p1 `[red7]`, top `red 5`, drawPile `[yellow5]` → after `drawCard`: `canDraw false`, `canPass true`, `canArmUno false`, `drawnCardId yellow5.id`, `playableCardIds [yellow5.id]`.
  - hints pending penalty: config `stackDraw4`, p1 `[wild4, blue2]`, p2 `[wild4b, red1]`, p3 `[yellow9]`, top `blue 7`; p1 leads chosen red: p2 view `canAcceptPenalty true`, `canChallenge true`, `canDraw/canPass/canArmUno false`, `stackableCardIds = [wild4b]`, `playableCardIds = [wild4b]`, pending `{challengeable:true, youAreResponder:true}`; p3 view `canAcceptPenalty false`, `canChallenge false`, pending `{challengeable:true, youAreResponder:false}`.
  - UNO + jump-in hints: config `jumpIn`, p1 `[red9, green1]`, p2 `[yellow1]`, p3 `[red9]`, top `blue 9`, drawPile 2 cards; p1 plays red9 → p1 `canCallUnoNow true`; p2 `canCatchUno true`, `canCallUnoNow false`, `jumpInOpen true`; p3 `playableCardIds = [p3 red9 id]`, `canCatchUno true`; p1 `canCatchUno false`.
  - roundResult only after round end: p1 `[red7]`, p2 `[blue9, wild]`, top `red 5` → before null; after winning: `phase 'matchOver'`, `roundResult.hands.p2` length 2.
  - events: events `[cardsDrawn p1 [a,b], challengeResolved challenger p2 source p1 guilty true drawn 4 revealedHand [reveal], turnChanged p2]`: for p1 → first has `{type, playerId:'p1', count:2, cards:[a,b]}`, second lacks `revealedHand` but keeps `guilty:true, drawn:4`; for p2 → first is `{type:'cardsDrawn', playerId:'p1', count:2}` with no `cards` property, second equals `{..., revealedHand:[reveal]}`; third cloned; input events deep-equal snapshot.
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/engine exec vitest run test/view.test.ts` → FAIL.
- [ ] **Step 3: Implement `view.ts` and exports.**
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add player views and event sanitization"`.

---

### Task 13: Deterministic auto-play

**Files:**
- Create: `packages/engine/src/autoplay.ts`
- Modify: `packages/engine/src/index.ts`
- Test: `packages/engine/test/autoplay.test.ts`

**Interfaces:**
```ts
export function mostCommonColor(cards: readonly Card[]): Color; // ignores color null; ties red > yellow > green > blue; empty → 'red'
export function autoPlayActions(state: GameState): Action[]; // full action sequence for state.currentPlayerId's current decision
```
- The caller applies every returned action with the actor id captured as `state.currentPlayerId` **before** the first action (a trailing `callUno` is still performed by that actor even after the turn pointer moved). Returns `[]` when `phase !== 'playing'`.
- Policy:
  - `pending.kind === 'chooseColor'` → `[{ type: 'chooseColor', color: mostCommonColor(hand) }]`.
  - `pending.kind === 'penalty'` → `[{ type: 'acceptPenalty' }]` always (never stacks, never challenges).
  - `turn.hasDrawn` → if the drawn card is in `playableCardIds(state, actorId)` play it per the playCard rules below; otherwise `[{ type: 'passTurn' }]`.
  - Otherwise pick the playable card of `playableCardIds(state, actorId)` with lowest rank: number cards by ascending value → Skip → Reverse → Draw Two → Wild → Wild Four; ties by hand index. If none → `[{ type: 'drawCard' }]`.
  - `playCard` construction: `chosenColor = mostCommonColor(hand without the chosen card)` for Wild/Wild Four; for a number 7 with `config.sevenZero`, `swapTargetId` = opponent with fewest cards, ties broken by walking `playerAfter` from the actor in the current direction (includes the sole opponent in 2P).
  - Append `{ type: 'callUno' }` after the `playCard` only when `config.callUno`, the card is NOT a number 7/0 under `sevenZero`, and `actor.hand.length - 1 === 1`.

- [ ] **Step 1: Write the failing test** — `packages/engine/test/autoplay.test.ts`:
  - `mostCommonColor`: `[]` → `'red'`; all wilds → `'red'`; `[blue, red]` → `'red'`; `[blue, blue, green]` → `'blue'`; `[wild, green, green]` → `'green'`; `[green, yellow]` → `'yellow'`.
  - chooseColor: top wild, pending chooseColor p1, p1 `[blue, blue, red]` → `[{type:'chooseColor', color:'blue'}]`; applying (actor p1) sets activeColor blue, pending null.
  - penalty accept: p1 leads wild4 chosen red with config `stackDraw4`, p2 holds wild4b + challenge available → `autoPlayActions` = `[{type:'acceptPenalty'}]`; applying draws 4 (p2 hand 5) and moves to p3.
  - number preference: p1 `[wild, redSkip, red5, red2, blue9]`, top `red 9` → `[{type:'playCard', cardId: red2.id}]`.
  - action order: top `blue 7`; `[blue d2, blue rev, blue skip]` → skip; `[blue d2, blue rev]` → reverse; `[blue d2]` → draw2.
  - wild preference/color: p1 `[wild4, wild, red3, red5, green2]`, top `blue 7` → `[{type:'playCard', cardId: wild.id, chosenColor:'red'}]` (length 1). With config challengeWild4 false, p1 `[wild4, red3]`, top `blue 7` → `[{type:'playCard', cardId: wild4.id, chosenColor:'red'}]`.
  - no playable → `[{type:'drawCard'}]`; applying draws unplayable card and passes to p2.
  - UNO append: p1 `[red7, blue9]`, p2 `[yellow1]`, top `blue 7` → `[{type:'playCard', cardId: red7.id}, {type:'callUno'}]`; applying both with actor p1 succeeds: after play window `{playerId:'p1'}`, after call window null, current p2. With `callUno:false` → only the playCard.
  - 7-0: config `sevenZero`, 4P, p1 `[red7, green2]`, p2 two cards, p3 `[yellow1]`, p4 two cards, top `red 5` → `[{type:'playCard', cardId: red7.id, swapTargetId:'p3'}]` only (no callUno). 2P p1 `[red7, green2]`, p2 `[yellow1]` → `swapTargetId:'p2'`.
  - post-draw: p1 `[blue9]`, top `blue 7`, drawPile `[green7]`; reduce `drawCard` by p1 (voluntary) → drawn green7; `autoPlayActions` = `[{type:'playCard', cardId: green7.id}, {type:'callUno'}]`; applying with actor p1 ends with current p2, p1 hand 1, window null. Fallback: makeTable p1 `[red7, green2]`, top `red 5`, `turn {hasDrawn:true, drawnCardId: green2}` → `[{type:'passTurn'}]`. `phase 'matchOver'` → `[]`.
- [ ] **Step 2: Run test to verify it fails** — `pnpm --filter @uno/engine exec vitest run test/autoplay.test.ts` → FAIL.
- [ ] **Step 3: Implement `autoplay.ts` and export both functions** (use `playableCardIds`/legality helpers so the policy never proposes an illegal card; never mutate `state`).
- [ ] **Step 4: Run tests to verify they pass** — full engine tests + typecheck → PASS.
- [ ] **Step 5: Commit** — `git add packages/engine && git commit -m "[FEAT] Add deterministic auto-play policy"`.

---

### Task 14: Seeded full-match simulation, invariants, and replay safety

**Files:**
- Test: `packages/engine/test/simulation.test.ts`
- Engine fixes as needed (each committed separately as `[FIX] ...`)

**Interfaces:**
- Consumes all exports. This suite is the engine's safety net: random legal games across every toggle combination must conserve 108 cards, never leak hidden info through views, terminate at a match winner, and reject replayed actions without side effects.

- [ ] **Step 1: Write the simulation and replay tests** — `packages/engine/test/simulation.test.ts`:
  - Configs: `official {}`; `stacking {stackDraw2, stackDraw4, stackDraw4OnDraw2, stackDraw2OnDraw4}`; `all house rules` (all stacking + `sevenZero`, `jumpIn`, `drawUntilPlayable`); `no challenge/uno {challengeWild4:false, callUno:false}`; `to500 house {matchMode:'to500', stackDraw2:true, stackDraw4OnDraw2:true, sevenZero:true, jumpIn:true, drawUntilPlayable:true}`. Run each with 2, 3, and 4 players and seeds `[1, 2, 3]`.
  - `simulate(seed, overrides, n)`: `createMatch` → loop: check invariants; if `roundOver` → `startNextRound(state, roundSeed++)`; if `playing` → `actorId = state.currentPlayerId`, `actions = autoPlayActions(state)` (non-empty), apply every action via `reduce(state, actorId, action)` asserting ok, advance; cap 40,000 steps; every 25 steps also run the leak check; end at `matchOver` (never `aborted`).
  - Invariants on every checked state: 108 cards across hands + drawPile + discardPile with 108 unique ids; while playing: discard non-empty, current/responder/UNO-window players exist in `players`, `players.length >= 2`, `activeColor` non-null unless `pending.kind === 'chooseColor'`; `roundOver` → `roundResult.matchWinnerId` undefined; `matchOver` → defined. Final: `matchOver`, `roundResult.matchWinnerId` defined and present in `players`; for `to500` the winner's score is `>= 500`.
  - Leak check: while playing, for every player `JSON.stringify(toPlayerView(state, viewer.id))` contains none of the other players' hand card ids nor any drawPile card id.
  - Determinism: `simulate(11, {stackDraw2:true, jumpIn:true, sevenZero:true}, 3)` twice → `toEqual`.
  - Replays: (a) double `playCard` of the same card after a successful `red7` play → second `ok:false`, state equals snapshot; (b) `catchUno` twice after an unarmed play to 1 (3P) → second and third calls `ok:false`, state equals snapshot after first catch; (c) after a playable `drawCard` (p1 `[redSkip, blue9]`, drawPile `[yellow7]`, top `blue 7`), replaying `drawCard` fails and state unchanged, and `ghost` actor for `drawCard`/`callUno`/`catchUno` → `{ok:false, error:{code:'unknown_player'}}` with state unchanged.
- [ ] **Step 2: Run the simulation tests** — `pnpm --filter @uno/engine exec vitest run test/simulation.test.ts` → PASS on a correct engine. Any failure is a real engine bug: fix the engine code (never weaken an invariant), add a focused regression test in the owning test file, and commit the fix separately as `[FIX] ...` before continuing.
- [ ] **Step 3: Run the full engine suite and typecheck** — `pnpm --filter @uno/engine test && pnpm --filter @uno/engine typecheck` → every file passes, tsc exits 0.
- [ ] **Step 4: Verify public exports and spec coverage** — `src/index.ts` exports types (`Color`, `CardKind`, `Card`, `MatchMode`, `RulesConfig`, `Player`, `TurnState`, `Pending`, `RoundResult`, `GameState`, `EngineEvent`, `Action`, `ErrorCode`, `EngineError`, `ReduceResult`, `PlayerGameView`, `PublicEvent`, `CreateMatchInput`, `DealRoundInput`, `Piles`) and functions (`OFFICIAL_RULES`, `makeConfig`, `createDeck`, `cardPoints`, `nextRandom`, `shuffle`, `takeCards`, `playerAfter`, `createMatch`, `dealRound`, `startNextRound`, `playableCardIds`, `stackableCardIds`, `reduce`, `removePlayer`, `toPlayerView`, `toPublicEvents`, `autoPlayActions`, `mostCommonColor`). Map spec §6 to tests: deck/setup → `deck`, `setup`; turn/core → `reduce-core`; effects/challenge → `action-cards`, `challenge`; stacking → `stacking`; UNO → `uno`; 7-0 → `seven-zero`; jump-in → `jump-in`; draw-until → `draw-until`; scoring/500 → `scoring`; removal → `remove`; views/privacy → `view`, `simulation`; auto-play → `autoplay`. If a bug fix changed behavior the design doc states, update the design doc in the same commit.
- [ ] **Step 5: Commit** — `git add packages/engine docs/superpowers/specs && git commit -m "[TEST] Add seeded match simulation and invariants"`.

---

## Done criteria for sub-project 1

- `pnpm --filter @uno/engine test` passes for all 17 test files (deck, rng, piles, setup, reduce-core, scoring, action-cards, challenge, stacking, uno, seven-zero, jump-in, draw-until, remove, view, autoplay, simulation).
- `pnpm --filter @uno/engine typecheck` exits 0; `packages/engine/package.json` has no runtime dependencies.
- All public exports listed in Task 14 Step 4 exist and are typed.
- Work is on a feature branch (e.g. `feat/engine`) with semantic commits per task; design doc unchanged unless a behavior fix updated it.
- Next: Sub-project 2 (`packages/protocol` + `apps/server`: Worker, RoomDO, WebSockets, presence, alarms, integration tests) gets its own plan built on these exports.

