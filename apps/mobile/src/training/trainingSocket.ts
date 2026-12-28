import {
  autoPlayActions,
  createMatch,
  OFFICIAL_RULES,
  reduce,
  toPlayerView,
  toPublicEvents,
  type Action,
  type EngineEvent,
  type GameState,
} from '@uno/engine';
import {
  normalizeDisplayName,
  type ClientMessage,
  type RoomPhase,
  type RoomView,
  type ServerMessage,
} from '@uno/protocol';

import type {
  ConnectionStatus,
  RoomSocketLike,
  RoomSocketOptions,
} from '@/net/RoomSocket';

export const TRAINING_PLAYER_ID = 'you';
export const TRAINING_BOT_ID = 'bot';
export const TRAINING_BOT_NAME = 'Bot';
export const TRAINING_CODE = 'TR4NNG';
export const TRAINING_BOT_DELAY_MS = 800;

export interface TrainingSocketOptions {
  botDelayMs?: number;
  seed?: () => number;
}

const DEFAULT_PLAYER_NAME = 'Player';

const PHASE_MAP: Record<GameState['phase'], RoomPhase> = {
  playing: 'playing',
  roundOver: 'roundOver',
  matchOver: 'matchOver',
  aborted: 'lobby',
};

function defaultSeed(): number {
  return Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
}

export class TrainingSocket implements RoomSocketLike {
  private readonly getJoinMessage: () => ClientMessage;
  private readonly botDelayMs: number;
  private readonly seed: () => number;

  private onMessage: ((message: ServerMessage) => void) | null;
  private onStatus: ((status: ConnectionStatus) => void) | null;

  private engine: GameState | null = null;
  private playerName = DEFAULT_PLAYER_NAME;
  private seq = 0;
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private open = false;
  private closed = false;
  private disposed = false;

  constructor(options: RoomSocketOptions, training: TrainingSocketOptions = {}) {
    this.getJoinMessage = options.getJoinMessage;
    this.onMessage = options.onMessage;
    this.onStatus = options.onStatus;
    this.botDelayMs = training.botDelayMs ?? TRAINING_BOT_DELAY_MS;
    this.seed = training.seed ?? defaultSeed;
  }

  connect(): void {
    if (this.disposed || this.closed || this.open) return;
    this.open = true;
    this.onStatus?.('open');
    if (this.disposed || this.closed) return;

    this.playerName = this.resolvePlayerName();
    this.engine = this.createEngine();
    this.seq = 1;
    this.emit({
      t: 'joined',
      seq: this.seq,
      view: this.buildView(),
    });
    this.scheduleBotIfNeeded();
  }

  send(message: ClientMessage): boolean {
    if (this.disposed || this.closed || !this.open) return false;
    if (this.engine === null) return false;

    if (message.t === 'action') {
      this.handleAction(message.action);
      return true;
    }
    if (message.t === 'rematch') {
      this.handleRematch();
      return true;
    }
    return true;
  }

  close(): void {
    if (this.closed) return;
    this.clearBotTimer();
    this.open = false;
    this.closed = true;
  }

  setForeground(_foreground: boolean): void {
    // Training matches are local and have no foreground/background transport.
  }

  dispose(): void {
    if (this.disposed) return;
    this.close();
    this.disposed = true;
    this.onMessage = null;
    this.onStatus = null;
  }

  private resolvePlayerName(): string {
    const message = this.getJoinMessage();
    if (message.t !== 'join' || typeof message.name !== 'string') {
      return DEFAULT_PLAYER_NAME;
    }
    return normalizeDisplayName(message.name) ?? DEFAULT_PLAYER_NAME;
  }

  private createEngine(): GameState {
    return createMatch({
      players: [
        { id: TRAINING_PLAYER_ID, name: this.playerName },
        { id: TRAINING_BOT_ID, name: TRAINING_BOT_NAME },
      ],
      config: OFFICIAL_RULES,
      seed: this.seed(),
    });
  }

  private buildView(): RoomView {
    const engine = this.engine;
    if (engine === null) {
      throw new Error('Training match is not initialized');
    }
    return {
      code: TRAINING_CODE,
      phase: PHASE_MAP[engine.phase],
      hostId: TRAINING_PLAYER_ID,
      settings: { ...OFFICIAL_RULES },
      players: engine.players.map((player) => ({
        id: player.id,
        name: player.name,
        isHost: player.id === TRAINING_PLAYER_ID,
        online: true,
        cardCount: player.hand.length,
        score: player.score,
        nextRoundExtraCards: 0,
        walletPoints: 0,
      })),
      you: {
        id: TRAINING_PLAYER_ID,
        name: this.playerName,
        isHost: true,
      },
      game: toPlayerView(engine, TRAINING_PLAYER_ID),
      offlineWaitInMs: null,
      pendingItems: [],
      walletPenalties: [],
      walletAwards: [],
    };
  }

  private emit(message: ServerMessage): void {
    if (this.disposed || this.closed) return;
    this.onMessage?.(message);
  }

  private handleAction(action: Action): void {
    const engine = this.engine;
    if (engine === null) return;

    const result = reduce(engine, TRAINING_PLAYER_ID, action);
    if (!result.ok) {
      this.emit({
        t: 'error',
        code: 'illegal_action',
        message: result.error.message,
      });
      return;
    }

    this.clearBotTimer();
    this.engine = result.state;
    this.seq += 1;
    this.emit({
      t: 'state',
      seq: this.seq,
      view: this.buildView(),
      events: toPublicEvents(TRAINING_PLAYER_ID, result.events),
    });
    this.scheduleBotIfNeeded();
  }

  private handleRematch(): void {
    const engine = this.engine;
    if (engine === null || engine.phase !== 'matchOver') {
      this.emit({
        t: 'error',
        code: 'wrong_phase',
        message: 'Rematch is only available after the match ends',
      });
      return;
    }

    this.clearBotTimer();
    this.engine = this.createEngine();
    this.seq += 1;
    this.emit({
      t: 'state',
      seq: this.seq,
      view: this.buildView(),
      events: [],
    });
    this.scheduleBotIfNeeded();
  }

  private scheduleBotIfNeeded(): void {
    if (this.disposed || this.closed || !this.open) return;
    if (this.botTimer !== null) return;
    const engine = this.engine;
    if (
      engine === null ||
      engine.phase !== 'playing' ||
      engine.currentPlayerId !== TRAINING_BOT_ID
    ) {
      return;
    }

    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      this.runBotTurn();
    }, this.botDelayMs);
  }

  private runBotTurn(): void {
    if (this.disposed || this.closed || !this.open) return;
    const engine = this.engine;
    if (
      engine === null ||
      engine.phase !== 'playing' ||
      engine.currentPlayerId !== TRAINING_BOT_ID
    ) {
      return;
    }

    const actions = autoPlayActions(engine);
    if (actions.length === 0) return;

    let nextEngine = engine;
    const events: EngineEvent[] = [];
    let failed = false;
    for (const action of actions) {
      const result = reduce(nextEngine, TRAINING_BOT_ID, action);
      if (!result.ok) {
        failed = true;
        break;
      }
      nextEngine = result.state;
      events.push(...result.events);
    }
    if (failed) return;

    this.engine = nextEngine;
    this.seq += 1;
    this.emit({
      t: 'state',
      seq: this.seq,
      view: this.buildView(),
      events: toPublicEvents(TRAINING_PLAYER_ID, events),
    });
    this.scheduleBotIfNeeded();
  }

  private clearBotTimer(): void {
    if (this.botTimer !== null) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
  }
}
