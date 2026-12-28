import type {
  Card,
  PlayerGameView,
  RoomPlayerInfo,
  RoomView,
} from '@uno/protocol';

import { OFFICIAL_RULES } from '@/game/rules';
import { localTurnKey, turnDemandKey } from '@/game/turn';

const topRed5: Card = {
  id: 'top-red-5',
  kind: 'number',
  color: 'red',
  value: 5,
};
const red7: Card = { id: 'red7', kind: 'number', color: 'red', value: 7 };

function seat(
  id: string,
  name: string,
  overrides: Partial<RoomPlayerInfo> = {},
): RoomPlayerInfo {
  return {
    id,
    name,
    isHost: false,
    online: true,
    cardCount: 5,
    score: 0,
    walletPoints: 0,
    ...overrides,
  };
}

type YouView = PlayerGameView['you'];

function makeYou(overrides: Partial<YouView> = {}): YouView {
  return {
    id: 'p1',
    hand: [red7],
    playableCardIds: ['red7'],
    stackableCardIds: [],
    canDraw: true,
    canPass: false,
    canArmUno: false,
    canCallUnoNow: false,
    canCatchUno: false,
    canAcceptPenalty: false,
    canChallenge: false,
    drawnCardId: null,
    ...overrides,
  };
}

function makeGame(
  overrides: Partial<PlayerGameView> = {},
): PlayerGameView {
  return {
    phase: 'playing',
    round: 1,
    dealerId: 'p1',
    currentPlayerId: 'p1',
    direction: 1,
    activeColor: 'red',
    topCard: topRed5,
    drawPileCount: 80,
    discardCount: 1,
    players: [
      { id: 'p1', name: 'You', cardCount: 1, score: 0 },
      { id: 'p2', name: 'Aya', cardCount: 4, score: 0 },
    ],
    you: makeYou(),
    pending: null,
    unoWindow: null,
    jumpInOpen: false,
    roundResult: null,
    ...overrides,
  };
}

function makeView(
  gameOverrides: Partial<PlayerGameView> = {},
  viewOverrides: Partial<RoomView> = {},
): RoomView {
  return {
    code: 'K7M2QX',
    phase: 'playing',
    hostId: 'p1',
    settings: { ...OFFICIAL_RULES },
    players: [
      seat('p1', 'You', { isHost: true }),
      seat('p2', 'Aya'),
    ],
    you: { id: 'p1', name: 'You', isHost: true },
    game: makeGame(gameOverrides),
    offlineWaitInMs: null,
    ...viewOverrides,
  };
}

function opponentTurnView(
  gameOverrides: Partial<PlayerGameView> = {},
): RoomView {
  return makeView({
    currentPlayerId: 'p2',
    you: makeYou({ canDraw: false }),
    ...gameOverrides,
  });
}

