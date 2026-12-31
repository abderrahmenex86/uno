import { DurableObject } from 'cloudflare:workers';
import {
  CLOSE_CODES,
  EMOTE_COOLDOWN_MS,
  FORFEIT_BONUS_POINTS,
  ITEM_REFUSAL_EXTRA_CARDS,
  ITEM_REFUSAL_POINTS,
  MAX_FRAME_BYTES,
  MAX_PLAYERS,
  MIN_PLAYERS,
  normalizeDisplayName,
  parseClientMessage,
  type ClientMessage,
  type ClosedReason,
  type ErrorCode,
  type RoomPhase,
  type ServerMessage,
} from '@uno/protocol';
import {
  createMatch,
  forfeitPlayer,
  makeConfig,
  reduce,
  removePlayer as removeEnginePlayer,
  startNextRound,
  toPublicEvents,
  type EngineEvent,
  type GameState,
  type RulesConfig,
} from '@uno/engine';
import {
  createLobbyRoom,
  generateToken,
  hashToken,
  normalizeRoomSnapshot,
  ROOM_KEY,
  touchRoom,
  type RoomSnapshot,
  type SeatState,
  type SocketAttachment,
} from './room-state';
import {
  HEARTBEAT_STALE_MS,
  HOST_TRANSFER_MS,
  OFFLINE_ABORT_MS,
} from './timings';
import { buildRoomView } from './views';

type JoinMessage = Extract<ClientMessage, { t: 'join' }>;

// Mirrors the engine dealRound capacity guard: base hands plus extra cards
// must leave five cards available before the initial flip.
const DECK_SIZE = 108;
const BASE_HAND_SIZE = 7;
const INITIAL_FLIP_RESERVE = 5;

function maxTotalExtraCards(seatCount: number): number {
  return Math.max(0, DECK_SIZE - seatCount * BASE_HAND_SIZE - INITIAL_FLIP_RESERVE);
}

export function phaseFromEngine(phase: GameState['phase']): RoomPhase {
  switch (phase) {
    case 'playing':
      return 'playing';
    case 'roundOver':
      return 'roundOver';
    case 'matchOver':
      return 'matchOver';
    case 'aborted':
      return 'lobby';
  }
}

function freshSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

function matchPlayers(room: RoomSnapshot): { id: string; name: string }[] {
  return room.seats.map((seat) => ({ id: seat.id, name: seat.name }));
}

function hasOfflineAbort(room: RoomSnapshot): boolean {
  return room.offlineAbortAt !== null && room.offlineAbortAt !== undefined;
}

function refreshOfflineAbort(room: RoomSnapshot, now: number): boolean {
  if (room.phase !== 'playing' || room.engine === null || room.engine.phase !== 'playing') {
    if (hasOfflineAbort(room)) {
      room.offlineAbortAt = null;
      return true;
    }
    return false;
  }
  const engine = room.engine;
  const actorSeat = room.seats.find((seat) => seat.id === engine.currentPlayerId);
  if (!actorSeat || actorSeat.online) {
    if (hasOfflineAbort(room)) {
      room.offlineAbortAt = null;
      return true;
    }
    return false;
  }
  if (!hasOfflineAbort(room)) {
    room.offlineAbortAt = now + OFFLINE_ABORT_MS;
    return true;
  }
  return false;
}

function hostOfflineDueAt(room: RoomSnapshot): number | null {
  const hostSeat = room.seats.find((seat) => seat.id === room.hostId);
  if (!hostSeat || hostSeat.online || hostSeat.offlineSince === null) return null;
  const anotherOnline = room.seats.some(
    (seat) => seat.id !== hostSeat.id && seat.online,
  );
  if (!anotherOnline) return null;
  return hostSeat.offlineSince + HOST_TRANSFER_MS;
}

function firstOnlineAfter(room: RoomSnapshot, hostId: string): string | null {
  const hostIndex = room.seats.findIndex((seat) => seat.id === hostId);
  if (hostIndex < 0) return null;
  for (let offset = 1; offset < room.seats.length; offset += 1) {
    const candidate = room.seats[(hostIndex + offset) % room.seats.length];
    if (candidate && candidate.id !== hostId && candidate.online) {
      return candidate.id;
    }
  }
  return null;
}

export class RoomDO extends DurableObject<Env> {
  private queue: Promise<void> = Promise.resolve();

  private emoteReadyAt = new Map<string, number>();

