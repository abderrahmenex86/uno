import type {
  Card,
  PlayerGameView,
  RoomPlayerInfo,
  RoomView,
} from '@uno/protocol';

import { summarizeResult } from '@/game/results';
import { OFFICIAL_RULES } from '@/game/rules';

const red5: Card = { id: 'red5', kind: 'number', color: 'red', value: 5 };
const wild: Card = { id: 'wild1', kind: 'wild', color: null, value: null };
const blueSkip: Card = {
  id: 'blueSkip',
  kind: 'skip',
  color: 'blue',
  value: null,
};

function player(
  id: string,
  name: string,
  overrides: Partial<RoomPlayerInfo> = {},
): RoomPlayerInfo {
  return {
    id,
    name,
    isHost: false,
    online: true,
    cardCount: 0,
    score: 0,
    ...overrides,
  };
}

function makeGame(
  overrides: Partial<PlayerGameView> = {},
): PlayerGameView {
  return {
    phase: 'roundOver',
    round: 1,
    dealerId: 'a',
    currentPlayerId: 'a',
    direction: 1,
    activeColor: 'red',
    topCard: red5,
    drawPileCount: 80,
    discardCount: 1,
    players: [
      { id: 'a', name: 'A', cardCount: 0, score: 0 },
      { id: 'b', name: 'B', cardCount: 2, score: 0 },
    ],
    you: {
      id: 'a',
      hand: [],
      playableCardIds: [],
      stackableCardIds: [],
      canDraw: false,
      canPass: false,
      canArmUno: false,
      canCallUnoNow: false,
      canCatchUno: false,
      canAcceptPenalty: false,
      canChallenge: false,
      drawnCardId: null,
    },
    pending: null,
    unoWindow: null,
    jumpInOpen: false,
    roundResult: {
      round: 1,
      winnerId: 'a',
      roundPoints: 55,
      scores: { a: 55, b: 0 },
      hands: { a: [], b: [red5, wild] },
    },
    ...overrides,
  };
}

function makeView(overrides: Partial<RoomView> = {}): RoomView {
  const players = overrides.players ?? [
    player('a', 'A', { isHost: true }),
    player('b', 'B', { cardCount: 2 }),
  ];
  const game = overrides.game === undefined ? makeGame() : overrides.game;
  return {
    code: 'K7M2QX',
    phase: 'roundOver',
    hostId: 'a',
    settings: { ...OFFICIAL_RULES },
    players,
    you: { id: 'a', name: 'A', isHost: true },
    game,
    autoPlayInMs: null,
    ...overrides,
  };
}

describe('summarizeResult', () => {
  it('summarizes a single-round result in player order with points and totals', () => {
    const summary = summarizeResult(makeView());

    expect(summary).not.toBeNull();
    expect(summary).toEqual({
      winnerId: 'a',
      winnerName: 'A',
      roundPoints: 55,
      isSingleRound: true,
      matchWinnerId: null,
      rows: [
        {
          playerId: 'a',
          name: 'A',
          isWinner: true,
          remainingCards: [],
          handPoints: 0,
          totalScore: 55,
        },
        {
          playerId: 'b',
          name: 'B',
          isWinner: false,
          remainingCards: [red5, wild],
          handPoints: 55,
          totalScore: 0,
        },
      ],
    });
  });

  it('values skip/reverse/draw2 cards at 20 points', () => {
    const view = makeView({
      game: makeGame({
        roundResult: {
          round: 1,
          winnerId: 'a',
          roundPoints: 20,
          scores: { a: 20, b: 0 },
          hands: { a: [], b: [blueSkip] },
        },
      }),
    });

    const summary = summarizeResult(view);
    expect(summary?.rows[1]?.handPoints).toBe(20);
  });

  it('carries cumulative totals and the match winner for First to 500', () => {
    const view = makeView({
      phase: 'matchOver',
      settings: { ...OFFICIAL_RULES, matchMode: 'to500' },
      game: makeGame({
        phase: 'matchOver',
        roundResult: {
          round: 4,
          winnerId: 'a',
          roundPoints: 55,
          scores: { a: 510, b: 120 },
          hands: { a: [], b: [red5] },
          matchWinnerId: 'a',
        },
      }),
    });

    const summary = summarizeResult(view);
    expect(summary).not.toBeNull();
    expect(summary?.isSingleRound).toBe(false);
    expect(summary?.matchWinnerId).toBe('a');
    expect(summary?.rows.map((row) => row.totalScore)).toEqual([510, 120]);
    expect(summary?.rows.map((row) => row.handPoints)).toEqual([0, 5]);
    expect(summary?.rows.map((row) => row.isWinner)).toEqual([true, false]);
  });

  it('preserves the seated players order from the room view', () => {
    const view = makeView({
      players: [
        player('b', 'B', { cardCount: 2 }),
        player('a', 'A', { isHost: true }),
      ],
    });

    const summary = summarizeResult(view);
    expect(summary?.rows.map((row) => row.playerId)).toEqual(['b', 'a']);
  });

  it('falls back to Player, empty hands and zero scores when data is missing', () => {
    const view = makeView({
      players: [player('x', 'X')],
      game: makeGame({
        roundResult: {
          round: 1,
          winnerId: 'ghost',
          roundPoints: 0,
          scores: {},
          hands: {},
        },
      }),
    });

    const summary = summarizeResult(view);
    expect(summary?.winnerName).toBe('Player');
    expect(summary?.rows[0]).toMatchObject({
      playerId: 'x',
      isWinner: false,
      remainingCards: [],
      handPoints: 0,
      totalScore: 0,
    });
  });

  it('returns null when there is no round result or no game', () => {
    expect(
      summarizeResult(
        makeView({ game: makeGame({ roundResult: null }) }),
      ),
    ).toBeNull();
    expect(summarizeResult(makeView({ game: null }))).toBeNull();
  });
});