describe('localTurnKey', () => {
  it('returns null without a view or an active playing game', () => {
    expect(localTurnKey(null)).toBeNull();
    expect(localTurnKey(makeView({}, { game: null, phase: 'lobby' }))).toBeNull();
    expect(
      localTurnKey(makeView({ phase: 'roundOver' }, { phase: 'roundOver' })),
    ).toBeNull();
    expect(
      localTurnKey(makeView({ phase: 'matchOver' }, { phase: 'matchOver' })),
    ).toBeNull();
    expect(
      localTurnKey(makeView({ phase: 'aborted' }, { phase: 'lobby' })),
    ).toBeNull();
  });

  it('returns null when an opponent is the actor or pending decision-maker', () => {
    expect(localTurnKey(opponentTurnView())).toBeNull();
    expect(
      localTurnKey(
        opponentTurnView({
          pending: { kind: 'chooseColor', playerId: 'p2' },
        }),
      ),
    ).toBeNull();
    expect(
      localTurnKey(
        opponentTurnView({
          pending: {
            kind: 'penalty',
            responderId: 'p2',
            count: 4,
            topKind: 'wild4',
            challengeable: false,
            youAreResponder: false,
          },
        }),
      ),
    ).toBeNull();
  });

  it('returns a key when the local player is the current actor', () => {
    expect(localTurnKey(makeView())).not.toBeNull();
  });

  it('returns a key when the local player must choose a color', () => {
    const view = makeView({
      currentPlayerId: 'p2',
      pending: { kind: 'chooseColor', playerId: 'p1' },
      you: makeYou({
        canDraw: false,
        canCallUnoNow: false,
      }),
    });
    expect(localTurnKey(view)).not.toBeNull();
  });

  it('returns a key when the local player must respond to a penalty', () => {
    const view = makeView({
      currentPlayerId: 'p2',
      pending: {
        kind: 'penalty',
        responderId: 'p1',
        count: 4,
        topKind: 'wild4',
        challengeable: true,
        youAreResponder: true,
      },
      you: makeYou({
        canDraw: false,
        canAcceptPenalty: true,
        canChallenge: true,
      }),
    });
    expect(localTurnKey(view)).not.toBeNull();
  });

  it('returns a key during the local late call-UNO window', () => {
    const view = opponentTurnView({
      you: makeYou({ canDraw: false, canCallUnoNow: true }),
    });
    expect(localTurnKey(view)).not.toBeNull();
  });

  it('is stable across repeated identical frames', () => {
    const view = makeView();
    const cloned = makeView();
    expect(localTurnKey(cloned)).toBe(localTurnKey(view));
    expect(localTurnKey(makeView())).toBe(localTurnKey(view));
  });

  it('ignores unrelated metadata such as offline timer or wallet balances', () => {
    const view = makeView();
    const updated = makeView(
      {},
      {
        offlineWaitInMs: 5_000,
        players: [
          seat('p1', 'You', { isHost: true, walletPoints: 400 }),
          seat('p2', 'Aya', { walletPoints: 250 }),
        ],
      },
    );
    expect(localTurnKey(updated)).toBe(localTurnKey(view));
  });

  it('changes when the room or round changes', () => {
    const base = localTurnKey(makeView());
    expect(localTurnKey(makeView({}, { code: 'ABCDEF' }))).not.toBe(base);
    expect(localTurnKey(makeView({ round: 2 }))).not.toBe(base);
  });

  it('changes when the pending decision changes', () => {
    const normal = localTurnKey(makeView());
    const chooseColor = localTurnKey(
      makeView({
        pending: { kind: 'chooseColor', playerId: 'p1' },
      }),
    );
    expect(chooseColor).not.toBe(normal);
    expect(chooseColor).not.toBeNull();

    const penalty2 = localTurnKey(
      makeView({
        pending: {
          kind: 'penalty',
          responderId: 'p1',
          count: 2,
          topKind: 'draw2',
          challengeable: false,
          youAreResponder: true,
        },
        you: makeYou({ canDraw: false, canAcceptPenalty: true }),
      }),
    );
    const penalty4 = localTurnKey(
      makeView({
        pending: {
          kind: 'penalty',
          responderId: 'p1',
          count: 4,
          topKind: 'wild4',
          challengeable: false,
          youAreResponder: true,
        },
        you: makeYou({ canDraw: false, canAcceptPenalty: true }),
      }),
    );
    expect(penalty2).not.toBe(normal);
    expect(penalty2).not.toBe(chooseColor);
    expect(penalty4).not.toBe(penalty2);
  });

  it('changes when local decision flags change', () => {
    const base = makeView();
    const baseKey = localTurnKey(base);
    expect(baseKey).not.toBeNull();

    const variants: RoomView[] = [
      makeView({ you: makeYou({ canDraw: false }) }),
      makeView({ you: makeYou({ canPass: true }) }),
      makeView({ you: makeYou({ canAcceptPenalty: true }) }),
      makeView({ you: makeYou({ canChallenge: true }) }),
      makeView({ you: makeYou({ canCallUnoNow: true }) }),
      makeView({ you: makeYou({ drawnCardId: 'red7' }) }),
    ];
    for (const variant of variants) {
      const key = localTurnKey(variant);
      expect(key).not.toBeNull();
      expect(key).not.toBe(baseKey);
    }
  });

  it('changes when the current actor changes during a late call-UNO window', () => {
    const first = opponentTurnView({
      currentPlayerId: 'p2',
      you: makeYou({ canDraw: false, canCallUnoNow: true }),
    });
    const second = opponentTurnView({
      currentPlayerId: 'p3',
      players: [
        { id: 'p1', name: 'You', cardCount: 1, score: 0 },
        { id: 'p2', name: 'Aya', cardCount: 4, score: 0 },
        { id: 'p3', name: 'Sam', cardCount: 4, score: 0 },
      ],
      you: makeYou({ canDraw: false, canCallUnoNow: true }),
    });
    expect(localTurnKey(first)).not.toBeNull();
    expect(localTurnKey(second)).not.toBeNull();
    expect(localTurnKey(first)).not.toBe(localTurnKey(second));
  });
});

