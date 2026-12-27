import type { Card, PublicEvent } from '@uno/protocol';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const PLAY_FLIGHT_MS = 280;
export const DRAW_FLIGHT_MS = 240;
export const HIGHLIGHT_SLIDE_MS = 220;

export interface PlayEventInfo {
  playerId: string;
  card: Card;
}

/**
 * Returns the last card play event in a state frame, whether it was a normal
 * play, a jump-in, or a stacked penalty card. Returns null when the frame has
 * no play events.
 */
export function findPlayEvent(
  events: readonly PublicEvent[],
): PlayEventInfo | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event === undefined) {
      continue;
    }
    if (event.type === 'cardPlayed' || event.type === 'cardStacked') {
      return { playerId: event.playerId, card: event.card };
    }
  }
  return null;
}

export interface DrawEventInfo {
  playerId: string;
  count: number;
}

/**
 * Returns the last draw or accepted-penalty event in a state frame. Callers
 * inspect `count` to decide whether any cards actually moved.
 */
export function findDrawEvent(
  events: readonly PublicEvent[],
): DrawEventInfo | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event === undefined) {
      continue;
    }
    if (event.type === 'cardsDrawn' || event.type === 'penaltyAccepted') {
      return { playerId: event.playerId, count: event.count };
    }
  }
  return null;
}

/**
 * Point along a quadratic arc from `from` to `to` for `progress` in [0, 1].
 * X moves linearly while Y lifts above the chord by `arcHeight` at the
 * midpoint (default 36).
 */
export function arcPoint(
  from: Point,
  to: Point,
  progress: number,
  arcHeight = 36,
): Point {
  const p = progress;
  return {
    x: from.x + (to.x - from.x) * p,
    y: from.y + (to.y - from.y) * p - arcHeight * 4 * p * (1 - p),
  };
}
