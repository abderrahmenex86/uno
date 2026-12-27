import type { Card, PublicEvent } from '@uno/protocol';

import {
  DRAW_FLIGHT_MS,
  HIGHLIGHT_SLIDE_MS,
  PLAY_FLIGHT_MS,
  arcPoint,
  findDrawEvent,
  findPlayEvent,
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
