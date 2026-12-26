import type { Card } from '@uno/protocol';

import {
  initialHandUi,
  nextHandUi,
  reconcileHandUi,
  type HandContext,
  type HandUiState,
} from '@/game/handInteraction';

const red5: Card = { id: 'red5', kind: 'number', color: 'red', value: 5 };
const red7: Card = { id: 'red7', kind: 'number', color: 'red', value: 7 };
const blue7: Card = { id: 'blue7', kind: 'number', color: 'blue', value: 7 };
const blue0: Card = { id: 'blue0', kind: 'number', color: 'blue', value: 0 };
const wild: Card = { id: 'wild', kind: 'wild', color: null, value: null };
const wild4: Card = { id: 'wild4', kind: 'wild4', color: null, value: null };
const blueSkip: Card = { id: 'blueSkip', kind: 'skip', color: 'blue', value: null };
const draw2: Card = { id: 'draw2', kind: 'draw2', color: 'red', value: null };

function context(overrides: Partial<HandContext> = {}): HandContext {
  const hand = overrides.hand ?? [red5, blue7, wild, wild4, blueSkip];
  return {
    hand,
    playableIds: overrides.playableIds ?? hand.map((card) => card.id),
    sevenZero: false,
    playerCount: 2,
    ...overrides,
  };
}

function tap(state: HandUiState, cardId: string, ctx: HandContext) {
  return nextHandUi(state, { type: 'tapCard', cardId }, ctx);
}

function doubleTap(cardId: string, ctx: HandContext) {
  const first = tap(initialHandUi(), cardId, ctx);
  const second = tap(first.state, cardId, ctx);
  return { first, second };
}

