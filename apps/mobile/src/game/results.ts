import type { Card, RoomView } from '@uno/protocol';
import { cardPoints } from '@uno/engine';

export interface ResultRow {
  playerId: string;
  name: string;
  isWinner: boolean;
  remainingCards: Card[];
  handPoints: number;
  totalScore: number;
}

export interface ResultSummary {
  winnerId: string;
  winnerName: string;
  roundPoints: number;
  rows: ResultRow[];
  isSingleRound: boolean;
  matchWinnerId: string | null;
}

export function summarizeResult(view: RoomView): ResultSummary | null {
  const roundResult = view.game?.roundResult ?? null;
  if (roundResult === null) {
    return null;
  }

  const rows: ResultRow[] = view.players.map((player) => {
    const remainingCards = roundResult.hands[player.id] ?? [];
    return {
      playerId: player.id,
      name: player.name,
      isWinner: player.id === roundResult.winnerId,
      remainingCards,
      handPoints: remainingCards.reduce(
        (total, card) => total + cardPoints(card),
        0,
      ),
      totalScore: roundResult.scores[player.id] ?? 0,
    };
  });

  const winner = view.players.find(
    (player) => player.id === roundResult.winnerId,
  );

  return {
    winnerId: roundResult.winnerId,
    winnerName: winner?.name ?? 'Player',
    roundPoints: roundResult.roundPoints,
    rows,
    isSingleRound: view.settings.matchMode === 'single',
    matchWinnerId: roundResult.matchWinnerId ?? null,
  };
}
