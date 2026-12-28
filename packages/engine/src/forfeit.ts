import { cardPoints } from './deck';
import { removePlayer } from './remove';
import type { Card, EngineEvent, GameState, RoundResult } from './types';

export const FORFEIT_BONUS_POINTS = 100;

export interface ForfeitResult {
  state: GameState;
  events: EngineEvent[];
  handPoints: number;
  remainingPlayerIds: string[];
}

export function forfeitPlayer(
  state: GameState,
  forfeiterId: string,
  bonusPoints = FORFEIT_BONUS_POINTS,
): ForfeitResult {
  const forfeiter = state.players.find((player) => player.id === forfeiterId);
  if (forfeiter === undefined) {
    throw new Error(`Unknown player: ${forfeiterId}`);
  }
  if (state.phase !== 'playing') {
    throw new Error(`Cannot forfeit from phase: ${state.phase}`);
  }

  const handPoints = forfeiter.hand.reduce((sum, card) => sum + cardPoints(card), 0);

  if (state.players.length > 2) {
    const removed = removePlayer(state, forfeiterId);
    return {
      state: removed.state,
      events: removed.events,
      handPoints,
      remainingPlayerIds: removed.state.players.map((player) => player.id),
    };
  }

  const draft = structuredClone(state);
  const winner = draft.players.find((player) => player.id !== forfeiterId);
  if (winner === undefined) {
    throw new Error(`Unknown player: ${forfeiterId}`);
  }

  const award = handPoints + bonusPoints;
  winner.score += award;

  const scores: Record<string, number> = {};
  for (const player of draft.players) {
    scores[player.id] = player.score;
  }
  const hands: Record<string, Card[]> = {
    [winner.id]: [],
    [forfeiterId]: forfeiter.hand.map((card) => ({ ...card })),
  };
  const result: RoundResult = {
    round: draft.round,
    winnerId: winner.id,
    roundPoints: award,
    scores,
    hands,
    matchWinnerId: winner.id,
  };

  draft.phase = 'matchOver';
  draft.currentPlayerId = winner.id;
  draft.turn = { hasDrawn: false, drawnCardId: null };
  draft.pending = null;
  draft.unoWindow = null;
  draft.armedUno = false;
  draft.jumpInOpen = false;
  draft.roundResult = result;

  return {
    state: draft,
    events: [{ type: 'roundEnded', result: structuredClone(result) }],
    handPoints,
    remainingPlayerIds: [winner.id],
  };
}
