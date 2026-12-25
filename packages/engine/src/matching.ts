import type { Card, GameState, RulesConfig } from './types';

export function stackableKinds(
  topKind: 'draw2' | 'wild4',
  config: RulesConfig,
): ('draw2' | 'wild4')[] {
  const kinds: ('draw2' | 'wild4')[] = [];
  if (topKind === 'draw2') {
    if (config.stackDraw2) kinds.push('draw2');
    if (config.stackDraw4OnDraw2) kinds.push('wild4');
  } else {
    if (config.stackDraw4) kinds.push('wild4');
    if (config.stackDraw2OnDraw4) kinds.push('draw2');
  }
  return kinds;
}

export function stackableCardIds(state: GameState, playerId: string): string[] {
  if (state.phase !== 'playing' || state.pending === null || state.pending.kind !== 'penalty') {
    return [];
  }
  if (state.pending.responderId !== playerId) {
    return [];
  }
  const player = state.players.find((p) => p.id === playerId);
  if (player === undefined) {
    return [];
  }
  const kinds = stackableKinds(state.pending.topKind, state.config);
  return player.hand
    .filter(
      (card) =>
        (card.kind === 'draw2' || card.kind === 'wild4') && kinds.includes(card.kind),
    )
    .map((card) => card.id);
}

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
  if (state.phase !== 'playing') {
    return [];
  }
  if (state.pending !== null && state.pending.kind === 'penalty') {
    return stackableCardIds(state, playerId);
  }
  if (state.currentPlayerId !== playerId) {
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
