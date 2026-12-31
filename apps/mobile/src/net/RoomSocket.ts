import {
  EMOTE_IDS,
  HEARTBEAT_INTERVAL_MS,
  type ClientMessage,
  type ServerMessage,
} from '@uno/protocol';

import { reconnectDelayMs } from './backoff';

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((data: string) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export interface RoomSocketOptions {
  url: string;
  getJoinMessage: () => ClientMessage;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: ConnectionStatus) => void;
  createWebSocket?: (url: string) => SocketLike;
  random?: () => number;
  heartbeatIntervalMs?: number;
}

export interface RoomSocketLike {
  connect(): void;
  send(message: ClientMessage): boolean;
  close(): void;
  setForeground(foreground: boolean): void;
  dispose(): void;
}

function createDefaultWebSocket(url: string): SocketLike {
  const ws = new WebSocket(url);
  const socket: SocketLike = {
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send: (data) => {
      ws.send(data);
    },
    close: () => {
      ws.close();
    },
  };
  ws.onopen = () => {
    socket.onopen?.();
  };
  ws.onmessage = (event) => {
    if (typeof event.data === 'string') {
      socket.onmessage?.(event.data);
    }
  };
  ws.onclose = () => {
    socket.onclose?.();
  };
  ws.onerror = () => {
    socket.onerror?.();
  };
  return socket;
}

const EMOTE_ID_SET: ReadonlySet<string> = new Set(EMOTE_IDS);

function isEmoteMessage(value: Record<string, unknown>): boolean {
  const playerId = value.playerId;
  const emoteId = value.emoteId;
  return (
    typeof playerId === 'string' &&
    playerId.trim().length > 0 &&
    typeof emoteId === 'string' &&
    EMOTE_ID_SET.has(emoteId)
  );
}

function isServerMessage(value: unknown): value is ServerMessage {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const t = record.t;
  if (typeof t !== 'string') {
    return false;
  }
  if (t === 'emote') {
    return isEmoteMessage(record);
  }
  return (
    t === 'joined' ||
    t === 'state' ||
    t === 'error' ||
    t === 'closed' ||
    t === 'seer'
  );
}

export class RoomSocket implements RoomSocketLike {
  private readonly url: string;
  private readonly getJoinMessage: () => ClientMessage;
  private readonly createWebSocket: (url: string) => SocketLike;
  private readonly random: () => number;
  private readonly heartbeatIntervalMs: number;

  private onMessage: ((message: ServerMessage) => void) | null;
  private onStatus: ((status: ConnectionStatus) => void) | null;

  private socket: SocketLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private status: ConnectionStatus = 'closed';
  private attempt = 0;
  private intentional = false;
  private foreground = true;
  private disposed = false;

  constructor(options: RoomSocketOptions) {
    this.url = options.url;
    this.getJoinMessage = options.getJoinMessage;
    this.onMessage = options.onMessage;
    this.onStatus = options.onStatus;
    this.createWebSocket = options.createWebSocket ?? createDefaultWebSocket;
    this.random = options.random ?? Math.random;
    this.heartbeatIntervalMs =
      options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;
  }

  connect(): void {
    if (this.disposed) return;
    if (this.socket !== null || this.reconnectTimer !== null) return;
    this.intentional = false;
    this.openSocket();
  }

  send(message: ClientMessage): boolean {
    if (this.disposed || this.status !== 'open' || this.socket === null) {
      return false;
    }
    return this.sendRaw(message);
  }

  close(): void {
    if (this.disposed) return;
    this.intentional = true;
    this.clearReconnectTimer();
    this.stopHeartbeat();
    const socket = this.socket;
    this.socket = null;
    if (socket !== null) {
      this.detachSocket(socket);
      try {
        socket.close();
      } catch {
        // Ignore transport close failures.
      }
    }
    if (this.status !== 'closed') {
      this.setStatus('closed');
    }
  }

  setForeground(foreground: boolean): void {
    if (this.disposed) return;
    this.foreground = foreground;
    if (!foreground) {
      this.stopHeartbeat();
      return;
    }
    if (this.status === 'open') {
      this.sendRaw({ t: 'hb' });
      this.sendRaw({ t: 'sync' });
      this.startHeartbeat();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.close();
    this.disposed = true;
    this.onMessage = null;
    this.onStatus = null;
  }

  private openSocket(): void {
    if (this.disposed) return;
    this.setStatus('connecting');
    const socket = this.createWebSocket(this.url);
    this.socket = socket;
    socket.onopen = () => {
      if (this.disposed || this.socket !== socket) return;
      this.handleOpen();
    };
    socket.onmessage = (data: string) => {
      if (this.disposed || this.socket !== socket) return;
      this.handleIncoming(data);
    };
    socket.onclose = () => {
      if (this.disposed || this.socket !== socket) return;
      this.handleUnexpectedClose();
    };
    socket.onerror = () => {
      // Transport errors are ignored; the close event drives reconnection.
    };
  }

  private handleOpen(): void {
    this.attempt = 0;
    this.setStatus('open');
    this.sendRaw(this.getJoinMessage());
    if (this.foreground) {
      this.startHeartbeat();
    }
  }

  private handleUnexpectedClose(): void {
    const socket = this.socket;
    if (socket !== null) {
      this.detachSocket(socket);
    }
    this.socket = null;
    this.stopHeartbeat();
    if (this.intentional) {
      if (this.status !== 'closed') {
        this.setStatus('closed');
      }
      return;
    }
    this.setStatus('reconnecting');
    const delay = reconnectDelayMs(this.attempt, this.random);
    this.attempt += 1;
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.disposed || this.intentional) return;
      this.openSocket();
    }, delay);
  }

  private handleIncoming(data: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }
    if (!isServerMessage(parsed)) return;
    this.onMessage?.(parsed);
  }

  private sendRaw(message: ClientMessage): boolean {
    const socket = this.socket;
    if (socket === null) return false;
    try {
      socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  private setStatus(status: ConnectionStatus): void {
    this.status = status;
    this.onStatus?.(status);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.status !== 'open') return;
      this.sendRaw({ t: 'hb' });
    }, this.heartbeatIntervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private detachSocket(socket: SocketLike): void {
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
  }
}
