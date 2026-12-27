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
export const MAX_DRAW_FLIGHT_CARDS = 4;
export const DRAW_FLIGHT_STAGGER_MS = 90;

export interface PlayEventInfo {
  playerId: string;
  card: Card;
}

export interface DrawFlightTiming {
  cards: number;
  durationMs: number;
}

/**
 * Number of mini card backs to animate for a draw/penalty event and the total
 * overlay duration. Cards are capped at MAX_DRAW_FLIGHT_CARDS and each later
 * card starts DRAW_FLIGHT_STAGGER_MS after the previous one.
 */
export function drawFlightTiming(count: number): DrawFlightTiming {
  const safeCount = Number.isFinite(count) ? Math.trunc(count) : 0;
  const cards = Math.min(Math.max(0, safeCount), MAX_DRAW_FLIGHT_CARDS);
  return {
    cards,
    durationMs:
      cards === 0 ? 0 : DRAW_FLIGHT_MS + (cards - 1) * DRAW_FLIGHT_STAGGER_MS,
  };
}

/**
 * Resolves the window rect a play flight starts from: the captured self-play
 * card rect for the local player, or the measured seat rect for an opponent.
 */
export function resolvePlayOriginRect(
  playEvent: PlayEventInfo,
  youId: string,
  pending: { cardId: string; rect: Rect | null } | null,
  cardRects: Readonly<Record<string, Rect>>,
  seatRects: Readonly<Record<string, Rect>>,
): Rect | null {
  if (playEvent.playerId === youId) {
    const pendingRect =
      pending !== null && pending.cardId === playEvent.card.id
        ? pending.rect
        : null;
    return pendingRect ?? cardRects[playEvent.card.id] ?? null;
  }
  return seatRects[playEvent.playerId] ?? null;
}

export interface TopCardSwapDeferral {
  hasActiveFlight: boolean;
  isNewFrame: boolean;
  hasPlayEvent: boolean;
  reducedMotion: boolean;
  hasDiscardRect: boolean;
  hasOriginRect: boolean;
}

/**
 * Whether the discard pile should keep showing the previous top card while a
 * play flight lands. Immediate paths (reduced motion, missing rects, no play
 * event, already-handled frames) return false so the latest top card shows
 * right away.
 */
export function shouldDeferTopCardSwap(input: TopCardSwapDeferral): boolean {
  if (input.reducedMotion) {
    return false;
  }
  if (input.hasActiveFlight) {
    return true;
  }
  return (
    input.isNewFrame &&
    input.hasPlayEvent &&
    input.hasDiscardRect &&
    input.hasOriginRect
  );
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
