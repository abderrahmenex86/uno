import type {
  Card,
  PlayerGameView,
  RoomPlayerInfo,
  RoomView,
} from '@uno/protocol';

import {
  derivePenaltyBanner,
  derivePrompt,
  deriveSeatSlots,
  deriveUnoButton,
  reconnectPrompt,
  shouldShowReconnectScrim,
} from '@/game/derive';
import { OFFICIAL_RULES } from '@/game/rules';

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
    ...overrides,
  };
}

type YouView = PlayerGameView['you'];

function you(overrides: Partial<YouView> = {}): YouView {
  return {
    id: 'p1',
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
    ...overrides,
  };
}

function game(overrides: Partial<PlayerGameView> = {}): PlayerGameView {
  return {
    phase: 'playing',
    round: 1,
    dealerId: 'p1',
    currentPlayerId: 'p1',
    direction: 1,
    activeColor: 'red',
    topCard: { id: 'top-red-5', kind: 'number', color: 'red', value: 5 },
    drawPileCount: 80,
    discardCount: 1,
    players: [
      { id: 'p1', name: 'You', cardCount: 5, score: 0 },
      { id: 'p2', name: 'Aya', cardCount: 4, score: 0 },
    ],
    you: you(),
    pending: null,
    unoWindow: null,
    jumpInOpen: false,
    roundResult: null,
    ...overrides,
  };
}

function room(overrides: Partial<RoomView> = {}): RoomView {
  const players = overrides.players ?? [
    seat('p1', 'You', { isHost: true }),
    seat('p2', 'Aya', { cardCount: 4 }),
  ];
  const view = overrides.game === undefined ? game() : overrides.game;
  return {
    code: 'K7M2QX',
    phase: 'playing',
    hostId: players[0]?.id ?? 'p1',
    settings: OFFICIAL_RULES,
    players,
    you: { id: 'p1', name: 'You', isHost: true },
    game: view,
    offlineWaitInMs: null,
    ...overrides,
  };
}

const red7: Card = { id: 'red-7', kind: 'number', color: 'red', value: 7 };
const red5: Card = { id: 'red-5', kind: 'number', color: 'red', value: 5 };