describe('turnDemandKey', () => {
  it('returns null without a view or an active playing game', () => {
    expect(turnDemandKey(null)).toBeNull();
    expect(turnDemandKey(makeView({}, { game: null, phase: 'lobby' }))).toBeNull();
    expect(
      turnDemandKey(makeView({ phase: 'roundOver' }, { phase: 'roundOver' })),
    ).toBeNull();
    expect(
      turnDemandKey(makeView({ phase: 'matchOver' }, { phase: 'matchOver' })),
    ).toBeNull();
    expect(
      turnDemandKey(makeView({ phase: 'aborted' }, { phase: 'lobby' })),
    ).toBeNull();
  });

  it('returns null when an opponent is the actor or pending decision-maker', () => {
    expect(turnDemandKey(opponentTurnView())).toBeNull();
    expect(
      turnDemandKey(
        opponentTurnView({
          pending: { kind: 'chooseColor', playerId: 'p2' },
        }),
      ),
    ).toBeNull();
    expect(
      turnDemandKey(
        opponentTurnView({
          pending: {
            kind: 'penalty',
            responderId: 'p2',
            count: 4,
            topKind: 'wild4',
            challengeable: false,
            youAreResponder: false,
          },
        }),
      ),
    ).toBeNull();
  });

  it('returns a key for each kind of local demand', () => {
    expect(turnDemandKey(makeView())).not.toBeNull();
    expect(
      turnDemandKey(
        makeView({
          currentPlayerId: 'p2',
          pending: { kind: 'chooseColor', playerId: 'p1' },
          you: makeYou({ canDraw: false, canCallUnoNow: false }),
        }),
      ),
    ).not.toBeNull();
    expect(
      turnDemandKey(
        makeView({
          currentPlayerId: 'p2',
          pending: {
            kind: 'penalty',
            responderId: 'p1',
            count: 4,
            topKind: 'wild4',
            challengeable: true,
            youAreResponder: true,
          },
          you: makeYou({
            canDraw: false,
            canAcceptPenalty: true,
            canChallenge: true,
          }),
        }),
      ),
    ).not.toBeNull();
    expect(
      turnDemandKey(
        opponentTurnView({
          you: makeYou({ canDraw: false, canCallUnoNow: true }),
        }),
      ),
    ).not.toBeNull();
  });

  it('is stable across in-turn action flag changes for the same demand', () => {
    const base = makeView();
    const baseKey = turnDemandKey(base);
    expect(baseKey).not.toBeNull();

    const variants: RoomView[] = [
      makeView({ you: makeYou({ canDraw: false }) }),
      makeView({ you: makeYou({ canPass: true }) }),
      makeView({ you: makeYou({ canAcceptPenalty: true }) }),
      makeView({ you: makeYou({ canChallenge: true }) }),
      makeView({ you: makeYou({ drawnCardId: 'red7' }) }),
      makeView({
        you: makeYou({
          canDraw: false,
          canPass: true,
          drawnCardId: 'red7',
          playableCardIds: ['red7'],
        }),
      }),
    ];
    for (const variant of variants) {
      expect(turnDemandKey(variant)).toBe(baseKey);
    }

    const lateBase = opponentTurnView({
      you: makeYou({ canDraw: false, canCallUnoNow: true }),
    });
    const lateVariant = opponentTurnView({
      you: makeYou({
        canDraw: false,
        canPass: true,
        canAcceptPenalty: true,
        canChallenge: true,
        canCallUnoNow: true,
        drawnCardId: 'red7',
      }),
    });
    expect(turnDemandKey(lateVariant)).toBe(turnDemandKey(lateBase));
  });

  it('changes when the room, round, actor, pending decision, or UNO window changes', () => {
    const base = turnDemandKey(makeView());
    expect(turnDemandKey(makeView({}, { code: 'ABCDEF' }))).not.toBe(base);
    expect(turnDemandKey(makeView({ round: 2 }))).not.toBe(base);
    expect(
      turnDemandKey(
        makeView({
          currentPlayerId: 'p2',
          pending: { kind: 'chooseColor', playerId: 'p1' },
          you: makeYou({ canDraw: false }),
        }),
      ),
    ).not.toBe(base);
    expect(
      turnDemandKey(makeView({ you: makeYou({ canCallUnoNow: true }) })),
    ).not.toBe(base);

    const chooseColor = turnDemandKey(
      makeView({
        pending: { kind: 'chooseColor', playerId: 'p1' },
      }),
    );
    const penalty = turnDemandKey(
      makeView({
        pending: {
          kind: 'penalty',
          responderId: 'p1',
          count: 2,
          topKind: 'draw2',
          challengeable: false,
          youAreResponder: true,
        },
        you: makeYou({ canDraw: false, canAcceptPenalty: true }),
      }),
    );
    expect(chooseColor).not.toBe(base);
    expect(penalty).not.toBeNull();
    expect(penalty).not.toBe(chooseColor);
  });

  it('clears when the turn moves away and is a new demand when it returns', () => {
    const own = turnDemandKey(makeView());
    expect(own).not.toBeNull();
    expect(turnDemandKey(opponentTurnView())).toBeNull();
    const returned = turnDemandKey(makeView());
    expect(returned).toBe(own);
    expect(returned).not.toBeNull();
  });
});
