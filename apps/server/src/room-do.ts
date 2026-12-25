import { DurableObject } from 'cloudflare:workers';
import {
  CLOSE_CODES,
  MAX_FRAME_BYTES,
  MAX_PLAYERS,
  normalizeDisplayName,
  parseClientMessage,
  type ClientMessage,
  type ClosedReason,
  type ErrorCode,
  type ServerMessage,
} from '@uno/protocol';
import type { PublicEvent } from '@uno/engine';
import {
  createLobbyRoom,
  generateToken,
  hashToken,
  ROOM_KEY,
  touchRoom,
  type RoomSnapshot,
  type SeatState,
  type SocketAttachment,
} from './room-state';
import { buildRoomView } from './views';

type JoinMessage = Extract<ClientMessage, { t: 'join' }>;

export class RoomDO extends DurableObject<Env> {
  private queue: Promise<void> = Promise.resolve();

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
    return await this.ctx.storage.get<RoomSnapshot>(ROOM_KEY);
  }

  private async persist(room: RoomSnapshot, _now: number): Promise<void> {
    await this.ctx.storage.put(ROOM_KEY, room);
    await this.ctx.storage.setAlarm(room.expiresAt);
  }

  private readAttachment(ws: WebSocket): SocketAttachment | null {
    const attachment = ws.deserializeAttachment() as SocketAttachment | null | undefined;
    return attachment ?? null;
  }

  private broadcastState(
    room: RoomSnapshot,
    now: number,
    events: PublicEvent[],
    exclude: WebSocket,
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
        events,
      });
    }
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

  override async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    await this.enqueue(async () => {
      await this.handleRawMessage(ws, message);
    });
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
    _attachment: SocketAttachment,
    msg: ClientMessage,
  ): Promise<void> {
    if (msg.t === 'join') {
      this.sendError(ws, 'already_joined', 'Already joined');
      return;
    }
    this.sendError(ws, 'illegal_action', 'Unsupported message type');
  }

  private async handleJoin(ws: WebSocket, msg: JoinMessage): Promise<void> {
    const now = Date.now();
    let room = await this.loadRoom();
    if (room && room.expiresAt <= now) {
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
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
      const connId = crypto.randomUUID();
      seat.activeConnId = connId;
      seat.online = true;
      seat.offlineSince = null;
      seat.lastSeenAt = now;
      touchRoom(room, now);
      if (!wasOnline) {
        room.seq += 1;
      }
      ws.serializeAttachment({ playerId: seat.id, connId } satisfies SocketAttachment);
      await this.persist(room, now);
      if (!wasOnline) {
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

  override webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean,
  ): void {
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

  override webSocketError(ws: WebSocket): void {
    try {
      ws.close(1011, 'error');
    } catch {
      // The socket is already closed.
    }
  }

  override async alarm(): Promise<void> {
    const now = Date.now();
    const room = await this.loadRoom();
    if (!room) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    if (room.expiresAt <= now) {
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(room.expiresAt);
  }
}
