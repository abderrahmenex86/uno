import {
  isCardPlayableForHand,
  isJumpInEligibleCard,
  isJumpInLegal,
  isStackableKind,
  stackableKinds,
} from './matching';
import { playerAfter } from './players';
import { takeCards } from './piles';
import { finishRound } from './round';
import type {
  Action,
  Card,
  CardKind,
  Color,
  EngineError,
  EngineEvent,
  ErrorCode,
  GameState,
  Pending,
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

function beginAction(draft: GameState): void {
  draft.unoWindow = null;
  draft.armedUno = false;
  draft.jumpInOpen = false;
}

function advanceAfterSimpleCard(
  draft: GameState,
  actorId: string,
  kind: CardKind,
  events: EngineEvent[],
): void {
  switch (kind) {
    case 'number':
    case 'wild': {
      draft.currentPlayerId = playerAfter(draft.players, actorId, draft.direction);
      break;
    }

    case 'skip': {
      const skippedId = playerAfter(draft.players, actorId, draft.direction);
      draft.currentPlayerId = playerAfter(draft.players, skippedId, draft.direction);
      break;
    }

    case 'reverse': {
      const newDirection: 1 | -1 = draft.direction === 1 ? -1 : 1;
      draft.direction = newDirection;
      draft.currentPlayerId =
        draft.players.length === 2
          ? actorId
          : playerAfter(draft.players, actorId, newDirection);
      break;
    }

    default:
      throw new Error(`Unexpected simple card kind: ${kind}`);
  }
  draft.turn = resetTurn();
  events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
}

function resolveJumpInPlay(
  draft: GameState,
  actorId: string,
  cardId: string,
  events: EngineEvent[],
): void {
  const player = draft.players.find((p) => p.id === actorId);
  if (player === undefined) {
    throw new Error(`Unknown player: ${actorId}`);
  }
  const cardIndex = player.hand.findIndex((card) => card.id === cardId);
  if (cardIndex === -1) {
    throw new Error(`Card not in hand: ${cardId}`);
  }

  beginAction(draft);
  const [removed] = player.hand.splice(cardIndex, 1);
  draft.discardPile.push(removed);
  draft.activeColor = removed.color;
  draft.turn = resetTurn();
  draft.lastActorId = actorId;
  events.push({
    type: 'cardPlayed',
    playerId: actorId,
    card: { ...removed },
    jumpIn: true,
  });

  if (player.hand.length === 0) {
    draft.jumpInOpen = false;
    finishRound(draft, actorId, 0);
    events.push({ type: 'roundEnded', result: structuredClone(draft.roundResult!) });
    return;
  }

  resolveUnoAfterPlay(draft, actorId, false, events);
  advanceAfterSimpleCard(draft, actorId, removed.kind, events);
  draft.jumpInOpen =
    draft.config.jumpIn && isJumpInEligibleCard(removed, draft.config);
}

function resolveUnoAfterPlay(
  draft: GameState,
  actorId: string,
  wasArmed: boolean,
  events: EngineEvent[],
): void {
  if (!draft.config.callUno) return;
  const player = draft.players.find((p) => p.id === actorId);
  if (player === undefined || player.hand.length !== 1) return;
  if (wasArmed) {
    events.push({ type: 'unoCalled', playerId: actorId });
  } else {
    draft.unoWindow = { playerId: actorId };
    events.push({ type: 'unoWindowOpened', playerId: actorId });
  }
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

function hasStackableCard(
  hand: readonly Card[],
  topKind: 'draw2' | 'wild4',
  config: GameState['config'],
): boolean {
  const kinds = stackableKinds(topKind, config);
  return hand.some((card) => isStackableKind(card.kind, kinds));
}

function applyPenaltyAccept(
  draft: GameState,
  responderId: string,
  count: number,
  events: EngineEvent[],
): void {
  const drawn = drawFor(draft, responderId, count);
  draft.pending = null;
  draft.currentPlayerId = playerAfter(draft.players, responderId, draft.direction);
  draft.turn = resetTurn();
  if (drawn.length > 0) {
    events.push({ type: 'cardsDrawn', playerId: responderId, cards: drawn });
  }
  events.push({ type: 'penaltyAccepted', playerId: responderId, count });
  events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
}

export function reduce(state: GameState, actorId: string, action: Action): ReduceResult {
  const rawAction: unknown = action;
  if (
    typeof rawAction !== 'object' ||
    rawAction === null ||
    typeof (rawAction as { type?: unknown }).type !== 'string'
  ) {
    return fail('illegal_action', 'Unknown action type');
  }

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

      beginAction(draft);
      draft.activeColor = action.color;
      draft.pending = null;
      events.push({ type: 'colorChosen', playerId: actorId, color: action.color });
      return { ok: true, state: draft, events };
    }

    case 'playCard': {
      const player = draft.players.find((p) => p.id === actorId);
      if (player === undefined) {
        return fail('unknown_player', `Unknown player: ${actorId}`);
      }

      if (state.currentPlayerId !== actorId) {
        const jumpCard = player.hand.find((card) => card.id === action.cardId);
        if (jumpCard === undefined || !isJumpInLegal(state, actorId, jumpCard)) {
          return fail('illegal_action', 'Not a legal jump-in play');
        }
        resolveJumpInPlay(draft, actorId, action.cardId, events);
        return { ok: true, state: draft, events };
      }

      const wasArmed = state.armedUno;

      if (state.pending !== null) {
        if (state.pending.kind !== 'penalty') {
          return fail('illegal_action', 'Cannot play a card while an action is pending');
        }
        if (state.pending.responderId !== actorId) {
          return fail(
            'not_your_turn',
            `Player ${state.pending.responderId} must respond to the penalty`,
          );
        }
        const stackIndex = player.hand.findIndex((card) => card.id === action.cardId);
        if (stackIndex === -1) {
          return fail('illegal_action', `Card not in hand: ${action.cardId}`);
        }
        const stackCard = player.hand[stackIndex];
        if (!isStackableKind(stackCard.kind, stackableKinds(state.pending.topKind, state.config))) {
          return fail('illegal_action', 'Card cannot be stacked on the pending penalty');
        }
        if (stackCard.kind === 'wild4' && !isColor(action.chosenColor)) {
          return fail('color_required', 'Wild Draw Four requires a valid chosenColor');
        }

        const pending = state.pending;
        beginAction(draft);
        const [removed] = player.hand.splice(stackIndex, 1);
        draft.discardPile.push(removed);
        draft.lastActorId = actorId;
        const addedCount = removed.kind === 'wild4' ? 4 : 2;
        const topKind: 'draw2' | 'wild4' = removed.kind === 'wild4' ? 'wild4' : 'draw2';
        const count = pending.count + addedCount;
        draft.activeColor =
          removed.kind === 'wild4' ? (action.chosenColor as Color) : removed.color;
        if (removed.kind === 'wild4') {
          events.push({
            type: 'cardStacked',
            playerId: actorId,
            card: { ...removed },
            count,
            topKind,
            chosenColor: action.chosenColor as Color,
          });
        } else {
          events.push({
            type: 'cardStacked',
            playerId: actorId,
            card: { ...removed },
            count,
            topKind,
          });
        }

        if (player.hand.length === 0) {
          draft.pending = null;
          finishRound(draft, actorId, count);
          events.push({ type: 'roundEnded', result: structuredClone(draft.roundResult!) });
          return { ok: true, state: draft, events };
        }

        resolveUnoAfterPlay(draft, actorId, wasArmed, events);

        const newResponderId = playerAfter(draft.players, actorId, draft.direction);
        const newResponder = draft.players.find((p) => p.id === newResponderId);
        if (newResponder === undefined) {
          throw new Error(`Unknown player: ${newResponderId}`);
        }
        if (hasStackableCard(newResponder.hand, topKind, draft.config)) {
          draft.pending = {
            kind: 'penalty',
            responderId: newResponderId,
            count,
            topKind,
          };
          draft.currentPlayerId = newResponderId;
          draft.turn = resetTurn();
          events.push({
            type: 'penaltyCreated',
            responderId: newResponderId,
            count,
            topKind,
            challengeable: false,
          });
          events.push({ type: 'turnChanged', currentPlayerId: newResponderId });
        } else {
          applyPenaltyAccept(draft, newResponderId, count, events);
        }
        return { ok: true, state: draft, events };
      }
      const cardIndex = player.hand.findIndex((card) => card.id === action.cardId);
      if (cardIndex === -1) {
        return fail('illegal_action', `Card not in hand: ${action.cardId}`);
      }
      const playedCard = player.hand[cardIndex];

      if (state.turn.hasDrawn && state.turn.drawnCardId !== playedCard.id) {
        return fail('illegal_action', 'Only the drawn card may be played this turn');
      }
      if (!isCardPlayableForHand(state, actorId, playedCard)) {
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

      const isSevenZero =
        state.config.sevenZero &&
        playedCard.kind === 'number' &&
        (playedCard.value === 0 || playedCard.value === 7);
      let swapTargetId: string | null = null;
      if (isSevenZero && playedCard.value === 7) {
        if (state.players.length === 2) {
          const opponent = state.players.find((p) => p.id !== actorId);
          if (opponent === undefined) {
            throw new Error(`No swap target for player: ${actorId}`);
          }
          swapTargetId = opponent.id;
        } else {
          if (action.swapTargetId === undefined) {
            return fail(
              'swap_target_required',
              'Playing a 7 with 7-0 requires swapTargetId',
            );
          }
          const target = state.players.find((p) => p.id === action.swapTargetId);
          if (action.swapTargetId === actorId || target === undefined) {
            return fail(
              'invalid_swap_target',
              `Invalid swap target: ${action.swapTargetId}`,
            );
          }
          swapTargetId = target.id;
        }
      }

      beginAction(draft);

      const previousActiveColor = state.activeColor;
      const [removed] = player.hand.splice(cardIndex, 1);
      draft.discardPile.push(removed);
      draft.lastActorId = actorId;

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

      if (isSevenZero) {
        if (playedCard.value === 7) {
          const target = draft.players.find((p) => p.id === swapTargetId);
          if (target === undefined) {
            throw new Error(`Unknown swap target: ${String(swapTargetId)}`);
          }
          const actorHand = player.hand;
          player.hand = target.hand;
          target.hand = actorHand;
          events.push({ type: 'handsSwapped', actorId, targetId: target.id });
        } else {
          const hands = draft.players.map((p) => p.hand);
          const playerCount = draft.players.length;
          for (let i = 0; i < playerCount; i += 1) {
            const sourceIndex = (i - draft.direction + playerCount) % playerCount;
            draft.players[i].hand = hands[sourceIndex];
          }
          events.push({ type: 'handsRotated', direction: draft.direction });
        }
        draft.jumpInOpen = false;
        draft.currentPlayerId = playerAfter(draft.players, actorId, draft.direction);
        draft.turn = resetTurn();
        events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
        return { ok: true, state: draft, events };
      }

      if (player.hand.length === 0) {
        const bonusDrawCount =
          removed.kind === 'draw2' ? 2 : removed.kind === 'wild4' ? 4 : 0;
        finishRound(draft, actorId, bonusDrawCount);
        events.push({ type: 'roundEnded', result: structuredClone(draft.roundResult!) });
        return { ok: true, state: draft, events };
      }

      resolveUnoAfterPlay(draft, actorId, wasArmed, events);

      switch (removed.kind) {
        case 'number':
        case 'wild':
        case 'skip':
        case 'reverse': {
          advanceAfterSimpleCard(draft, actorId, removed.kind, events);
          break;
        }

        case 'draw2':
        case 'wild4': {
          const nextId = playerAfter(draft.players, actorId, draft.direction);
          const responder = draft.players.find((p) => p.id === nextId);
          if (responder === undefined) {
            throw new Error(`Unknown player: ${nextId}`);
          }
          const topKind: 'draw2' | 'wild4' = removed.kind === 'wild4' ? 'wild4' : 'draw2';
          const count = topKind === 'wild4' ? 4 : 2;
          const challengeable = topKind === 'wild4' && draft.config.challengeWild4;
          if (hasStackableCard(responder.hand, topKind, draft.config) || challengeable) {
            const pending: Extract<Pending, { kind: 'penalty' }> = {
              kind: 'penalty',
              responderId: nextId,
              count,
              topKind,
            };
            if (challengeable) {
              const guilty = player.hand.some((card) => card.color === previousActiveColor);
              pending.challenge = { sourceId: actorId, guilty };
            }
            draft.pending = pending;
            draft.currentPlayerId = nextId;
            draft.turn = resetTurn();
            events.push({
              type: 'penaltyCreated',
              responderId: nextId,
              count,
              topKind,
              challengeable,
            });
            events.push({ type: 'turnChanged', currentPlayerId: nextId });
          } else {
            applyPenaltyAccept(draft, nextId, count, events);
          }
          break;
        }
      }
      draft.jumpInOpen =
        draft.config.jumpIn && isJumpInEligibleCard(removed, draft.config);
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

      beginAction(draft);

      const cards: Card[] = [];
      for (;;) {
        const { piles, cards: drawn } = takeCards(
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

        const drawnCard = drawn[0];
        if (drawnCard === undefined) break;
        player.hand.push(drawnCard);
        cards.push(drawnCard);
        if (!draft.config.drawUntilPlayable) break;
        if (isCardPlayableForHand(draft, actorId, drawnCard)) break;
      }

      if (cards.length > 0) {
        events.push({
          type: 'cardsDrawn',
          playerId: actorId,
          cards: cards.map((card) => ({ ...card })),
        });
      }

      const drawnCard = cards[cards.length - 1];
      if (
        drawnCard !== undefined &&
        isCardPlayableForHand(draft, actorId, drawnCard)
      ) {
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

      beginAction(draft);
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

      beginAction(draft);
      applyPenaltyAccept(draft, actorId, pending.count, events);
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
      beginAction(draft);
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

    case 'callUno': {
      if (!state.config.callUno) {
        return fail('illegal_action', 'Calling UNO is disabled');
      }
      if (state.unoWindow?.playerId === actorId) {
        draft.unoWindow = null;
        draft.jumpInOpen = false;
        events.push({ type: 'unoCalled', playerId: actorId });
        return { ok: true, state: draft, events };
      }
      const actor = draft.players.find((p) => p.id === actorId);
      if (actor === undefined) {
        return fail('unknown_player', `Unknown player: ${actorId}`);
      }
      if (
        actorId === state.currentPlayerId &&
        state.pending === null &&
        !state.turn.hasDrawn &&
        actor.hand.length === 2
      ) {
        draft.jumpInOpen = false;
        if (!state.armedUno) {
          draft.armedUno = true;
          events.push({ type: 'unoArmed', playerId: actorId });
        }
        return { ok: true, state: draft, events };
      }
      return fail('illegal_action', 'Cannot call UNO at this time');
    }

    case 'catchUno': {
      if (!state.config.callUno) {
        return fail('illegal_action', 'Calling UNO is disabled');
      }
      const window = state.unoWindow;
      if (window === null) {
        return fail('illegal_action', 'No UNO window is open');
      }
      if (window.playerId === actorId) {
        return fail('illegal_action', 'Cannot catch your own UNO');
      }
      draft.unoWindow = null;
      draft.jumpInOpen = false;
      const drawn = drawFor(draft, window.playerId, 2);
      if (drawn.length > 0) {
        events.push({ type: 'cardsDrawn', playerId: window.playerId, cards: drawn });
      }
      events.push({
        type: 'unoCaught',
        targetId: window.playerId,
        catcherId: actorId,
        count: 2,
      });
      return { ok: true, state: draft, events };
    }

    default:
      return fail('illegal_action', 'Unknown action type');
  }
}