  private enqueue(task: () => Promise<void>): Promise<void> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private roomCode(): string {
    const name = this.ctx.id.name;
    if (!name?.startsWith('room:')) {
      throw new Error('RoomDO must be addressed by room name');
    }
    return name.slice('room:'.length);
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // The socket is already closed.
    }
  }

  private sendError(ws: WebSocket, code: ErrorCode, message: string): void {
    this.send(ws, { t: 'error', code, message });
  }

  private closeWith(ws: WebSocket, reason: ClosedReason, code: number): void {
    this.send(ws, { t: 'closed', reason });
    try {
      ws.close(code, reason);
    } catch {
      // The socket is already closed.
    }
  }

  private async loadRoom(): Promise<RoomSnapshot | undefined> {
    const room = await this.ctx.storage.get<RoomSnapshot>(ROOM_KEY);
    return room === undefined ? undefined : normalizeRoomSnapshot(room);
  }

  private nextDeadline(room: RoomSnapshot, _now: number): number {
    let deadline = room.expiresAt;
    for (const seat of room.seats) {
      if (seat.online && seat.activeConnId !== null) {
        const heartbeatAt = seat.lastSeenAt + HEARTBEAT_STALE_MS;
        if (heartbeatAt < deadline) deadline = heartbeatAt;
      }
    }
    const hostDue = hostOfflineDueAt(room);
    if (hostDue !== null && hostDue < deadline) deadline = hostDue;
    if (hasOfflineAbort(room) && room.offlineAbortAt !== null && room.offlineAbortAt < deadline) {
      deadline = room.offlineAbortAt;
    }
    return deadline;
  }

  private async persist(room: RoomSnapshot, now: number): Promise<void> {
    await this.ctx.storage.put(ROOM_KEY, room);
    await this.ctx.storage.setAlarm(this.nextDeadline(room, now));
  }

  private async deleteRoom(): Promise<void> {
    this.emoteReadyAt.clear();
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
  }

  private async expireRoom(_room: RoomSnapshot): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      this.closeWith(ws, 'expired', CLOSE_CODES.expired);
    }
    await this.deleteRoom();
  }

  private readAttachment(ws: WebSocket): SocketAttachment | null {
    const attachment = ws.deserializeAttachment() as SocketAttachment | null | undefined;
    return attachment ?? null;
  }

  private broadcastState(
    room: RoomSnapshot,
    now: number,
    engineEvents: EngineEvent[] = [],
    exclude?: WebSocket,
  ): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      const attachment = this.readAttachment(ws);
      if (!attachment || attachment.playerId === null || attachment.connId === null) continue;
      const seat = room.seats.find((candidate) => candidate.id === attachment.playerId);
      if (!seat || seat.activeConnId !== attachment.connId) continue;
      this.send(ws, {
        t: 'state',
        seq: room.seq,
        view: buildRoomView(room, attachment.playerId, now),
        events: toPublicEvents(attachment.playerId, engineEvents),
      });
    }
  }

  private closeBoundSocket(
    playerId: string,
    connId: string | null,
    reason: ClosedReason,
    code: number,
  ): void {
    if (connId === null) return;
    for (const other of this.ctx.getWebSockets()) {
      const otherAttachment = this.readAttachment(other);
      if (
        otherAttachment?.playerId === playerId &&
        otherAttachment.connId === connId
      ) {
        this.closeWith(other, reason, code);
      }
    }
  }

  private transferHostAfterRemoval(room: RoomSnapshot, oldIndex: number): void {
    const start = oldIndex % room.seats.length;
    const fallback = room.seats[start];
    if (!fallback) throw new Error('Host transfer target missing');
    let nextHost = fallback;
    for (let i = 0; i < room.seats.length; i += 1) {
      const candidate = room.seats[(start + i) % room.seats.length];
      if (candidate?.online) {
        nextHost = candidate;
        break;
      }
    }
    room.hostId = nextHost.id;
  }

  private applyEngineRemoval(room: RoomSnapshot, playerId: string): EngineEvent[] {
    if (room.phase === 'lobby' || room.engine === null) return [];
    const previousPhase = room.phase;
    const { state, events } = removeEnginePlayer(room.engine, playerId);
    if (previousPhase === 'playing') {
      if (state.phase === 'aborted') {
        room.engine = null;
        room.phase = 'lobby';
        room.matchId = null;
      } else {
        room.engine = state;
        room.phase = phaseFromEngine(state.phase);
      }
    } else {
      room.engine = state;
    }
    return events;
  }

  private async rejectBoundCommand(
    ws: WebSocket,
    room: RoomSnapshot,
    now: number,
    stateChanged: boolean,
    code: ErrorCode,
    message: string,
  ): Promise<void> {
    if (stateChanged) {
      room.seq += 1;
    }
    await this.persist(room, now);
    if (stateChanged) {
      this.broadcastState(room, now, [], ws);
    }
    this.sendError(ws, code, message);
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return Response.json({ error: 'upgrade_required' }, { status: 426 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId: null, connId: null } satisfies SocketAttachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  private logHandlerError(event: string, error: unknown): void {
    console.error('RoomDO handler failed', {
      event,
      error: error instanceof Error ? error.name : typeof error,
    });
  }

  override async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    try {
      await this.enqueue(async () => {
        await this.handleRawMessage(ws, message);
      });
    } catch (error) {
      this.logHandlerError('webSocketMessage', error);
      try {
        ws.close(1011, 'error');
      } catch {
        // The socket is already closed.
      }
    }
  }

  private async handleRawMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') {
      this.sendError(ws, 'bad_message', 'Expected a text frame');
      return;
    }
    if (message.length > MAX_FRAME_BYTES) {
      this.sendError(ws, 'bad_message', 'Frame too large');
      return;
    }
    const parsed = parseClientMessage(message);
    if (!parsed.ok) {
      this.sendError(ws, 'bad_message', parsed.error);
      return;
    }
    const msg = parsed.message;
    const attachment = this.readAttachment(ws);
    if (attachment?.playerId == null) {
      if (msg.t !== 'join') {
        this.sendError(ws, 'not_joined', 'Join a room first');
        return;
      }
      await this.handleJoin(ws, msg);
      return;
    }
    await this.handleBoundMessage(ws, attachment, msg);
  }

  private async handleBoundMessage(
    ws: WebSocket,
    attachment: SocketAttachment,
    msg: ClientMessage,
  ): Promise<void> {
    if (msg.t === 'join') {
      this.sendError(ws, 'already_joined', 'Already joined');
      return;
    }

    const now = Date.now();
    const room = await this.loadRoom();
    if (!room) {
      this.closeWith(ws, 'expired', CLOSE_CODES.expired);
      return;
    }
    if (room.expiresAt <= now) {
      await this.expireRoom(room);
      return;
    }

    const seat = room.seats.find((candidate) => candidate.id === attachment.playerId);
    if (!seat) {
      this.closeWith(ws, 'removed', CLOSE_CODES.removed);
      return;
    }
    if (seat.activeConnId !== attachment.connId) {
      this.closeWith(ws, 'replaced', CLOSE_CODES.replaced);
      return;
    }

    seat.lastSeenAt = now;
    touchRoom(room, now);
    let stateChanged = false;
    if (!seat.online) {
      seat.online = true;
      seat.offlineSince = null;
      stateChanged = true;
    }
    if (refreshOfflineAbort(room, now)) {
      stateChanged = true;
    }

    switch (msg.t) {
      case 'hb': {
        if (stateChanged) {
          room.seq += 1;
          await this.persist(room, now);
          this.broadcastState(room, now, []);
        } else {
          await this.persist(room, now);
        }
        return;
      }

      case 'sync': {
        if (stateChanged) {
          room.seq += 1;
          await this.persist(room, now);
          this.broadcastState(room, now, []);
        } else {
          await this.persist(room, now);
          this.send(ws, {
            t: 'state',
            seq: room.seq,
            view: buildRoomView(room, seat.id, now),
            events: [],
          });
        }
        return;
      }

      case 'emote': {
        const readyAt = this.emoteReadyAt.get(seat.id);
        if (readyAt !== undefined && now < readyAt) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'illegal_action',
            'Wait a moment before sending another emote',
          );
          return;
        }
        if (stateChanged) {
          room.seq += 1;
        }
        await this.persist(room, now);
        this.emoteReadyAt.set(seat.id, now + EMOTE_COOLDOWN_MS);
        if (stateChanged) {
          this.broadcastState(room, now, []);
        }
        for (const other of this.ctx.getWebSockets()) {
          const otherAttachment = this.readAttachment(other);
          if (
            !otherAttachment ||
            otherAttachment.playerId === null ||
            otherAttachment.connId === null
          ) {
            continue;
          }
          const otherSeat = room.seats.find(
            (candidate) => candidate.id === otherAttachment.playerId,
          );
          if (!otherSeat || otherSeat.activeConnId !== otherAttachment.connId) continue;
          this.send(other, {
            t: 'emote',
            playerId: seat.id,
            emoteId: msg.emoteId,
          });
        }
        return;
      }

      case 'updateSettings': {
        if (room.hostId !== seat.id) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'not_host',
            'Only the host can change settings',
          );
          return;
        }
        if (room.phase !== 'lobby') {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'Settings can only be changed in the lobby',
          );
          return;
        }
        const nextSettings = makeConfig({ ...room.settings, ...msg.patch });
        const settingsChanged = (Object.keys(msg.patch) as (keyof RulesConfig)[]).some(
          (key) => nextSettings[key] !== room.settings[key],
        );
        if (settingsChanged) {
          room.settings = nextSettings;
        }
        if (settingsChanged || stateChanged) {
          room.seq += 1;
          await this.persist(room, now);
          this.broadcastState(room, now, []);
        } else {
          await this.persist(room, now);
        }
        return;
      }

      case 'removePlayer': {
        if (room.hostId !== seat.id) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'not_host',
            'Only the host can remove players',
          );
          return;
        }
        const target = room.seats.find((candidate) => candidate.id === msg.playerId);
        if (!target) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'unknown_player',
            'Player not found',
          );
          return;
        }
        if (target.id === room.hostId) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'illegal_action',
            'The host cannot remove themselves',
          );
          return;
        }
        if (room.phase !== 'lobby' && target.online) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'player_online',
            'Players can only be removed while offline mid-game',
          );
          return;
        }
        const targetId = target.id;
        const targetConnId = target.activeConnId;
        this.emoteReadyAt.delete(targetId);
        const previousActorId = room.engine?.currentPlayerId ?? null;
        const events = this.applyEngineRemoval(room, targetId);
        room.seats = room.seats.filter((candidate) => candidate.id !== targetId);
        room.pendingItems = room.pendingItems.filter(
          (item) => item.buyerId !== targetId && item.targetId !== targetId,
        );
        if (room.seats.length === 0) {
          await this.deleteRoom();
          this.closeBoundSocket(targetId, targetConnId, 'removed', CLOSE_CODES.removed);
          return;
        }
        const nextActorId = room.engine?.currentPlayerId ?? null;
        if (nextActorId !== previousActorId) {
          room.offlineAbortAt = null;
        }
        refreshOfflineAbort(room, now);
        room.seq += 1;
        await this.persist(room, now);
        this.closeBoundSocket(targetId, targetConnId, 'removed', CLOSE_CODES.removed);
        this.broadcastState(room, now, events);
        return;
      }

      case 'leaveRoom': {
        const seatId = seat.id;
        this.emoteReadyAt.delete(seatId);
        const remainingSeats = room.seats.filter((candidate) => candidate.id !== seatId);
        if (remainingSeats.length === 0) {
          room.seats = remainingSeats;
          await this.deleteRoom();
          this.closeWith(ws, 'left', CLOSE_CODES.left);
          return;
        }
        const oldIndex = room.seats.findIndex((candidate) => candidate.id === seatId);
        const wasHost = room.hostId === seatId;
        room.seats = remainingSeats;
        room.pendingItems = room.pendingItems.filter(
          (item) => item.buyerId !== seatId && item.targetId !== seatId,
        );
        const previousActorId = room.engine?.currentPlayerId ?? null;
        const events = this.applyEngineRemoval(room, seatId);
        if (wasHost) {
          this.transferHostAfterRemoval(room, oldIndex);
        }
        const nextActorId = room.engine?.currentPlayerId ?? null;
        if (nextActorId !== previousActorId) {
          room.offlineAbortAt = null;
        }
        refreshOfflineAbort(room, now);
        room.seq += 1;
        await this.persist(room, now);
        this.closeWith(ws, 'left', CLOSE_CODES.left);
        this.broadcastState(room, now, events);
        return;
      }

      case 'forfeit': {
        if (room.phase !== 'playing' || !room.engine) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'Forfeit is only allowed while playing',
          );
          return;
        }
        const forfeiterId = seat.id;
        const result = forfeitPlayer(room.engine, forfeiterId, FORFEIT_BONUS_POINTS);
        if (room.seats.length === 2) {
          room.engine = result.state;
          room.phase = phaseFromEngine(result.state.phase);
          room.offlineAbortAt = null;
          room.seq += 1;
          await this.persist(room, now);
          this.broadcastState(room, now, result.events);
          return;
        }
        const oldIndex = room.seats.findIndex((candidate) => candidate.id === forfeiterId);
        const wasHost = room.hostId === forfeiterId;
        room.engine = result.state;
        room.phase = phaseFromEngine(result.state.phase);
        const remainingSeats = room.seats.filter(
          (candidate) => candidate.id !== forfeiterId,
        );
        room.seats = remainingSeats;
        this.emoteReadyAt.delete(forfeiterId);
        room.pendingItems = room.pendingItems.filter(
          (item) => item.buyerId !== forfeiterId && item.targetId !== forfeiterId,
        );
        for (const remaining of remainingSeats) {
          room.walletAwards.push({
            id: crypto.randomUUID(),
            playerId: remaining.id,
            points: result.handPoints + FORFEIT_BONUS_POINTS,
          });
        }
        if (wasHost) {
          this.transferHostAfterRemoval(room, oldIndex);
        }
        room.offlineAbortAt = null;
        refreshOfflineAbort(room, now);
        room.seq += 1;
        await this.persist(room, now);
        this.closeWith(ws, 'forfeited', CLOSE_CODES.forfeited);
        this.broadcastState(room, now, result.events);
        return;
      }

      case 'closeRoom': {
        if (room.hostId !== seat.id) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'not_host',
            'Only the host can close the room',
          );
          return;
        }
        const sockets = this.ctx.getWebSockets();
        const boundSockets: WebSocket[] = [];
        for (const other of sockets) {
          const otherAttachment = this.readAttachment(other);
          if (
            !otherAttachment ||
            otherAttachment.playerId === null ||
            otherAttachment.connId === null
          ) {
            continue;
          }
          const otherSeat = room.seats.find(
            (candidate) => candidate.id === otherAttachment.playerId,
          );
          if (!otherSeat || otherSeat.activeConnId !== otherAttachment.connId) continue;
          boundSockets.push(other);
        }
        await this.deleteRoom();
        for (const other of boundSockets) {
          this.closeWith(other, 'host_closed', CLOSE_CODES.hostClosed);
        }
        if (!boundSockets.includes(ws)) {
          this.closeWith(ws, 'host_closed', CLOSE_CODES.hostClosed);
        }
        return;
      }

      case 'startGame': {
        if (room.hostId !== seat.id) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'not_host',
            'Only the host can start the game',
          );
          return;
        }
        if (room.phase !== 'lobby') {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'The game can only be started in the lobby',
          );
          return;
        }
        if (room.seats.length < MIN_PLAYERS) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'not_enough_players',
            'At least two players are required to start',
          );
          return;
        }
        const maxTotalExtras = maxTotalExtraCards(room.seats.length);
        let allocatedExtras = 0;
        const extraCardsByPlayer: Record<string, number> = {};
        for (const candidate of room.seats) {
          const remaining = Math.max(0, maxTotalExtras - allocatedExtras);
          const take = Math.min(candidate.nextRoundExtraCards ?? 0, remaining);
          if (take > 0) {
            extraCardsByPlayer[candidate.id] = take;
            allocatedExtras += take;
          }
        }
        const hasExtras = Object.keys(extraCardsByPlayer).length > 0;
        const specialBoost = room.seats.some(
          (candidate) => candidate.specialBoost || candidate.permanentSpecialBoost,
        );
        room.engine = createMatch({
          players: matchPlayers(room),
          config: room.settings,
          seed: freshSeed(),
          ...(hasExtras ? { extraCardsByPlayer } : {}),
          ...(specialBoost ? { specialBoost: true } : {}),
        });
        room.matchId = crypto.randomUUID();
        for (const candidate of room.seats) {
          candidate.nextRoundExtraCards = 0;
          candidate.specialBoost = false;
        }
        room.pendingItems = [];
        room.phase = 'playing';
        refreshOfflineAbort(room, now);
        room.seq += 1;
        await this.persist(room, now);
        this.broadcastState(room, now, []);
        return;
      }

      case 'action': {
        if (!room.engine || room.phase !== 'playing') {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'Actions are only allowed while playing',
          );
          return;
        }
        const result = reduce(room.engine, seat.id, msg.action);
        if (!result.ok) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'illegal_action',
            result.error.message,
          );
          return;
        }
        room.engine = result.state.phase === 'aborted' ? null : result.state;
        room.phase = phaseFromEngine(result.state.phase);
        if (room.engine === null) {
          room.matchId = null;
        }
        refreshOfflineAbort(room, now);
        room.seq += 1;
        await this.persist(room, now);
        this.broadcastState(room, now, result.events);
        return;
      }

      case 'startNextRound': {
        if (room.phase !== 'roundOver' || !room.engine) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'The next round can only be started after a round ends',
          );
          return;
        }
        if (room.seats.length < MIN_PLAYERS) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'not_enough_players',
            'At least two players are required to start the next round',
          );
          return;
        }
        room.engine = startNextRound(room.engine, freshSeed());
        room.phase = 'playing';
        refreshOfflineAbort(room, now);
        room.seq += 1;
        await this.persist(room, now);
        this.broadcastState(room, now, []);
        return;
      }

      case 'rematch': {
        if (room.phase !== 'matchOver' || !room.engine) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'A rematch can only be started after the match ends',
          );
          return;
        }
        if (room.seats.length < MIN_PLAYERS) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'not_enough_players',
            'At least two players are required for a rematch',
          );
          return;
        }
        const specialBoost = room.seats.some(
          (candidate) => candidate.permanentSpecialBoost,
        );
        room.engine = createMatch({
          players: matchPlayers(room),
          config: room.settings,
          seed: freshSeed(),
          ...(specialBoost ? { specialBoost: true } : {}),
        });
        room.matchId = crypto.randomUUID();
        for (const candidate of room.seats) {
          candidate.specialBoost = false;
        }
        room.phase = 'playing';
        refreshOfflineAbort(room, now);
        room.seq += 1;
        await this.persist(room, now);
        this.broadcastState(room, now, []);
        return;
      }

      case 'backToLobby': {
        if (room.phase !== 'roundOver' && room.phase !== 'matchOver') {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'The room can only return to the lobby after a round or match ends',
          );
          return;
        }
        room.engine = null;
        room.phase = 'lobby';
        room.matchId = null;
        room.offlineAbortAt = null;
        for (const candidate of room.seats) {
          candidate.specialBoost = false;
        }
        room.seq += 1;
        await this.persist(room, now);
        this.broadcastState(room, now, []);
        return;
      }

      case 'useItem': {
        if (room.phase !== 'lobby') {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'Items can only be used in the lobby',
          );
          return;
        }
        const target = room.seats.find((candidate) => candidate.id === msg.targetId);
        if (!target) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'unknown_player',
            'That player is not in the room',
          );
          return;
        }
        if (msg.targetId === seat.id) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'illegal_action',
            'Choose another player',
          );
          return;
        }
        room.pendingItems.push({
          id: crypto.randomUUID(),
          itemId: msg.itemId,
          buyerId: seat.id,
          targetId: msg.targetId,
          prompt: msg.prompt,
        });
        room.seq += 1;
        await this.persist(room, now);
        this.broadcastState(room, now, []);
        return;
      }

      case 'respondItem': {
        if (room.phase !== 'lobby') {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'Items can only be responded to in the lobby',
          );
          return;
        }
        const pending = room.pendingItems.find((item) => item.id === msg.pendingItemId);
        if (!pending) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'illegal_action',
            'That item is no longer pending',
          );
          return;
        }
        if (pending.buyerId !== seat.id) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'illegal_action',
            'Only the buyer can confirm that item',
          );
          return;
        }
        room.pendingItems = room.pendingItems.filter((item) => item.id !== pending.id);
        if (!msg.done) {
          const maxTotalExtras = maxTotalExtraCards(room.seats.length);
          const existingExtras = room.seats.reduce(
            (sum, candidate) => sum + (candidate.nextRoundExtraCards ?? 0),
            0,
          );
          const add = Math.min(
            ITEM_REFUSAL_EXTRA_CARDS,
            Math.max(0, maxTotalExtras - existingExtras),
          );
          const target = room.seats.find((candidate) => candidate.id === pending.targetId);
          if (target) {
            target.nextRoundExtraCards = (target.nextRoundExtraCards ?? 0) + add;
          }
          room.walletPenalties.push({
            id: crypto.randomUUID(),
            playerId: pending.targetId,
            points: -ITEM_REFUSAL_POINTS,
          });
        }
        room.seq += 1;
        await this.persist(room, now);
        this.broadcastState(room, now, []);
        return;
      }

      case 'useSeer': {
        if (room.phase !== 'playing' || !room.engine) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'Seer can only be used while playing',
          );
          return;
        }
        const players = room.engine.players
          .filter((player) => player.id !== seat.id)
          .map((player) => ({
            playerId: player.id,
            name: player.name,
            cards: player.hand.map((card) => ({ ...card })),
          }));
        await this.persist(room, now);
        this.send(ws, { t: 'seer', players });
        return;
      }

      case 'activateBoost': {
        if (room.phase !== 'lobby') {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'wrong_phase',
            'Boost can only be activated in the lobby',
          );
          return;
        }
        if (
          room.seats.some(
            (candidate) => candidate.specialBoost || candidate.permanentSpecialBoost,
          )
        ) {
          await this.rejectBoundCommand(
            ws,
            room,
            now,
            stateChanged,
            'illegal_action',
            'A special boost is already active',
          );
          return;
        }
        seat.specialBoost = true;
        room.seq += 1;
        await this.persist(room, now);
        this.broadcastState(room, now, []);
        return;
      }

      case 'wallet': {
        const pointsChanged = seat.walletPoints !== msg.points;
        if (pointsChanged) {
          seat.walletPoints = msg.points;
        }
        const permanentBoostChanged =
          msg.permanentSpecialBoost !== undefined &&
          seat.permanentSpecialBoost !== msg.permanentSpecialBoost;
        if (permanentBoostChanged) {
          seat.permanentSpecialBoost = msg.permanentSpecialBoost === true;
        }
        if (pointsChanged || permanentBoostChanged || stateChanged) {
          room.seq += 1;
          await this.persist(room, now);
          this.broadcastState(room, now, []);
        } else {
          await this.persist(room, now);
        }
        return;
      }
    }
  }

  private async handleJoin(ws: WebSocket, msg: JoinMessage): Promise<void> {
    const now = Date.now();
    let room = await this.loadRoom();
    if (room && room.expiresAt <= now) {
      await this.deleteRoom();
      room = undefined;
    }

    if (msg.create === true) {
      if (room) {
        this.sendError(ws, 'room_exists', 'Room already exists');
        return;
      }
      const name = normalizeDisplayName(msg.name ?? '');
      if (name === null) {
        this.sendError(ws, 'invalid_name', 'Invalid display name');
        return;
      }
      const token = generateToken();
      const tokenHash = await hashToken(token);
      const { room: created, seat } = createLobbyRoom({
        code: this.roomCode(),
        name,
        tokenHash,
        now,
      });
      seat.permanentSpecialBoost = msg.permanentSpecialBoost === true;
      const connId = crypto.randomUUID();
      seat.activeConnId = connId;
      seat.online = true;
      seat.offlineSince = null;
      seat.lastSeenAt = now;
      ws.serializeAttachment({ playerId: seat.id, connId } satisfies SocketAttachment);
      await this.persist(created, now);
      this.send(ws, {
        t: 'joined',
        token,
        seq: created.seq,
        view: buildRoomView(created, seat.id, now),
      });
      return;
    }

    if (typeof msg.token === 'string' && msg.token.length > 0) {
      if (!room) {
        this.sendError(ws, 'room_not_found', 'Room not found');
        return;
      }
      const tokenHash = await hashToken(msg.token);
      const seat = room.seats.find((candidate) => candidate.tokenHash === tokenHash);
      if (!seat) {
        this.sendError(ws, 'bad_token', 'Invalid token');
        return;
      }
      const wasOnline = seat.online;
      const previousConnId = seat.activeConnId;
      for (const other of this.ctx.getWebSockets()) {
        if (other === ws) continue;
        const attachment = this.readAttachment(other);
        if (
          attachment?.playerId === seat.id &&
          attachment.connId !== null &&
          attachment.connId === previousConnId
        ) {
          this.closeWith(other, 'replaced', CLOSE_CODES.replaced);
        }
      }
      const permanentBoostChanged =
        msg.permanentSpecialBoost !== undefined &&
        seat.permanentSpecialBoost !== msg.permanentSpecialBoost;
      if (permanentBoostChanged) {
        seat.permanentSpecialBoost = msg.permanentSpecialBoost === true;
      }
      const connId = crypto.randomUUID();
      seat.activeConnId = connId;
      seat.online = true;
      seat.offlineSince = null;
      seat.lastSeenAt = now;
      touchRoom(room, now);
      const waitChanged = refreshOfflineAbort(room, now);
      const stateChanged = !wasOnline || waitChanged || permanentBoostChanged;
      if (stateChanged) {
        room.seq += 1;
      }
      ws.serializeAttachment({ playerId: seat.id, connId } satisfies SocketAttachment);
      await this.persist(room, now);
      if (stateChanged) {
        this.broadcastState(room, now, [], ws);
      }
      this.send(ws, {
        t: 'joined',
        seq: room.seq,
        view: buildRoomView(room, seat.id, now),
      });
      return;
    }

    if (!room) {
      this.sendError(ws, 'room_not_found', 'Room not found');
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(ws, 'game_in_progress', 'Game is already in progress');
      return;
    }
    if (room.seats.length >= MAX_PLAYERS) {
      this.sendError(ws, 'room_full', 'Room is full');
      return;
    }
    const name = normalizeDisplayName(msg.name ?? '');
    if (name === null) {
      this.sendError(ws, 'invalid_name', 'Invalid display name');
      return;
    }
    const token = generateToken();
    const tokenHash = await hashToken(token);
    const connId = crypto.randomUUID();
    const seat: SeatState = {
      id: crypto.randomUUID(),
      tokenHash,
      name,
      joinedAt: now,
      activeConnId: connId,
      online: true,
      offlineSince: null,
      lastSeenAt: now,
      nextRoundExtraCards: 0,
      walletPoints: 0,
      specialBoost: false,
      permanentSpecialBoost: msg.permanentSpecialBoost === true,
    };
    room.seats.push(seat);
    room.seq += 1;
    touchRoom(room, now);
    ws.serializeAttachment({ playerId: seat.id, connId } satisfies SocketAttachment);
    await this.persist(room, now);
    this.send(ws, {
      t: 'joined',
      token,
      seq: room.seq,
      view: buildRoomView(room, seat.id, now),
    });
    this.broadcastState(room, now, [], ws);
  }

  override async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    try {
      await this.enqueue(async () => {
        await this.handleSocketClose(ws);
      });
    } catch (error) {
      this.logHandlerError('webSocketClose', error);
    } finally {
      try {
        if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
          ws.close(code, reason);
        } else {
          ws.close();
        }
      } catch {
        // The socket is already closed.
      }
    }
  }

  private async handleSocketClose(ws: WebSocket): Promise<void> {
    const now = Date.now();
    const attachment = this.readAttachment(ws);
    if (!attachment || attachment.playerId === null || attachment.connId === null) return;
    const room = await this.loadRoom();
    if (!room || room.expiresAt <= now) return;
    const seat = room.seats.find((candidate) => candidate.id === attachment.playerId);
    if (!seat || seat.activeConnId !== attachment.connId) return;
    seat.activeConnId = null;
    if (seat.online) {
      seat.online = false;
      seat.offlineSince = now;
    }
    refreshOfflineAbort(room, now);
    room.seq += 1;
    await this.persist(room, now);
    this.broadcastState(room, now, []);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    try {
      await this.enqueue(async () => {
        await this.handleSocketClose(ws);
      });
    } catch (error) {
      this.logHandlerError('webSocketError', error);
    } finally {
      try {
        ws.close(1011, 'error');
      } catch {
        // The socket is already closed.
      }
    }
  }

  override async alarm(): Promise<void> {
    await this.enqueue(async () => {
      await this.handleAlarm();
    });
  }

  private async handleAlarm(): Promise<void> {
    const now = Date.now();
    const room = await this.loadRoom();
    if (!room) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    if (room.expiresAt <= now) {
      await this.expireRoom(room);
      return;
    }

    let changed = false;

    for (const seat of room.seats) {
      if (
        seat.online &&
        seat.activeConnId !== null &&
        seat.lastSeenAt + HEARTBEAT_STALE_MS <= now
      ) {
        seat.online = false;
        seat.offlineSince = now;
        changed = true;
      }
    }

    const hostDue = hostOfflineDueAt(room);
    if (hostDue !== null && hostDue <= now) {
      const nextHost = firstOnlineAfter(room, room.hostId);
      if (nextHost !== null) {
        room.hostId = nextHost;
        changed = true;
      }
    }

    if (refreshOfflineAbort(room, now)) {
      changed = true;
    }

    if (room.offlineAbortAt !== null && room.offlineAbortAt <= now) {
      room.engine = null;
      room.phase = 'lobby';
      room.matchId = null;
      room.offlineAbortAt = null;
      changed = true;
    }

    if (changed) {
      room.seq += 1;
      await this.persist(room, now);
      this.broadcastState(room, now, []);
    } else {
      await this.ctx.storage.setAlarm(this.nextDeadline(room, now));
    }
  }
}
