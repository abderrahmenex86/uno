import { playableCardIds, stackableCardIds } from './matching';
import type {
  Card,
  EngineEvent,
  GameState,
  Pending,
  PlayerGameView,
  PublicEvent,
  RoundResult,
} from './types';

function cloneCard(card: Card): Card {
  return { ...card };
}

function cloneCards(cards: readonly Card[]): Card[] {
  return cards.map(cloneCard);
}

function cloneRoundResult(result: RoundResult | null): RoundResult | null {
  if (result === null) {
    return null;
  }
  return {
    ...result,
    scores: { ...result.scores },
    hands: Object.fromEntries(
      Object.entries(result.hands).map(([playerId, hand]) => [
        playerId,
        cloneCards(hand),
      ]),
    ),
  };
}

function toViewPending(
  pending: Pending | null,
  viewerId: string,
): PlayerGameView['pending'] {
  if (pending === null) {
    return null;
  }
  if (pending.kind === 'chooseColor') {
    return { kind: 'chooseColor', playerId: pending.playerId };
  }
  return {
    kind: 'penalty',
    responderId: pending.responderId,
    count: pending.count,
    topKind: pending.topKind,
    challengeable: pending.challenge !== undefined,
    youAreResponder: pending.responderId === viewerId,
  };
}

export function toPlayerView(state: GameState, viewerId: string): PlayerGameView {
  const viewer = state.players.find((player) => player.id === viewerId);
  const seated = viewer !== undefined;
  const playing = state.phase === 'playing';
  const active = seated && playing;

  const hand = viewer === undefined ? [] : cloneCards(viewer.hand);
  const playable =
    active ? playableCardIds(state, viewerId) : [];
  const stackable =
    active ? stackableCardIds(state, viewerId) : [];

  const isCurrent = active && state.currentPlayerId === viewerId;
  const canDraw =
    isCurrent && state.pending === null && !state.turn.hasDrawn;
  const canPass =
    isCurrent && state.pending === null && state.turn.hasDrawn;
  const canArmUno =
    state.config.callUno &&
    canDraw &&
    hand.length === 2 &&
    !state.armedUno;
  const canCallUnoNow =
    active &&
    state.config.callUno &&
    state.unoWindow?.playerId === viewerId;
  const canCatchUno =
    active &&
    state.config.callUno &&
    state.unoWindow !== null &&
    state.unoWindow.playerId !== viewerId;

  const penalty =
    active && state.pending !== null && state.pending.kind === 'penalty'
      ? state.pending
      : null;
  const canAcceptPenalty = penalty !== null && penalty.responderId === viewerId;
  const canChallenge =
    canAcceptPenalty &&
    penalty !== null &&
    penalty.challenge !== undefined;

  const top = state.discardPile[state.discardPile.length - 1];

  return {
    phase: state.phase,
    round: state.round,
    dealerId: state.dealerId,
    currentPlayerId: state.currentPlayerId,
    direction: state.direction,
    activeColor: state.activeColor,
    topCard: top === undefined ? null : cloneCard(top),
    drawPileCount: state.drawPile.length,
    discardCount: state.discardPile.length,
    players: state.players.map((player) => ({
      id: player.id,
      name: player.name,
      cardCount: player.hand.length,
      score: player.score,
    })),
    you: {
      id: viewerId,
      hand,
      playableCardIds: playable,
      stackableCardIds: stackable,
      canDraw,
      canPass,
      canArmUno,
      canCallUnoNow,
      canCatchUno,
      canAcceptPenalty,
      canChallenge,
      drawnCardId:
        isCurrent && state.turn.hasDrawn ? state.turn.drawnCardId : null,
    },
    pending: toViewPending(state.pending, viewerId),
    unoWindow:
      state.unoWindow === null
        ? null
        : { playerId: state.unoWindow.playerId },
    jumpInOpen: state.jumpInOpen,
    roundResult: cloneRoundResult(state.roundResult),
  };
}

export function toPublicEvents(
  viewerId: string,
  events: readonly EngineEvent[],
): PublicEvent[] {
  return events.map((event): PublicEvent => {
    if (event.type === 'cardsDrawn') {
      const base = {
        type: 'cardsDrawn' as const,
        playerId: event.playerId,
        count: event.cards.length,
      };
      if (viewerId === event.playerId) {
        return { ...base, cards: cloneCards(event.cards) };
      }
      return base;
    }
    if (event.type === 'challengeResolved') {
      const base = {
        type: 'challengeResolved' as const,
        challengerId: event.challengerId,
        sourceId: event.sourceId,
        guilty: event.guilty,
        drawn: event.drawn,
      };
      if (viewerId === event.challengerId) {
        return { ...base, revealedHand: cloneCards(event.revealedHand) };
      }
      return base;
    }
    return structuredClone(event);
  });
}
