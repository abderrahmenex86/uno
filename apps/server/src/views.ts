import { toPlayerView } from '@uno/engine';
import type { RoomView } from '@uno/protocol';
import type { RoomSnapshot } from './room-state';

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
        walletPoints: seat.walletPoints ?? 0,
        specialBoost: seat.specialBoost === true,
        permanentSpecialBoost: seat.permanentSpecialBoost === true,
      };
    }),
    you: {
      id: viewerSeat?.id ?? viewerId,
      name: viewerSeat?.name ?? '',
      isHost: viewerSeat !== undefined && viewerSeat.id === room.hostId,
    },
    game: engine ? toPlayerView(engine, viewerId) : null,
    offlineWaitInMs:
      room.offlineAbortAt !== null && room.offlineAbortAt !== undefined
        ? Math.max(0, room.offlineAbortAt - now)
        : null,
    ...(room.matchId !== null && room.matchId !== undefined
      ? { matchId: room.matchId }
      : {}),
    pendingItems: (room.pendingItems ?? []).map((item) => ({ ...item })),
    walletPenalties: (room.walletPenalties ?? []).map((penalty) => ({ ...penalty })),
    walletAwards: (room.walletAwards ?? []).map((award) => ({ ...award })),
  };
}
