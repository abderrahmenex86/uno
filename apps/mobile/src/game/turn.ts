import type { RoomView } from '@uno/protocol';

export function localTurnKey(view: RoomView | null): string | null {
  if (view === null) {
    return null;
  }
  const game = view.game;
  if (game === null || game.phase !== 'playing') {
    return null;
  }

  const youId = view.you.id;
  const pending = game.pending;
  const isCurrent = game.currentPlayerId === youId;
  const ownsChooseColor =
    pending !== null &&
    pending.kind === 'chooseColor' &&
    pending.playerId === youId;
  const ownsPenalty =
    pending !== null &&
    pending.kind === 'penalty' &&
    pending.responderId === youId;
  const canCallUnoNow = game.you.canCallUnoNow;

  if (!isCurrent && !ownsChooseColor && !ownsPenalty && !canCallUnoNow) {
    return null;
  }

  const pendingPart =
    pending === null
      ? ['none']
      : pending.kind === 'chooseColor'
        ? ['chooseColor', pending.playerId]
        : [
            'penalty',
            pending.responderId,
            pending.count,
            pending.topKind,
            pending.challengeable,
            pending.youAreResponder,
          ];

  return JSON.stringify([
    view.code,
    game.round,
    game.currentPlayerId,
    ...pendingPart,
    game.you.canDraw,
    game.you.canPass,
    game.you.canCallUnoNow,
    game.you.canAcceptPenalty,
    game.you.canChallenge,
    game.you.drawnCardId,
  ]);
}

export function turnDemandKey(view: RoomView | null): string | null {
  if (view === null) {
    return null;
  }
  const game = view.game;
  if (game === null || game.phase !== 'playing') {
    return null;
  }

  const youId = view.you.id;
  const pending = game.pending;
  const isCurrent = game.currentPlayerId === youId;
  const ownsChooseColor =
    pending !== null &&
    pending.kind === 'chooseColor' &&
    pending.playerId === youId;
  const ownsPenalty =
    pending !== null &&
    pending.kind === 'penalty' &&
    pending.responderId === youId;
  const canCallUnoNow = game.you.canCallUnoNow;

  if (!isCurrent && !ownsChooseColor && !ownsPenalty && !canCallUnoNow) {
    return null;
  }

  const pendingPart =
    pending === null
      ? ['none']
      : pending.kind === 'chooseColor'
        ? ['chooseColor', pending.playerId]
        : [
            'penalty',
            pending.responderId,
            pending.count,
            pending.topKind,
            pending.challengeable,
            pending.youAreResponder,
          ];

  return JSON.stringify([
    view.code,
    game.round,
    game.currentPlayerId,
    ...pendingPart,
    canCallUnoNow,
  ]);
}
