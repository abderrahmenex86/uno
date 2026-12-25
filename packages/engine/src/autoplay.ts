import { playableCardIds } from './matching';
import { playerAfter } from './players';
import type { Action, Card, Color, GameState, Player } from './types';

const COLOR_PRIORITY: readonly Color[] = ['red', 'yellow', 'green', 'blue'];

const KIND_RANK: Record<Card['kind'], number> = {
  number: 0,
  skip: 1,
  reverse: 2,
  draw2: 3,
  wild: 4,
  wild4: 5,
};

export function mostCommonColor(cards: readonly Card[]): Color {
  const counts: Record<Color, number> = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const card of cards) {
    if (card.color !== null) {
      counts[card.color] += 1;
    }
  }
  let best: Color = 'red';
  for (const color of COLOR_PRIORITY) {
    if (counts[color] > counts[best]) {
      best = color;
    }
  }
  return best;
}

function isLowerRanked(candidate: Card, current: Card): boolean {
  const candidateRank = KIND_RANK[candidate.kind];
  const currentRank = KIND_RANK[current.kind];
  if (candidateRank !== currentRank) {
    return candidateRank < currentRank;
  }
  if (candidate.kind === 'number' && current.kind === 'number') {
    return (candidate.value ?? 0) < (current.value ?? 0);
  }
  return false;
}

function pickLowestCard(
  hand: readonly Card[],
  playableIds: readonly string[],
): Card | undefined {
  const playable = new Set(playableIds);
  let chosen: Card | undefined;
  for (const card of hand) {
    if (!playable.has(card.id)) {
      continue;
    }
    if (chosen === undefined || isLowerRanked(card, chosen)) {
      chosen = card;
    }
  }
  return chosen;
}

function pickSwapTarget(state: GameState, actorId: string): string | undefined {
  let targetId: string | undefined;
  let fewestCards = Number.POSITIVE_INFINITY;
  for (let steps = 1; steps < state.players.length; steps += 1) {
    const candidateId = playerAfter(state.players, actorId, state.direction, steps);
    const candidate = state.players.find((player) => player.id === candidateId);
    if (candidate === undefined) {
      continue;
    }
    if (candidate.hand.length < fewestCards) {
      targetId = candidate.id;
      fewestCards = candidate.hand.length;
    }
  }
  return targetId;
}

function buildPlayActions(state: GameState, actor: Player, card: Card): Action[] {
  const play: Extract<Action, { type: 'playCard' }> = {
    type: 'playCard',
    cardId: card.id,
  };

  if (card.kind === 'wild' || card.kind === 'wild4') {
    const remaining = actor.hand.filter((held) => held.id !== card.id);
    play.chosenColor = mostCommonColor(remaining);
  }

  if (state.config.sevenZero && card.kind === 'number' && card.value === 7) {
    const swapTargetId = pickSwapTarget(state, actor.id);
    if (swapTargetId !== undefined) {
      play.swapTargetId = swapTargetId;
    }
  }

  const actions: Action[] = [play];
  const isSevenZeroCard =
    state.config.sevenZero &&
    card.kind === 'number' &&
    (card.value === 7 || card.value === 0);
  if (state.config.callUno && !isSevenZeroCard && actor.hand.length - 1 === 1) {
    actions.push({ type: 'callUno' });
  }
  return actions;
}

export function autoPlayActions(state: GameState): Action[] {
  if (state.phase !== 'playing') {
    return [];
  }

  const actor = state.players.find((player) => player.id === state.currentPlayerId);
  if (actor === undefined) {
    return [];
  }

  if (state.pending !== null) {
    if (state.pending.kind === 'chooseColor') {
      return [{ type: 'chooseColor', color: mostCommonColor(actor.hand) }];
    }
    return [{ type: 'acceptPenalty' }];
  }

  const playableIds = playableCardIds(state, actor.id);

  if (state.turn.hasDrawn) {
    const drawnCard = actor.hand.find(
      (card) => card.id === state.turn.drawnCardId && playableIds.includes(card.id),
    );
    if (drawnCard !== undefined) {
      return buildPlayActions(state, actor, drawnCard);
    }
    return [{ type: 'passTurn' }];
  }

  const chosen = pickLowestCard(actor.hand, playableIds);
  if (chosen === undefined) {
    return [{ type: 'drawCard' }];
  }
  return buildPlayActions(state, actor, chosen);
}
