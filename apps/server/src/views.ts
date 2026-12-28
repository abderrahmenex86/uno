import { toPlayerView } from '@uno/engine';
import type { RoomView } from '@uno/protocol';
import type { RoomSnapshot } from './room-state';
import { AUTOPLAY_DELAY_MS } from './timings';

export function autoPlayAt(room: RoomSnapshot): number | null {
  if (room.phase !== 'playing') return null;
  const engine = room.engine;
  if (!engine || engine.phase !== 'playing') return null;
  const actorSeat = room.seats.find((seat) => seat.id === engine.currentPlayerId);
  if (!actorSeat || actorSeat.online || actorSeat.offlineSince === null) return null;
  const anotherOnline = room.seats.some(
    (seat) => seat.id !== actorSeat.id && seat.online,
  );
  if (!anotherOnline) return null;
  return actorSeat.offlineSince + AUTOPLAY_DELAY_MS;
}

export function computeAutoPlayInMs(room: RoomSnapshot, now: number): number | null {
  const at = autoPlayAt(room);
  return at === null ? null : Math.max(0, at - now);
}

export function buildRoomView(room: RoomSnapshot, viewerId: string, now: number): RoomView {
  const engine = room.engine;
  const enginePlayers = new Map(engine ? engine.players.map((player) => [player.id, player]) : []);
  const viewerSeat = room.seats.find((seat) => seat.id === viewerId);

  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    settings: { ...room.settings },
    players: room.seats.map((seat) => {
      const enginePlayer = enginePlayers.get(seat.id);
      return {
        id: seat.id,
        name: seat.name,
        isHost: seat.id === room.hostId,
        online: seat.online,
        cardCount: enginePlayer?.hand.length ?? 0,
        score: enginePlayer?.score ?? 0,
        nextRoundExtraCards: seat.nextRoundExtraCards ?? 0,
      };
    }),
    you: {
      id: viewerSeat?.id ?? viewerId,
      name: viewerSeat?.name ?? '',
      isHost: viewerSeat !== undefined && viewerSeat.id === room.hostId,
    },
    game: engine ? toPlayerView(engine, viewerId) : null,
    offlineWaitInMs: computeAutoPlayInMs(room, now),
    ...(room.matchId !== null && room.matchId !== undefined
      ? { matchId: room.matchId }
      : {}),
    pendingItems: (room.pendingItems ?? []).map((item) => ({ ...item })),
    walletPenalties: (room.walletPenalties ?? []).map((penalty) => ({ ...penalty })),
  };
}
