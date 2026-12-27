import type { Card, PublicEvent } from '@uno/protocol';

import {
  DRAW_FLIGHT_MS,
  DRAW_FLIGHT_STAGGER_MS,
  HIGHLIGHT_SLIDE_MS,
  MAX_DRAW_FLIGHT_CARDS,
  PLAY_FLIGHT_MS,
  arcPoint,
  drawFlightTiming,
  findDrawEvent,
  findPlayEvent,
  resolvePlayOriginRect,
  shouldDeferTopCardSwap,
} from '@/game/animation';

const red5: Card = { id: 'red5', kind: 'number', color: 'red', value: 5 };
const wild: Card = { id: 'wild', kind: 'wild', color: null, value: null };
const blueSkip: Card = {
  id: 'blueSkip',
  kind: 'skip',
  color: 'blue',
  value: null,
};

describe('animation constants', () => {
  it('exposes the pinned flight and highlight durations', () => {
    expect(PLAY_FLIGHT_MS).toBe(280);
    expect(DRAW_FLIGHT_MS).toBe(240);
    expect(HIGHLIGHT_SLIDE_MS).toBe(220);
    expect(MAX_DRAW_FLIGHT_CARDS).toBe(4);
    expect(DRAW_FLIGHT_STAGGER_MS).toBe(90);
  });
});

describe('drawFlightTiming', () => {
  it('returns no cards for zero or negative counts', () => {
    expect(drawFlightTiming(0)).toEqual({ cards: 0, durationMs: 0 });
    expect(drawFlightTiming(-2)).toEqual({ cards: 0, durationMs: 0 });
  });

  it('uses DRAW_FLIGHT_MS for a single card', () => {
    expect(drawFlightTiming(1)).toEqual({
      cards: 1,
      durationMs: DRAW_FLIGHT_MS,
    });
  });

  it('staggers multiple cards by DRAW_FLIGHT_STAGGER_MS', () => {
    expect(drawFlightTiming(2)).toEqual({
      cards: 2,
      durationMs: DRAW_FLIGHT_MS + DRAW_FLIGHT_STAGGER_MS,
    });
    expect(drawFlightTiming(3)).toEqual({
      cards: 3,
      durationMs: DRAW_FLIGHT_MS + 2 * DRAW_FLIGHT_STAGGER_MS,
    });
  });

  it('caps the card count at MAX_DRAW_FLIGHT_CARDS', () => {
    expect(drawFlightTiming(MAX_DRAW_FLIGHT_CARDS)).toEqual({
      cards: MAX_DRAW_FLIGHT_CARDS,
      durationMs:
        DRAW_FLIGHT_MS + (MAX_DRAW_FLIGHT_CARDS - 1) * DRAW_FLIGHT_STAGGER_MS,
    });
    expect(drawFlightTiming(12)).toEqual(drawFlightTiming(4));
  });
});

describe('resolvePlayOriginRect', () => {
  const rect = { x: 10, y: 20, width: 64, height: 90 };
  const seatRect = { x: 100, y: 5, width: 96, height: 80 };
  const playEvent = { playerId: 'p1', card: red5 };

  it('prefers the pending self-play rect for the matching card', () => {
    expect(
      resolvePlayOriginRect(
        playEvent,
        'p1',
        { cardId: 'red5', rect },
        {},
        {},
      ),
    ).toEqual(rect);
  });

  it('falls back to the stored card rect when the pending rect is null', () => {
    expect(
      resolvePlayOriginRect(
        playEvent,
        'p1',
        { cardId: 'red5', rect: null },
        { red5: rect },
        {},
      ),
    ).toEqual(rect);
  });

  it('ignores a pending rect for another card and uses the stored card rect', () => {
    expect(
      resolvePlayOriginRect(
        playEvent,
        'p1',
        { cardId: 'wild', rect: { x: 1, y: 1, width: 1, height: 1 } },
        { red5: rect },
        {},
      ),
    ).toEqual(rect);
  });

  it('returns null when a self player has no captured card rect', () => {
    expect(resolvePlayOriginRect(playEvent, 'p1', null, {}, {})).toBeNull();
  });

  it('uses the opponent seat rect for opponent plays', () => {
    expect(
      resolvePlayOriginRect(
        { playerId: 'p2', card: red5 },
        'p1',
        { cardId: 'red5', rect },
        { red5: rect },
        { p2: seatRect },
      ),
    ).toEqual(seatRect);
  });

  it('returns null when the opponent seat is unmeasured', () => {
    expect(
      resolvePlayOriginRect(
        { playerId: 'p2', card: red5 },
        'p1',
        null,
        { red5: rect },
        {},
      ),
    ).toBeNull();
  });
});