describe('derivePrompt', () => {
  it('shows your turn prompt when it is your move', () => {
    const view = room({
      game: game({ currentPlayerId: 'p1', you: you({ canDraw: true }) }),
    });

    expect(derivePrompt(view)).toBe('Your turn — play a card or draw');
  });

  it("shows an opponent's turn by name", () => {
    const view = room({ game: game({ currentPlayerId: 'p2' }) });

    expect(derivePrompt(view)).toBe("Aya's turn");
  });

  it('shows the offline waiting countdown for the offline opponent actor', () => {
    const view = room({
      players: [
        seat('p1', 'You', { isHost: true }),
        seat('p2', 'Aya', { online: false, cardCount: 4 }),
      ],
      game: game({ currentPlayerId: 'p2' }),
      offlineWaitInMs: 12_000,
    });

    expect(derivePrompt(view)).toBe(
      'Aya is offline — waiting for them (stops in 12s)',
    );
  });

  it('formats a zero offline wait as stops in 0s', () => {
    const view = room({
      players: [
        seat('p1', 'You', { isHost: true }),
        seat('p2', 'Aya', { online: false, cardCount: 4 }),
      ],
      game: game({ currentPlayerId: 'p2' }),
      offlineWaitInMs: 0,
    });

    expect(derivePrompt(view)).toBe(
      'Aya is offline — waiting for them (stops in 0s)',
    );
  });

  it('rounds the offline waiting countdown up to whole seconds', () => {
    const view = room({
      players: [
        seat('p1', 'You', { isHost: true }),
        seat('p2', 'Aya', { online: false, cardCount: 4 }),
      ],
      game: game({ currentPlayerId: 'p2' }),
      offlineWaitInMs: 12_001,
    });

    expect(derivePrompt(view)).toBe(
      'Aya is offline — waiting for them (stops in 13s)',
    );
  });

  it('shows the offline waiting prompt without a countdown when no wait is set', () => {
    const view = room({
      players: [
        seat('p1', 'You', { isHost: true }),
        seat('p2', 'Aya', { online: false, cardCount: 4 }),
      ],
      game: game({ currentPlayerId: 'p2' }),
      offlineWaitInMs: null,
    });

    expect(derivePrompt(view)).toBe('Aya is offline — waiting for them');
  });

  it('never shows the offline override for your own seat', () => {
    const view = room({
      players: [
        seat('p1', 'You', { isHost: true, online: false }),
        seat('p2', 'Aya', { cardCount: 4 }),
      ],
      game: game({ currentPlayerId: 'p1', you: you({ canDraw: true }) }),
      offlineWaitInMs: 5_000,
    });

    expect(derivePrompt(view)).toBe('Your turn — play a card or draw');
  });

  it('asks you to choose a color when the pending chooseColor is yours', () => {
    const view = room({
      game: game({
        pending: { kind: 'chooseColor', playerId: 'p1' },
        currentPlayerId: 'p1',
      }),
    });

    expect(derivePrompt(view)).toBe('Choose a color');
  });

  it('waits for the named player to choose a color', () => {
    const view = room({
      game: game({
        pending: { kind: 'chooseColor', playerId: 'p2' },
        currentPlayerId: 'p2',
      }),
    });

    expect(derivePrompt(view)).toBe('Waiting for Aya to choose a color');
  });

  it('tells you to take or challenge a challengeable penalty', () => {
    const view = room({
      game: game({
        pending: {
          kind: 'penalty',
          responderId: 'p1',
          count: 4,
          topKind: 'wild4',
          challengeable: true,
          youAreResponder: true,
        },
      }),
    });

    expect(derivePrompt(view)).toBe('You must take +4 or challenge');
  });

  it('tells you to take a non-challengeable penalty', () => {
    const view = room({
      game: game({
        pending: {
          kind: 'penalty',
          responderId: 'p1',
          count: 4,
          topKind: 'wild4',
          challengeable: false,
          youAreResponder: true,
        },
      }),
    });

    expect(derivePrompt(view)).toBe('You must take +4');
  });

  it('names the opponent who must take or challenge a penalty', () => {
    const view = room({
      game: game({
        pending: {
          kind: 'penalty',
          responderId: 'p2',
          count: 6,
          topKind: 'wild4',
          challengeable: true,
          youAreResponder: false,
        },
      }),
    });

    expect(derivePrompt(view)).toBe('Aya must take +6 or challenge');
  });

  it('names the opponent who must take a non-challengeable penalty', () => {
    const view = room({
      game: game({
        pending: {
          kind: 'penalty',
          responderId: 'p2',
          count: 4,
          topKind: 'draw2',
          challengeable: false,
          youAreResponder: false,
        },
      }),
    });

    expect(derivePrompt(view)).toBe('Aya must take +4');
  });

  it('announces the drawn card for the post-draw play-or-keep decision', () => {
    const view = room({
      game: game({
        currentPlayerId: 'p1',
        you: you({
          hand: [red5, red7],
          drawnCardId: 'red-7',
          playableCardIds: ['red-7'],
        }),
      }),
    });

    expect(derivePrompt(view)).toBe(
      'You drew a Red 7 — play it or keep it',
    );
  });

  it('offers jump-in when it is not your turn and you hold a matching playable card', () => {
    const view = room({
      game: game({
        currentPlayerId: 'p2',
        jumpInOpen: true,
        you: you({ playableCardIds: ['red-5'] }),
      }),
    });

    expect(derivePrompt(view)).toBe(
      'You can jump in — play a matching card',
    );
  });

  it('does not offer jump-in without a playable matching card', () => {
    const view = room({
      game: game({
        currentPlayerId: 'p2',
        jumpInOpen: true,
        you: you({ playableCardIds: [] }),
      }),
    });

    expect(derivePrompt(view)).toBe("Aya's turn");
  });

  it('does not offer jump-in while the window is closed', () => {
    const view = room({
      game: game({
        currentPlayerId: 'p2',
        jumpInOpen: false,
        you: you({ playableCardIds: ['red-5'] }),
      }),
    });

    expect(derivePrompt(view)).toBe("Aya's turn");
  });

  it('lets the offline override win over a pending chooseColor for another player', () => {
    const view = room({
      players: [
        seat('p1', 'You', { isHost: true }),
        seat('p2', 'Aya', { online: false, cardCount: 4 }),
      ],
      game: game({
        pending: { kind: 'chooseColor', playerId: 'p2' },
        currentPlayerId: 'p2',
      }),
      offlineWaitInMs: 12_000,
    });

    expect(derivePrompt(view)).toBe(
      'Aya is offline — waiting for them (stops in 12s)',
    );
  });

  it('lets the offline override win over a pending penalty for another player', () => {
    const view = room({
      players: [
        seat('p1', 'You', { isHost: true }),
        seat('p2', 'Aya', { online: false, cardCount: 4 }),
      ],
      game: game({
        pending: {
          kind: 'penalty',
          responderId: 'p2',
          count: 4,
          topKind: 'wild4',
          challengeable: true,
          youAreResponder: false,
        },
      }),
      offlineWaitInMs: 8_400,
    });

    expect(derivePrompt(view)).toBe(
      'Aya is offline — waiting for them (stops in 9s)',
    );
  });

  it('falls back to game.players and then Player when resolving names', () => {
    const fromGame = room({
      players: [seat('p1', 'You', { isHost: true })],
      game: game({ currentPlayerId: 'p2' }),
    });
    expect(derivePrompt(fromGame)).toBe("Aya's turn");

    const unknown = room({
      players: [seat('p1', 'You', { isHost: true })],
      game: game({ currentPlayerId: 'p9' }),
    });
    expect(derivePrompt(unknown)).toBe("Player's turn");
  });

  it('returns a neutral waiting prompt when there is no game view yet', () => {
    const view = room({ game: null });

    expect(typeof derivePrompt(view)).toBe('string');
    expect(derivePrompt(view).length).toBeGreaterThan(0);
  });
});

