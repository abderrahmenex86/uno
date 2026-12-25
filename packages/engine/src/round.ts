import { cardPoints } from './deck';
import { playerAfter } from './players';
import { takeCards } from './piles';
import type { Card, GameState, RoundResult } from './types';

export function finishRound(draft: GameState, winnerId: string, bonusDrawCount: number): void {
  if (bonusDrawCount > 0) {
    const bonusTargetId = playerAfter(draft.players, winnerId, draft.direction);
    const target = draft.players.find((player) => player.id === bonusTargetId);
    if (target === undefined) {
      throw new Error(`Unknown player: ${bonusTargetId}`);
    }
    const { piles, cards } = takeCards(
      {
        drawPile: draft.drawPile,
        discardPile: draft.discardPile,
        rngState: draft.rngState,
      },
      bonusDrawCount,
    );
    draft.drawPile = piles.drawPile;
    draft.discardPile = piles.discardPile;
    draft.rngState = piles.rngState;
    target.hand.push(...cards);
  }

  const winner = draft.players.find((player) => player.id === winnerId);
  if (winner === undefined) {
    throw new Error(`Unknown player: ${winnerId}`);
  }

  let roundPoints = 0;
  const hands: Record<string, Card[]> = {};
  for (const player of draft.players) {
    if (player.id === winnerId) {
      hands[player.id] = [];
    } else {
      hands[player.id] = player.hand.map((card) => ({ ...card }));
      for (const card of player.hand) {
        roundPoints += cardPoints(card);
      }
    }
  }

  winner.score += roundPoints;

  const scores: Record<string, number> = {};
  for (const player of draft.players) {
    scores[player.id] = player.score;
  }

  const result: RoundResult = {
    round: draft.round,
    winnerId,
    roundPoints,
    scores,
    hands,
  };

  if (draft.config.matchMode === 'single') {
    draft.phase = 'matchOver';
    result.matchWinnerId = winnerId;
  } else if (winner.score >= 500) {
    draft.phase = 'matchOver';
    result.matchWinnerId = winnerId;
  } else {
    draft.phase = 'roundOver';
  }

  draft.roundResult = result;
  draft.turn = { hasDrawn: false, drawnCardId: null };
  draft.pending = null;
  draft.unoWindow = null;
  draft.armedUno = false;
  draft.jumpInOpen = false;
}