describe('shouldDeferTopCardSwap', () => {
  const base = {
    hasActiveFlight: false,
    isNewFrame: true,
    hasPlayEvent: true,
    reducedMotion: false,
    hasDiscardRect: true,
    hasOriginRect: true,
  };

  it('defers while a play flight is active', () => {
    expect(
      shouldDeferTopCardSwap({
        ...base,
        hasActiveFlight: true,
        isNewFrame: false,
        hasPlayEvent: false,
      }),
    ).toBe(true);
  });

  it('defers a new frame that will start a flight', () => {
    expect(shouldDeferTopCardSwap(base)).toBe(true);
  });

  it('does not defer when reduced motion is enabled', () => {
    expect(
      shouldDeferTopCardSwap({
        ...base,
        hasActiveFlight: true,
        reducedMotion: true,
      }),
    ).toBe(false);
  });

  it('does not defer when origin or discard rects are unavailable', () => {
    expect(shouldDeferTopCardSwap({ ...base, hasOriginRect: false })).toBe(
      false,
    );
    expect(shouldDeferTopCardSwap({ ...base, hasDiscardRect: false })).toBe(
      false,
    );
  });

  it('does not defer frames without a play event', () => {
    expect(shouldDeferTopCardSwap({ ...base, hasPlayEvent: false })).toBe(false);
  });

  it('does not defer already-handled frames without an active flight', () => {
    expect(shouldDeferTopCardSwap({ ...base, isNewFrame: false })).toBe(false);
  });
});

describe('findPlayEvent', () => {
  it('returns null for an empty event list', () => {
    expect(findPlayEvent([])).toBeNull();
  });

  it('returns null when there are no play events', () => {
    const events: PublicEvent[] = [
      { type: 'roundStarted', round: 1, dealerId: 'p1' },
      { type: 'cardsDrawn', playerId: 'p1', count: 1 },
      { type: 'turnChanged', currentPlayerId: 'p2' },
      { type: 'penaltyAccepted', playerId: 'p2', count: 2 },
      { type: 'unoArmed', playerId: 'p1' },
    ];
    expect(findPlayEvent(events)).toBeNull();
  });

  it('returns a normal cardPlayed event', () => {
    const events: PublicEvent[] = [
      { type: 'roundStarted', round: 1, dealerId: 'p1' },
      { type: 'cardPlayed', playerId: 'p1', card: red5 },
    ];
    expect(findPlayEvent(events)).toEqual({ playerId: 'p1', card: red5 });
  });

  it('returns a jump-in cardPlayed event', () => {
    const events: PublicEvent[] = [
      { type: 'cardPlayed', playerId: 'p1', card: red5 },
      {
        type: 'cardPlayed',
        playerId: 'p2',
        card: wild,
        jumpIn: true,
        chosenColor: 'blue',
      },
    ];
    expect(findPlayEvent(events)).toEqual({ playerId: 'p2', card: wild });
  });

  it('returns the last play across cardPlayed and cardStacked events', () => {
    const events: PublicEvent[] = [
      { type: 'roundStarted', round: 1, dealerId: 'p1' },
      { type: 'cardPlayed', playerId: 'p1', card: red5 },
      { type: 'cardsDrawn', playerId: 'p2', count: 2 },
      {
        type: 'cardStacked',
        playerId: 'p2',
        card: blueSkip,
        count: 2,
        topKind: 'draw2',
      },
      { type: 'turnChanged', currentPlayerId: 'p1' },
    ];
    expect(findPlayEvent(events)).toEqual({
      playerId: 'p2',
      card: blueSkip,
    });
  });

  it('returns a later cardPlayed after an earlier cardStacked', () => {
    const events: PublicEvent[] = [
      {
        type: 'cardStacked',
        playerId: 'p2',
        card: blueSkip,
        count: 2,
        topKind: 'draw2',
      },
      { type: 'cardPlayed', playerId: 'p1', card: red5 },
    ];
    expect(findPlayEvent(events)).toEqual({ playerId: 'p1', card: red5 });
  });

  it('does not mutate the events input', () => {
    const events: PublicEvent[] = [
      { type: 'cardPlayed', playerId: 'p1', card: red5 },
      { type: 'cardStacked', playerId: 'p2', card: blueSkip, count: 2, topKind: 'draw2' },
    ];
    const snapshot = JSON.parse(JSON.stringify(events)) as PublicEvent[];
    findPlayEvent(events);
    expect(events).toEqual(snapshot);
  });
});

