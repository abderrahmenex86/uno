import type {
  Card,
  PlayerGameView,
  RoomPlayerInfo,
  RoomView,
} from '@uno/protocol';

import { cardLabel } from '@/game/cards';

function resolveName(
  view: RoomView,
  playerId: string | undefined,
): string {
  if (playerId === undefined) {
    return 'Player';
  }
  const fromPlayers = view.players.find((player) => player.id === playerId);
  if (fromPlayers !== undefined) {
    return fromPlayers.name;
  }
  const fromGame = view.game?.players.find(
    (player) => player.id === playerId,
  );
  if (fromGame !== undefined) {
    return fromGame.name;
  }
  return 'Player';
}

function offlineWaitSeconds(offlineWaitInMs: number): number {
  return Math.max(0, Math.ceil(offlineWaitInMs / 1000));
}

function pendingActorId(game: PlayerGameView | null): string | undefined {
  if (game === null) {
    return undefined;
  }
  if (game.pending === null) {
    return game.currentPlayerId;
  }
  if (game.pending.kind === 'chooseColor') {
    return game.pending.playerId;
  }
  return game.pending.responderId;
}

function findDrawnCard(game: PlayerGameView | null): Card | null {
  if (game === null || game.you.drawnCardId === null) {
    return null;
  }
  const card = game.you.hand.find(
    (handCard) => handCard.id === game.you.drawnCardId,
  );
  return card ?? null;
}

export function derivePrompt(view: RoomView): string {
  const game = view.game;
  const youId = view.you.id;
  const actorId = pendingActorId(game);

  if (actorId !== undefined && actorId !== youId) {
    const actorSeat = view.players.find((player) => player.id === actorId);
    if (actorSeat !== undefined && !actorSeat.online) {
      const name = resolveName(view, actorId);
      if (view.offlineWaitInMs !== null) {
        return `${name} is offline — waiting for them (stops in ${offlineWaitSeconds(view.offlineWaitInMs)}s)`;
      }
      return `${name} is offline — waiting for them`;
    }
  }

  if (game === null) {
    return 'Waiting for the game to start';
  }

  if (game.pending !== null) {
    if (game.pending.kind === 'chooseColor') {
      if (game.pending.playerId === youId) {
        return 'Choose a color';
      }
      return `Waiting for ${resolveName(view, game.pending.playerId)} to choose a color`;
    }
    const name = resolveName(view, game.pending.responderId);
    const challenge = game.pending.challengeable ? ' or challenge' : '';
    if (game.pending.responderId === youId) {
      return `You must take +${game.pending.count}${challenge}`;
    }
    return `${name} must take +${game.pending.count}${challenge}`;
  }

  const drawnCard = findDrawnCard(game);
  if (drawnCard !== null) {
    return `You drew a ${cardLabel(drawnCard)} — play it or keep it`;
  }

  if (game.currentPlayerId === youId) {
    return 'Your turn — play a card or draw';
  }

  if (game.jumpInOpen && game.you.playableCardIds.length > 0) {
    return 'You can jump in — play a matching card';
  }

  return `${resolveName(view, game.currentPlayerId)}'s turn`;
}

export function derivePenaltyBanner(view: RoomView): string | null {
  const pending = view.game?.pending ?? null;
  if (pending === null || pending.kind !== 'penalty') {
    return null;
  }
  return `+${pending.count} to ${resolveName(view, pending.responderId)} — stack or take`;
}

export type SeatPosition =
  | 'topCenter'
  | 'topLeft'
  | 'topRight'
  | 'left'
  | 'right';

export interface SeatSlot {
  position: SeatPosition;
  player: RoomPlayerInfo;
  tintIndex: number;
}

const SEAT_POSITIONS: Record<number, readonly SeatPosition[]> = {
  2: ['topCenter'],
  3: ['topLeft', 'topRight'],
  4: ['left', 'topCenter', 'right'],
};

export function deriveSeatSlots(view: RoomView): SeatSlot[] {
  const count = view.players.length;
  const positions = SEAT_POSITIONS[count];
  if (positions === undefined) {
    return [];
  }

  const ordered: { player: RoomPlayerInfo; tintIndex: number }[] = [];
  const viewerIndex = view.players.findIndex(
    (player) => player.id === view.you.id,
  );
  if (viewerIndex >= 0) {
    for (let offset = 1; offset < count; offset += 1) {
      const index = (viewerIndex + offset) % count;
      const player = view.players[index];
      if (player !== undefined && player.id !== view.you.id) {
        ordered.push({ player, tintIndex: index });
      }
    }
  } else {
    view.players.forEach((player, index) => {
      if (player.id !== view.you.id) {
        ordered.push({ player, tintIndex: index });
      }
    });
  }

  const slots: SeatSlot[] = [];
  for (let i = 0; i < ordered.length && i < positions.length; i += 1) {
    const entry = ordered[i];
    const position = positions[i];
    if (entry !== undefined && position !== undefined) {
      slots.push({
        position,
        player: entry.player,
        tintIndex: entry.tintIndex,
      });
    }
  }
  return slots;
}

export type UnoButtonMode = 'hidden' | 'arm' | 'call' | 'armed';

export function deriveUnoButton(
  game: PlayerGameView,
  callUnoEnabled: boolean,
): UnoButtonMode {
  if (!callUnoEnabled) {
    return 'hidden';
  }
  if (game.you.canCallUnoNow) {
    return 'call';
  }
  if (game.you.canArmUno) {
    return 'arm';
  }
  const armed =
    game.phase === 'playing' &&
    game.currentPlayerId === game.you.id &&
    game.you.canDraw &&
    game.you.hand.length === 2;
  if (armed) {
    return 'armed';
  }
  return 'hidden';
}

export function reconnectPrompt(elapsedMs: number): string {
  if (elapsedMs < 10_000) {
    return 'Reconnecting…';
  }
  return 'Still reconnecting… retrying';
}

export function shouldShowReconnectScrim(elapsedMs: number): boolean {
  return elapsedMs >= 3_000;
}