describe('derivePenaltyBanner', () => {
  const pendingPenalty = (count: number, responderId = 'p2'): RoomView =>
    room({
      game: game({
        pending: {
          kind: 'penalty',
          responderId,
          count,
          topKind: 'wild4',
          challengeable: false,
          youAreResponder: responderId === 'p1',
        },
      }),
    });

  it('shows the accumulated +6 penalty targeted at the responder', () => {
    expect(derivePenaltyBanner(pendingPenalty(6))).toBe(
      '+6 to Aya — stack or take',
    );
  });

  it('shows the +4 penalty targeted at the responder', () => {
    expect(derivePenaltyBanner(pendingPenalty(4))).toBe(
      '+4 to Aya — stack or take',
    );
  });

  it('returns null when there is no penalty pending', () => {
    expect(derivePenaltyBanner(room())).toBeNull();
    expect(derivePenaltyBanner(room({ game: null }))).toBeNull();
    expect(
      derivePenaltyBanner(
        room({
          game: game({ pending: { kind: 'chooseColor', playerId: 'p1' } }),
        }),
      ),
    ).toBeNull();
  });
});

describe('deriveSeatSlots', () => {
  it('places the single opponent at topCenter in a 2-player game', () => {
    const aya = seat('p2', 'Aya');
    const view = room({
      players: [seat('p1', 'You', { isHost: true }), aya],
    });

    expect(deriveSeatSlots(view)).toEqual([
      { position: 'topCenter', player: aya, tintIndex: 1 },
    ]);
  });

  it('places 3-player opponents at topLeft then topRight cyclically after the viewer', () => {
    const aya = seat('p2', 'Aya');
    const yacine = seat('p3', 'Yacine');
    const view = room({
      players: [seat('p1', 'You', { isHost: true }), aya, yacine],
    });

    expect(deriveSeatSlots(view)).toEqual([
      { position: 'topLeft', player: aya, tintIndex: 1 },
      { position: 'topRight', player: yacine, tintIndex: 2 },
    ]);
  });

  it('wraps cyclic order around the players array when the viewer is not first', () => {
    const aya = seat('p1', 'Aya');
    const you = seat('p2', 'You', { isHost: true });
    const yacine = seat('p3', 'Yacine');
    const view = room({
      players: [aya, you, yacine],
      you: { id: 'p2', name: 'You', isHost: true },
    });

    expect(deriveSeatSlots(view)).toEqual([
      { position: 'topLeft', player: yacine, tintIndex: 2 },
      { position: 'topRight', player: aya, tintIndex: 0 },
    ]);
  });

  it('places 4-player opponents left, topCenter, right cyclically with original tint indices', () => {
    const aya = seat('p2', 'Aya');
    const yacine = seat('p3', 'Yacine');
    const sam = seat('p4', 'Sam');
    const view = room({
      players: [seat('p1', 'You', { isHost: true }), aya, yacine, sam],
    });

    expect(deriveSeatSlots(view)).toEqual([
      { position: 'left', player: aya, tintIndex: 1 },
      { position: 'topCenter', player: yacine, tintIndex: 2 },
      { position: 'right', player: sam, tintIndex: 3 },
    ]);
  });

  it('wraps 4-player order when the viewer sits in the middle', () => {
    const aya = seat('p1', 'Aya');
    const you = seat('p2', 'You', { isHost: true });
    const yacine = seat('p3', 'Yacine');
    const sam = seat('p4', 'Sam');
    const view = room({
      players: [aya, you, yacine, sam],
      you: { id: 'p2', name: 'You', isHost: true },
    });

    expect(deriveSeatSlots(view)).toEqual([
      { position: 'left', player: yacine, tintIndex: 2 },
      { position: 'topCenter', player: sam, tintIndex: 3 },
      { position: 'right', player: aya, tintIndex: 0 },
    ]);
  });

  it('returns no opponent slots for a lone player', () => {
    const view = room({
      players: [seat('p1', 'You', { isHost: true })],
    });

    expect(deriveSeatSlots(view)).toEqual([]);
  });
});

