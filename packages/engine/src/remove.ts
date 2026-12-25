import { shuffle } from './rng';
import type { EngineEvent, GameState, Player } from './types';

function resetTurn(): { hasDrawn: boolean; drawnCardId: string | null } {
  return { hasDrawn: false, drawnCardId: null };
}

function reassignDealerAfterRemoval(
  draft: GameState,
  removedId: string,
  removedIndex: number,
): void {
  const remaining = draft.players.length;
  if (draft.dealerId !== removedId || remaining === 0) {
    return;
  }
  draft.dealerId = draft.players[(removedIndex - 1 + remaining) % remaining].id;
}

export function removePlayer(
  state: GameState,
  playerId: string,
): { state: GameState; events: EngineEvent[] } {
  const draft = structuredClone(state);
  const events: EngineEvent[] = [];

  const index = draft.players.findIndex((player) => player.id === playerId);
  if (index === -1) {
    return { state: draft, events };
  }

  if (state.phase !== 'playing') {
    draft.players.splice(index, 1);
    reassignDealerAfterRemoval(draft, playerId, index);
    if (draft.roundResult !== null) {
      delete draft.roundResult.scores[playerId];
      delete draft.roundResult.hands[playerId];
    }
    events.push({ type: 'playerRemoved', playerId });
    return { state: draft, events };
  }

  const removed = draft.players[index];
  draft.players.splice(index, 1);
  reassignDealerAfterRemoval(draft, playerId, index);
  const playerCount = draft.players.length;

  const shuffled = shuffle([...draft.drawPile, ...removed.hand], draft.rngState);
  draft.drawPile = shuffled.items;
  draft.rngState = shuffled.rngState;

  events.push({ type: 'playerRemoved', playerId });
  draft.unoWindow = null;
  draft.armedUno = false;
  draft.jumpInOpen = false;
  if (draft.lastActorId === playerId) {
    draft.lastActorId = null;
  }

  if (playerCount < 2) {
    draft.phase = 'aborted';
    draft.pending = null;
    draft.turn = resetTurn();
    draft.lastActorId = null;
    draft.roundResult = null;
    draft.currentPlayerId = draft.players[0].id;
    events.push({ type: 'roundAborted' });
    return { state: draft, events };
  }

  const nextInDirection = (): Player => {
    const nextIndex =
      draft.direction === 1
        ? index % playerCount
        : (index - 1 + playerCount) % playerCount;
    return draft.players[nextIndex];
  };

  const pending = draft.pending;
  if (pending !== null && pending.kind === 'chooseColor') {
    if (pending.playerId === playerId) {
      const nextClockwise = draft.players[index % playerCount];
      draft.pending = { kind: 'chooseColor', playerId: nextClockwise.id };
      draft.currentPlayerId = nextClockwise.id;
    }
    return { state: draft, events };
  }

  if (pending !== null && pending.kind === 'penalty') {
    if (pending.responderId === playerId) {
      draft.pending = null;
      draft.currentPlayerId = nextInDirection().id;
      draft.turn = resetTurn();
      events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
    } else if (pending.challenge?.sourceId === playerId) {
      draft.pending = null;
      draft.currentPlayerId = pending.responderId;
      draft.turn = resetTurn();
      events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
    }
    return { state: draft, events };
  }

  if (pending === null && draft.currentPlayerId === playerId) {
    draft.currentPlayerId = nextInDirection().id;
    draft.turn = resetTurn();
    events.push({ type: 'turnChanged', currentPlayerId: draft.currentPlayerId });
  }

  return { state: draft, events };
}
