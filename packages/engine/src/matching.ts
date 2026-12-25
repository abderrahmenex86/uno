import type { Card, CardKind, GameState, RulesConfig } from './types';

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

export function isStackableKind(
  kind: CardKind,
  kinds: readonly ('draw2' | 'wild4')[],
): kind is 'draw2' | 'wild4' {
  return (kind === 'draw2' || kind === 'wild4') && kinds.includes(kind);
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
    .filter((card) => isStackableKind(card.kind, kinds))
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

export function isCardPlayableForHand(
  state: GameState,
  playerId: string,
  card: Card,
): boolean {
  const player = state.players.find((p) => p.id === playerId);
  if (player === undefined) {
    return false;
  }
  return cardMatches(state, card, player.hand);
}

export function isJumpInEligibleCard(card: Card, config: RulesConfig): boolean {
  if (card.kind === 'skip' || card.kind === 'reverse') {
    return true;
  }
  if (card.kind !== 'number') {
    return false;
  }
  if (config.sevenZero && (card.value === 0 || card.value === 7)) {
    return false;
  }
  return true;
}

function isIdenticalCard(card: Card, top: Card): boolean {
  return (
    card.color !== null &&
    card.color === top.color &&
    card.kind === top.kind &&
    card.value === top.value
  );
}

export function isJumpInLegal(state: GameState, playerId: string, card: Card): boolean {
  if (state.phase !== 'playing') {
    return false;
  }
  if (!state.config.jumpIn || !state.jumpInOpen) {
    return false;
  }
  if (state.pending !== null || state.turn.hasDrawn) {
    return false;
  }
  if (playerId === state.currentPlayerId || playerId === state.lastActorId) {
    return false;
  }
  const top = state.discardPile[state.discardPile.length - 1];
  if (top === undefined || !isJumpInEligibleCard(top, state.config)) {
    return false;
  }
  return isIdenticalCard(card, top);
}

export function playableCardIds(state: GameState, playerId: string): string[] {
  if (state.phase !== 'playing') {
    return [];
  }
  if (state.pending !== null) {
    if (state.pending.kind === 'chooseColor') {
      return [];
    }
    return stackableCardIds(state, playerId);
  }
  const player = state.players.find((p) => p.id === playerId);
  if (player === undefined) {
    return [];
  }
  if (state.currentPlayerId !== playerId) {
    return player.hand
      .filter((card) => isJumpInLegal(state, playerId, card))
      .map((card) => card.id);
  }
  return player.hand
    .filter((card) => {
      if (state.turn.hasDrawn && card.id !== state.turn.drawnCardId) {
        return false;
      }
      return isCardPlayableForHand(state, playerId, card);
    })
    .map((card) => card.id);
}