describe('findDrawEvent', () => {
  it('returns null for an empty event list', () => {
    expect(findDrawEvent([])).toBeNull();
  });

  it('returns null when there are no draw or penalty events', () => {
    const events: PublicEvent[] = [
      { type: 'roundStarted', round: 1, dealerId: 'p1' },
      { type: 'cardPlayed', playerId: 'p1', card: red5 },
      { type: 'turnChanged', currentPlayerId: 'p2' },
    ];
    expect(findDrawEvent(events)).toBeNull();
  });

  it('handles the public cardsDrawn shape without cards', () => {
    const events: PublicEvent[] = [
      { type: 'cardsDrawn', playerId: 'p2', count: 2 },
    ];
    expect(findDrawEvent(events)).toEqual({ playerId: 'p2', count: 2 });
  });

  it('handles cardsDrawn with optional cards', () => {
    const events: PublicEvent[] = [
      { type: 'cardsDrawn', playerId: 'p1', count: 1, cards: [red5] },
    ];
    expect(findDrawEvent(events)).toEqual({ playerId: 'p1', count: 1 });
  });

  it('returns the last cardsDrawn event', () => {
    const events: PublicEvent[] = [
      { type: 'cardsDrawn', playerId: 'p2', count: 1 },
      { type: 'cardPlayed', playerId: 'p2', card: red5 },
      { type: 'cardsDrawn', playerId: 'p1', count: 3 },
    ];
    expect(findDrawEvent(events)).toEqual({ playerId: 'p1', count: 3 });
  });

  it('returns the last penaltyAccepted event', () => {
    const events: PublicEvent[] = [
      { type: 'cardsDrawn', playerId: 'p1', count: 1 },
      { type: 'penaltyAccepted', playerId: 'p2', count: 6 },
    ];
    expect(findDrawEvent(events)).toEqual({ playerId: 'p2', count: 6 });
  });

  it('ignores unrelated events after a draw', () => {
    const events: PublicEvent[] = [
      { type: 'penaltyAccepted', playerId: 'p2', count: 4 },
      { type: 'turnChanged', currentPlayerId: 'p2' },
      { type: 'unoWindowOpened', playerId: 'p1' },
    ];
    expect(findDrawEvent(events)).toEqual({ playerId: 'p2', count: 4 });
  });

  it('does not mutate the events input', () => {
    const events: PublicEvent[] = [
      { type: 'cardsDrawn', playerId: 'p1', count: 2, cards: [red5, wild] },
      { type: 'penaltyAccepted', playerId: 'p2', count: 4 },
    ];
    const snapshot = JSON.parse(JSON.stringify(events)) as PublicEvent[];
    findDrawEvent(events);
    expect(events).toEqual(snapshot);
  });
});

describe('arcPoint', () => {
  const from = { x: 10, y: 20 };
  const to = { x: 110, y: 220 };

  it('returns the from point at progress 0', () => {
    expect(arcPoint(from, to, 0)).toEqual(from);
  });

  it('returns the to point at progress 1', () => {
    expect(arcPoint(from, to, 1)).toEqual(to);
  });

  it('returns the x midpoint and lifts y by the default arcHeight at progress 0.5', () => {
    expect(arcPoint(from, to, 0.5)).toEqual({
      x: 60,
      y: from.y + (to.y - from.y) * 0.5 - 36,
    });
  });

  it('uses a custom arcHeight at progress 0.5', () => {
    expect(arcPoint(from, to, 0.5, 12)).toEqual({
      x: 60,
      y: 20 + (220 - 20) * 0.5 - 12,
    });
  });

  it('applies the quadratic arc at quarter progress', () => {
    const p = 0.25;
    expect(arcPoint(from, to, p)).toEqual({
      x: 10 + 100 * p,
      y: 20 + 200 * p - 36 * 4 * p * (1 - p),
    });
  });

  it('is linear end-to-end for equal points with no arc', () => {
    const point = { x: 42, y: 84 };
    expect(arcPoint(point, point, 0.5, 0)).toEqual(point);
    expect(arcPoint(point, point, 0, 0)).toEqual(point);
    expect(arcPoint(point, point, 1, 0)).toEqual(point);
  });
});