describe('handInteraction', () => {
  it('starts with nothing selected and no sheet', () => {
    expect(initialHandUi()).toEqual({ selectedCardId: null, sheet: null });
  });

  describe('tapCard', () => {
    it('selects a playable card on the first tap without sending a command', () => {
      const result = tap(initialHandUi(), 'red5', context());

      expect(result.command).toBeNull();
      expect(result.state).toEqual({ selectedCardId: 'red5', sheet: null });
    });

    it('plays a selected non-wild numeric card on the second tap and clears state', () => {
      const first = tap(initialHandUi(), 'red5', context());
      const second = tap(first.state, 'red5', context());

      expect(second.command).toEqual({ type: 'playCard', cardId: 'red5' });
      expect(second.command).not.toHaveProperty('chosenColor');
      expect(second.command).not.toHaveProperty('swapTargetId');
      expect(second.state).toEqual({ selectedCardId: null, sheet: null });
    });

    it('sends nothing on a third tap after the play cleared selection', () => {
      const ctx = context();
      const first = tap(initialHandUi(), 'red5', ctx);
      const second = tap(first.state, 'red5', ctx);
      const third = tap(second.state, 'red5', ctx);

      expect(third.command).toBeNull();
      expect(third.state).toEqual({ selectedCardId: 'red5', sheet: null });
    });

    it('moves selection when another playable card is tapped', () => {
      const ctx = context();
      const first = tap(initialHandUi(), 'red5', ctx);
      const moved = tap(first.state, 'blueSkip', ctx);

      expect(moved.command).toBeNull();
      expect(moved.state).toEqual({ selectedCardId: 'blueSkip', sheet: null });
    });

    it('ignores taps on unplayable cards, even with a selection active', () => {
      const ctx = context({ playableIds: ['red5'] });

      const fromEmpty = tap(initialHandUi(), 'blue7', ctx);
      expect(fromEmpty).toEqual({
        state: { selectedCardId: null, sheet: null },
        command: null,
      });

      const selected = tap(initialHandUi(), 'red5', ctx);
      const ignored = tap(selected.state, 'blue7', ctx);
      expect(ignored).toEqual({
        state: { selectedCardId: 'red5', sheet: null },
        command: null,
      });
    });

    it('ignores card taps while a sheet is open', () => {
      const ctx = context();
      const opened = doubleTap('wild', ctx).second.state;

      expect(opened.sheet).toEqual({ kind: 'color', cardId: 'wild' });

      const ignored = tap(opened, 'red5', ctx);
      expect(ignored.state).toEqual(opened);
      expect(ignored.command).toBeNull();
    });

    it('opens the color sheet on the second tap of a wild card without a command', () => {
      const result = doubleTap('wild', context());

      expect(result.first.command).toBeNull();
      expect(result.second.command).toBeNull();
      expect(result.second.state.sheet).toEqual({
        kind: 'color',
        cardId: 'wild',
      });
      expect(result.second.state.selectedCardId).toBe('wild');
    });

    it('opens the color sheet on the second tap of a wild draw four without a command', () => {
      const result = doubleTap('wild4', context());

      expect(result.second.command).toBeNull();
      expect(result.second.state.sheet).toEqual({
        kind: 'color',
        cardId: 'wild4',
      });
    });

    it('plays a non-7 card directly with sevenZero enabled', () => {
      const ctx = context({
        hand: [red5],
        playableIds: ['red5'],
        sevenZero: true,
        playerCount: 4,
      });
      const result = doubleTap('red5', ctx);

      expect(result.second.command).toEqual({
        type: 'playCard',
        cardId: 'red5',
      });
      expect(result.second.state).toEqual({
        selectedCardId: null,
        sheet: null,
      });
    });

    it('opens the swap-target sheet for a 7 with 7-0 in a 3-player game', () => {
      const ctx = context({
        hand: [blue7],
        playableIds: ['blue7'],
        sevenZero: true,
        playerCount: 3,
      });
      const result = doubleTap('blue7', ctx);

      expect(result.second.command).toBeNull();
      expect(result.second.state.sheet).toEqual({
        kind: 'swapTarget',
        cardId: 'blue7',
      });
    });

    it('opens the swap-target sheet for a 7 with 7-0 in a 4-player game', () => {
      const ctx = context({
        hand: [blue7],
        playableIds: ['blue7'],
        sevenZero: true,
        playerCount: 4,
      });
      const result = doubleTap('blue7', ctx);

      expect(result.second.command).toBeNull();
      expect(result.second.state.sheet).toEqual({
        kind: 'swapTarget',
        cardId: 'blue7',
      });
    });

    it('plays a 7 directly with no swapTargetId in a 2-player 7-0 game', () => {
      const ctx = context({
        hand: [blue7],
        playableIds: ['blue7'],
        sevenZero: true,
        playerCount: 2,
      });
      const result = doubleTap('blue7', ctx);

      expect(result.second.command).toEqual({
        type: 'playCard',
        cardId: 'blue7',
      });
      expect(result.second.command).not.toHaveProperty('swapTargetId');
      expect(result.second.state).toEqual({
        selectedCardId: null,
        sheet: null,
      });
    });

    it('plays a 7 directly when 7-0 is off', () => {
      const ctx = context({
        hand: [blue7],
        playableIds: ['blue7'],
        sevenZero: false,
        playerCount: 3,
      });
      const result = doubleTap('blue7', ctx);

      expect(result.second.command).toEqual({
        type: 'playCard',
        cardId: 'blue7',
      });
    });

    it('plays a 0 directly even with 7-0 in a 4-player game', () => {
      const ctx = context({
        hand: [blue0],
        playableIds: ['blue0'],
        sevenZero: true,
        playerCount: 4,
      });
      const result = doubleTap('blue0', ctx);

      expect(result.second.command).toEqual({
        type: 'playCard',
        cardId: 'blue0',
      });
    });
  });

  describe('sheets', () => {
    function colorSheetState(cardId = 'wild'): HandUiState {
      return {
        selectedCardId: cardId,
        sheet: { kind: 'color', cardId },
      };
    }

    it('sends playCard with chosenColor when a color is picked and clears state', () => {
      const result = nextHandUi(
        colorSheetState('wild'),
        { type: 'pickColor', color: 'blue' },
        context(),
      );

      expect(result.command).toEqual({
        type: 'playCard',
        cardId: 'wild',
        chosenColor: 'blue',
      });
      expect(result.state).toEqual({ selectedCardId: null, sheet: null });
    });

    it('works through the same color path for a 4-player stacked wild draw four', () => {
      const ctx = context({
        hand: [red5, wild4, blueSkip],
        playableIds: ['red5', 'wild4'],
        sevenZero: false,
        playerCount: 4,
      });
      const opened = doubleTap('wild4', ctx).second;
      expect(opened.command).toBeNull();
      expect(opened.state.sheet).toEqual({
        kind: 'color',
        cardId: 'wild4',
      });

      const picked = nextHandUi(
        opened.state,
        { type: 'pickColor', color: 'green' },
        ctx,
      );
      expect(picked.command).toEqual({
        type: 'playCard',
        cardId: 'wild4',
        chosenColor: 'green',
      });
      expect(picked.state).toEqual({ selectedCardId: null, sheet: null });
    });

    it('plays a stackable draw two directly with no color sheet', () => {
      const ctx = context({
        hand: [draw2],
        playableIds: ['draw2'],
        sevenZero: false,
        playerCount: 3,
      });
      const result = doubleTap('draw2', ctx);

      expect(result.second.command).toEqual({
        type: 'playCard',
        cardId: 'draw2',
      });
    });

    it('sends swapTargetId when a swap target is picked and clears state', () => {
      const state: HandUiState = {
        selectedCardId: 'blue7',
        sheet: { kind: 'swapTarget', cardId: 'blue7' },
      };
      const result = nextHandUi(
        state,
        { type: 'pickSwapTarget', playerId: 'p2' },
        context({
          hand: [blue7],
          playableIds: ['blue7'],
          sevenZero: true,
          playerCount: 3,
        }),
      );

      expect(result.command).toEqual({
        type: 'playCard',
        cardId: 'blue7',
        swapTargetId: 'p2',
      });
      expect(result.state).toEqual({ selectedCardId: null, sheet: null });
    });

    it('clears sheet and selection on dismissSheet without a command', () => {
      const result = nextHandUi(
        colorSheetState('wild'),
        { type: 'dismissSheet' },
        context(),
      );

      expect(result.command).toBeNull();
      expect(result.state).toEqual({ selectedCardId: null, sheet: null });
    });

    it('ignores pickColor when the open sheet is not a color sheet', () => {
      const state: HandUiState = {
        selectedCardId: 'blue7',
        sheet: { kind: 'swapTarget', cardId: 'blue7' },
      };
      const result = nextHandUi(
        state,
        { type: 'pickColor', color: 'red' },
        context(),
      );

      expect(result).toEqual({ state, command: null });
    });

    it('ignores pickSwapTarget when the open sheet is not a swap-target sheet', () => {
      const state = colorSheetState('wild');
      const result = nextHandUi(
        state,
        { type: 'pickSwapTarget', playerId: 'p2' },
        context(),
      );

      expect(result).toEqual({ state, command: null });
    });

    it('ignores pick events when no sheet is open', () => {
      const state = initialHandUi();

      expect(
        nextHandUi(state, { type: 'pickColor', color: 'red' }, context()),
      ).toEqual({ state, command: null });
      expect(
        nextHandUi(
          state,
          { type: 'pickSwapTarget', playerId: 'p2' },
          context(),
        ),
      ).toEqual({ state, command: null });
    });
  });

  describe('reconcileHandUi', () => {
    const ctx = (overrides: Partial<HandContext> = {}) => ({
      hand: overrides.hand ?? [red5, blue7],
      playableIds: overrides.playableIds ?? ['red5', 'blue7'],
    });

    it('clears selection when the selected card is no longer in hand', () => {
      const state: HandUiState = { selectedCardId: 'red5', sheet: null };
      const result = reconcileHandUi(state, {
        hand: [blue7],
        playableIds: ['blue7'],
      });

      expect(result).toEqual({ selectedCardId: null, sheet: null });
    });

    it('keeps selection when the selected card is still in hand but no longer playable', () => {
      const state: HandUiState = { selectedCardId: 'red5', sheet: null };
      const result = reconcileHandUi(state, ctx({ playableIds: ['blue7'] }));

      expect(result).toBe(state);
      expect(result).toEqual({ selectedCardId: 'red5', sheet: null });
    });

    it('clears an open sheet when its card is absent from hand', () => {
      const state: HandUiState = {
        selectedCardId: 'wild',
        sheet: { kind: 'color', cardId: 'wild' },
      };
      const result = reconcileHandUi(state, ctx());

      expect(result).toEqual({ selectedCardId: null, sheet: null });
    });

    it('clears an open sheet when its card is no longer playable', () => {
      const state: HandUiState = {
        selectedCardId: 'blue7',
        sheet: { kind: 'swapTarget', cardId: 'blue7' },
      };
      const result = reconcileHandUi(state, ctx({ playableIds: ['red5'] }));

      expect(result).toEqual({
        selectedCardId: 'blue7',
        sheet: null,
      });
    });

    it('leaves state unchanged when selection and sheet are still valid', () => {
      const state: HandUiState = {
        selectedCardId: 'red5',
        sheet: { kind: 'color', cardId: 'blue7' },
      };
      const result = reconcileHandUi(state, ctx());

      expect(result).toBe(state);
    });

    it('leaves the empty state unchanged', () => {
      const state = initialHandUi();
      const result = reconcileHandUi(state, ctx());

      expect(result).toBe(state);
    });
  });
});
