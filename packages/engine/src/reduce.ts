import { cardMatches } from './matching';
import { playerAfter } from './players';
import { takeCards } from './piles';
import { finishRound } from './round';
import type {
  Action,
  Color,
  EngineError,
  EngineEvent,
  ErrorCode,
  GameState,
  ReduceResult,
} from './types';

const COLORS: readonly Color[] = ['red', 'yellow', 'green', 'blue'];

function isColor(value: unknown): value is Color {
  return typeof value === 'string' && (COLORS as readonly string[]).includes(value);
}

function fail(code: ErrorCode, message: string): ReduceResult {
  const error: EngineError = { code, message };
  return { ok: false, error };
}

function resetTurn(): { hasDrawn: boolean; drawnCardId: string | null } {
  return { hasDrawn: false, drawnCardId: null };
}

export function reduce(state: GameState, actorId: string, action: Action): ReduceResult {
  const draft = structuredClone(state);
  const events: EngineEvent[] = [];

  if (state.phase !== 'playing') {
    return fail('wrong_phase', `Cannot act during phase: ${state.phase}`);
  }
  if (!state.players.some((player) => player.id === actorId)) {
    return fail('unknown_player', `Unknown player: ${actorId}`);
  }

  switch (action.type) {
    case 'chooseColor': {
      if (state.pending === null || state.pending.kind !== 'chooseColor') {
        return fail('not_pending', 'No color choice is pending');
      }
      if (state.pending.playerId !== actorId) {
        return fail('not_your_turn', `Player ${state.pending.playerId} must choose a color`);
      }
      if (!isColor(action.color)) {
        return fail('color_required', 'A valid color is required');
      }

      draft.activeColor = action.color;
      draft.pending = null;
      events.push({ type: 'colorChosen', playerId: actorId, color: action.color });
      return { ok: true, state: draft, events };
    }

    case 'playCard': {
      if (state.currentPlayerId !== actorId) {
        return fail('not_your_turn', `It is ${state.currentPlayerId}'s turn`);
      }
      if (state.pending !== null) {
        return fail('illegal_action', 'Cannot play a card while an action is pending');
      }

      const player = draft.players.find((p) => p.id === actorId);
      if (player === undefined) {
        return fail('unknown_player', `Unknown player: ${actorId}`);
      }
      const cardIndex = player.hand.findIndex((card) => card.id === action.cardId);
      if (cardIndex === -1) {
        return fail('illegal_action', `Card not in hand: ${action.cardId}`);
      }
      const playedCard = player.hand[cardIndex];

      if (playedCard.kind !== 'number' && playedCard.kind !== 'wild') {
        return fail('illegal_action', `Card kind not supported yet: ${playedCard.kind}`);
      }
      if (state.turn.hasDrawn && state.turn.drawnCardId !== playedCard.id) {
        return fail('illegal_action', 'Only the drawn card may be played this turn');
      }
      if (!cardMatches(state, playedCard)) {
        return fail('illegal_action', 'Card does not match the active pile');
      }
      if (playedCard.kind === 'wild' && !isColor(action.chosenColor)) {
        return fail('color_required', 'Wild requires a valid chosenColor');
      }

      const [removed] = player.hand.splice(cardIndex, 1);
      draft.discardPile.push(removed);

      if (removed.kind === 'wild') {
        draft.activeColor = action.chosenColor as Color;
        events.push({
          type: 'cardPlayed',
          playerId: actorId,
          card: { ...removed },
          chosenColor: action.chosenColor as Color,
        });
      } else {
        draft.activeColor = removed.color;
        events.push({ type: 'cardPlayed', playerId: actorId, card: { ...removed } });
      }

      if (player.hand.length === 0) {
        finishRound(draft, actorId, 0);
        events.push({ type: 'roundEnded', result: structuredClone(draft.roundResult!) });
      } else {
        draft.currentPlayerId = playerAfter(draft.players, actorId, draft.direction);
        draft.turn = resetTurn();
        events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
      }
      return { ok: true, state: draft, events };
    }

    case 'drawCard': {
      if (state.currentPlayerId !== actorId) {
        return fail('not_your_turn', `It is ${state.currentPlayerId}'s turn`);
      }
      if (state.pending !== null) {
        return fail('illegal_action', 'Cannot draw while an action is pending');
      }
      if (state.turn.hasDrawn) {
        return fail('illegal_action', 'Already drew this turn');
      }

      const player = draft.players.find((p) => p.id === actorId);
      if (player === undefined) {
        return fail('unknown_player', `Unknown player: ${actorId}`);
      }

      const { piles, cards } = takeCards(
        {
          drawPile: draft.drawPile,
          discardPile: draft.discardPile,
          rngState: draft.rngState,
        },
        1,
      );
      draft.drawPile = piles.drawPile;
      draft.discardPile = piles.discardPile;
      draft.rngState = piles.rngState;

      if (cards.length > 0) {
        player.hand.push(...cards);
        events.push({
          type: 'cardsDrawn',
          playerId: actorId,
          cards: cards.map((card) => ({ ...card })),
        });
      }

      const drawnCard = cards[0];
      if (drawnCard !== undefined && cardMatches(draft, drawnCard)) {
        draft.turn = { hasDrawn: true, drawnCardId: drawnCard.id };
      } else {
        draft.currentPlayerId = playerAfter(draft.players, actorId, draft.direction);
        draft.turn = resetTurn();
        events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
      }
      return { ok: true, state: draft, events };
    }

    case 'passTurn': {
      if (state.currentPlayerId !== actorId) {
        return fail('not_your_turn', `It is ${state.currentPlayerId}'s turn`);
      }
      if (state.pending !== null) {
        return fail('illegal_action', 'Cannot pass while an action is pending');
      }
      if (!state.turn.hasDrawn) {
        return fail('illegal_action', 'Cannot pass without drawing first');
      }

      draft.currentPlayerId = playerAfter(draft.players, actorId, draft.direction);
      draft.turn = resetTurn();
      events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
      return { ok: true, state: draft, events };
    }

    case 'callUno':
    case 'catchUno':
    case 'acceptPenalty':
    case 'challengeWild4':
      return fail('illegal_action', `Action not supported yet: ${action.type}`);
  }
}
