import type { Card, Color } from '@uno/protocol';

export type HandSheet = { kind: 'color'; cardId: string };

export interface HandUiState {
  selectedCardId: string | null;
  sheet: null | HandSheet;
}

export type HandEvent =
  | { type: 'tapCard'; cardId: string }
  | { type: 'pickColor'; color: Color }
  | { type: 'dismissSheet' };

export interface HandContext {
  hand: Card[];
  playableIds: readonly string[];
}

export interface PlayCommand {
  type: 'playCard';
  cardId: string;
  chosenColor?: Color;
}

export interface HandTransition {
  state: HandUiState;
  command: PlayCommand | null;
}

export function initialHandUi(): HandUiState {
  return { selectedCardId: null, sheet: null };
}

function isPlayable(cardId: string, context: HandContext): boolean {
  return context.playableIds.includes(cardId);
}

function requiresColorChoice(card: Card): boolean {
  return card.kind === 'wild' || card.kind === 'wild4';
}

export function nextHandUi(
  state: HandUiState,
  event: HandEvent,
  context: HandContext,
): HandTransition {
  switch (event.type) {
    case 'tapCard': {
      if (state.sheet !== null) {
        return { state, command: null };
      }
      const cardId = event.cardId;
      const card = context.hand.find((handCard) => handCard.id === cardId);
      if (card === undefined || !isPlayable(cardId, context)) {
        return { state, command: null };
      }
      if (state.selectedCardId !== cardId) {
        return {
          state: { selectedCardId: cardId, sheet: null },
          command: null,
        };
      }
      if (requiresColorChoice(card)) {
        return {
          state: {
            selectedCardId: cardId,
            sheet: { kind: 'color', cardId },
          },
          command: null,
        };
      }
      return {
        state: initialHandUi(),
        command: { type: 'playCard', cardId },
      };
    }
    case 'pickColor': {
      if (state.sheet === null || state.sheet.kind !== 'color') {
        return { state, command: null };
      }
      return {
        state: initialHandUi(),
        command: {
          type: 'playCard',
          cardId: state.sheet.cardId,
          chosenColor: event.color,
        },
      };
    }
    case 'dismissSheet': {
      if (state.sheet === null) {
        return { state, command: null };
      }
      return { state: initialHandUi(), command: null };
    }
  }
}

export function reconcileHandUi(
  state: HandUiState,
  context: { hand: Card[]; playableIds: readonly string[] },
): HandUiState {
  const handIds = new Set(context.hand.map((card) => card.id));

  const selectedCardId =
    state.selectedCardId !== null && handIds.has(state.selectedCardId)
      ? state.selectedCardId
      : null;

  let sheet = state.sheet;
  if (
    sheet !== null &&
    (!handIds.has(sheet.cardId) || !context.playableIds.includes(sheet.cardId))
  ) {
    sheet = null;
  }

  if (
    selectedCardId === state.selectedCardId &&
    sheet === state.sheet
  ) {
    return state;
  }

  return { selectedCardId, sheet };
}