describe('deriveUnoButton', () => {
  it('is hidden when the Call UNO switch is off', () => {
    expect(
      deriveUnoButton(
        game({
          you: you({ canCallUnoNow: true, canArmUno: true }),
        }),
        false,
      ),
    ).toBe('hidden');
  });

  it('shows call mode while your catch window is open', () => {
    expect(
      deriveUnoButton(
        game({
          you: you({ canCallUnoNow: true, canArmUno: false }),
        }),
        true,
      ),
    ).toBe('call');
  });

  it('shows arm mode on a normal turn holding exactly two cards', () => {
    expect(
      deriveUnoButton(
        game({
          you: you({ canArmUno: true, hand: [red5, red7] }),
        }),
        true,
      ),
    ).toBe('arm');
  });

  it('shows armed mode when arming is no longer available but the 2-card turn conditions hold', () => {
    expect(
      deriveUnoButton(
        game({
          phase: 'playing',
          currentPlayerId: 'p1',
          you: you({
            canCallUnoNow: false,
            canArmUno: false,
            canDraw: true,
            hand: [red5, red7],
          }),
        }),
        true,
      ),
    ).toBe('armed');
  });

  it('is hidden when the 2-card armed inference conditions do not all hold', () => {
    const withHand = (overrides: Partial<YouView>) =>
      game({
        you: you({ hand: [red5, red7], ...overrides }),
      });

    expect(deriveUnoButton(withHand({ canDraw: false }), true)).toBe('hidden');
    expect(deriveUnoButton(withHand({ canDraw: true }), true)).toBe('armed');
    expect(
      deriveUnoButton(
        game({
          currentPlayerId: 'p2',
          you: you({ canDraw: true, hand: [red5, red7] }),
        }),
        true,
      ),
    ).toBe('hidden');
    expect(
      deriveUnoButton(
        game({
          phase: 'roundOver',
          you: you({ canDraw: true, hand: [red5, red7] }),
        }),
        true,
      ),
    ).toBe('hidden');
    expect(
      deriveUnoButton(
        game({
          you: you({ canDraw: true, hand: [red5] }),
        }),
        true,
      ),
    ).toBe('hidden');
  });
});

describe('reconnect helpers', () => {
  it('shows the initial reconnecting prompt before 10 seconds', () => {
    expect(reconnectPrompt(0)).toBe('Reconnecting…');
    expect(reconnectPrompt(9_999)).toBe('Reconnecting…');
  });

  it('shows the retrying prompt from 10 seconds onward', () => {
    expect(reconnectPrompt(10_000)).toBe('Still reconnecting… retrying');
  });

  it('shows the reconnect scrim from 3 seconds onward', () => {
    expect(shouldShowReconnectScrim(0)).toBe(false);
    expect(shouldShowReconnectScrim(2_999)).toBe(false);
    expect(shouldShowReconnectScrim(3_000)).toBe(true);
    expect(shouldShowReconnectScrim(10_000)).toBe(true);
  });
});
