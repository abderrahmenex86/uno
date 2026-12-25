import { cardMatches } from './matching';
import { playerAfter } from './players';
import { takeCards } from './piles';
import { finishRound } from './round';
import type {
  Action,
  Card,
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

function drawFor(draft: GameState, playerId: string, count: number): Card[] {
  const player = draft.players.find((p) => p.id === playerId);
  if (player === undefined) {
    throw new Error(`Unknown player: ${playerId}`);
  }
  const { piles, cards } = takeCards(
    {
      drawPile: draft.drawPile,
      discardPile: draft.discardPile,
      rngState: draft.rngState,
    },
    count,
  );
  draft.drawPile = piles.drawPile;
  draft.discardPile = piles.discardPile;
  draft.rngState = piles.rngState;
  player.hand.push(...cards);
  return cards.map((card) => ({ ...card }));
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

      if (state.turn.hasDrawn && state.turn.drawnCardId !== playedCard.id) {
        return fail('illegal_action', 'Only the drawn card may be played this turn');
      }
      if (!cardMatches(state, playedCard, player.hand)) {
        return fail('illegal_action', 'Card does not match the active pile');
      }
      const requiresColor = playedCard.kind === 'wild' || playedCard.kind === 'wild4';
      if (requiresColor && !isColor(action.chosenColor)) {
        return fail(
          'color_required',
          playedCard.kind === 'wild4'
            ? 'Wild Draw Four requires a valid chosenColor'
            : 'Wild requires a valid chosenColor',
        );
      }

      const previousActiveColor = state.activeColor;
      const [removed] = player.hand.splice(cardIndex, 1);
      draft.discardPile.push(removed);

      if (removed.kind === 'wild' || removed.kind === 'wild4') {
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
        const bonusDrawCount =
          removed.kind === 'draw2' ? 2 : removed.kind === 'wild4' ? 4 : 0;
        finishRound(draft, actorId, bonusDrawCount);
        events.push({ type: 'roundEnded', result: structuredClone(draft.roundResult!) });
        return { ok: true, state: draft, events };
      }

      switch (removed.kind) {
        case 'number':
        case 'wild': {
          draft.currentPlayerId = playerAfter(draft.players, actorId, draft.direction);
          draft.turn = resetTurn();
          events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
          break;
        }

        case 'skip': {
          const skippedId = playerAfter(draft.players, actorId, draft.direction);
          draft.currentPlayerId = playerAfter(draft.players, skippedId, draft.direction);
          draft.turn = resetTurn();
          events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
          break;
        }

        case 'reverse': {
          const newDirection: 1 | -1 = draft.direction === 1 ? -1 : 1;
          draft.direction = newDirection;
          draft.currentPlayerId =
            draft.players.length === 2
              ? actorId
              : playerAfter(draft.players, actorId, newDirection);
          draft.turn = resetTurn();
          events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
          break;
        }

        case 'draw2': {
          const nextId = playerAfter(draft.players, actorId, draft.direction);
          const drawn = drawFor(draft, nextId, 2);
          if (drawn.length > 0) {
            events.push({ type: 'cardsDrawn', playerId: nextId, cards: drawn });
          }
          draft.currentPlayerId = playerAfter(draft.players, nextId, draft.direction);
          draft.turn = resetTurn();
          events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
          break;
        }

        case 'wild4': {
          const nextId = playerAfter(draft.players, actorId, draft.direction);
          if (draft.config.challengeWild4) {
            const guilty = player.hand.some((card) => card.color === previousActiveColor);
            draft.pending = {
              kind: 'penalty',
              responderId: nextId,
              count: 4,
              topKind: 'wild4',
              challenge: { sourceId: actorId, guilty },
            };
            draft.currentPlayerId = nextId;
            draft.turn = resetTurn();
            events.push({
              type: 'penaltyCreated',
              responderId: nextId,
              count: 4,
              topKind: 'wild4',
              challengeable: true,
            });
            events.push({ type: 'turnChanged', currentPlayerId: nextId });
          } else {
            const drawn = drawFor(draft, nextId, 4);
            if (drawn.length > 0) {
              events.push({ type: 'cardsDrawn', playerId: nextId, cards: drawn });
            }
            draft.currentPlayerId = playerAfter(draft.players, nextId, draft.direction);
            draft.turn = resetTurn();
            events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
          }
          break;
        }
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
      if (drawnCard !== undefined && cardMatches(draft, drawnCard, player.hand)) {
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

    case 'acceptPenalty': {
      const pending = state.pending;
      if (pending === null || pending.kind !== 'penalty') {
        return fail('not_pending', 'No penalty is pending');
      }
      if (pending.responderId !== actorId) {
        return fail('not_your_turn', `Player ${pending.responderId} must respond to the penalty`);
      }

      const drawn = drawFor(draft, actorId, pending.count);
      draft.pending = null;
      draft.currentPlayerId = playerAfter(draft.players, actorId, draft.direction);
      draft.turn = resetTurn();
      if (drawn.length > 0) {
        events.push({ type: 'cardsDrawn', playerId: actorId, cards: drawn });
      }
      events.push({ type: 'penaltyAccepted', playerId: actorId, count: pending.count });
      events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
      return { ok: true, state: draft, events };
    }

    case 'challengeWild4': {
      const pending = state.pending;
      if (pending === null || pending.kind !== 'penalty' || pending.challenge === undefined) {
        return fail('not_pending', 'No challengeable Wild Draw Four penalty is pending');
      }
      if (pending.responderId !== actorId) {
        return fail('not_your_turn', `Player ${pending.responderId} must respond to the penalty`);
      }

      const { sourceId, guilty } = pending.challenge;
      const source = draft.players.find((p) => p.id === sourceId);
      if (source === undefined) {
        return fail('unknown_player', `Unknown player: ${sourceId}`);
      }
      const revealed = source.hand.map((card) => ({ ...card }));
      draft.pending = null;

      if (guilty) {
        const drawn = drawFor(draft, sourceId, 4);
        if (drawn.length > 0) {
          events.push({ type: 'cardsDrawn', playerId: sourceId, cards: drawn });
        }
        events.push({
          type: 'challengeResolved',
          challengerId: actorId,
          sourceId,
          guilty: true,
          drawn: 4,
          revealedHand: revealed,
        });
        draft.currentPlayerId = actorId;
        draft.turn = resetTurn();
        events.push({ type: 'turnChanged', currentPlayerId: actorId });
      } else {
        const drawn = drawFor(draft, actorId, 6);
        if (drawn.length > 0) {
          events.push({ type: 'cardsDrawn', playerId: actorId, cards: drawn });
        }
        events.push({
          type: 'challengeResolved',
          challengerId: actorId,
          sourceId,
          guilty: false,
          drawn: 6,
          revealedHand: revealed,
        });
        draft.currentPlayerId = playerAfter(draft.players, actorId, draft.direction);
        draft.turn = resetTurn();
        events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
      }
      return { ok: true, state: draft, events };
    }

    case 'callUno':
    case 'catchUno':
      return fail('illegal_action', `Action not supported yet: ${action.type}`);
  }
}
