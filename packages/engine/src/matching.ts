import type { Card, GameState } from './types';

export function cardMatches(state: GameState, card: Card, hand: readonly Card[]): boolean {
  if (card.kind === 'wild') {
    return true;
  }
  if (card.kind === 'wild4') {
    if (state.config.challengeWild4) {
      return true;
    }
    return !hand.some(
      (held) =>
        held.kind !== 'wild' &&
        held.kind !== 'wild4' &&
        held.color === state.activeColor,
    );
  }
  if (state.activeColor !== null && card.color === state.activeColor) {
    return true;
  }
  const top = state.discardPile[state.discardPile.length - 1];
  if (top === undefined || top.kind === 'wild' || top.kind === 'wild4') {
    return false;
  }
  if (card.kind === 'number') {
    return top.kind === 'number' && top.value === card.value;
  }
  return top.kind === card.kind;
}

export function playableCardIds(state: GameState, playerId: string): string[] {
  if (state.phase !== 'playing' || state.currentPlayerId !== playerId) {
    return [];
  }
  const player = state.players.find((p) => p.id === playerId);
  if (player === undefined) {
    return [];
  }
  return player.hand
    .filter((card) => {
      if (state.turn.hasDrawn && card.id !== state.turn.drawnCardId) {
        return false;
      }
      return cardMatches(state, card, player.hand);
    })
    .map((card) => card.id);
}
