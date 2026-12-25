import { toPlayerView } from '@uno/engine';
import type { RoomView } from '@uno/protocol';
import type { RoomSnapshot } from './room-state';

export function computeAutoPlayInMs(_room: RoomSnapshot, _now: number): number | null {
  return null;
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
      };
    }),
    you: {
      id: viewerSeat?.id ?? viewerId,
      name: viewerSeat?.name ?? '',
      isHost: viewerSeat !== undefined && viewerSeat.id === room.hostId,
    },
    game: engine ? toPlayerView(engine, viewerId) : null,
    autoPlayInMs: computeAutoPlayInMs(room, now),
  };
}
