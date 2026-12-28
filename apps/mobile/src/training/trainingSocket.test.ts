import {
  autoPlayActions,
  createMatch,
  OFFICIAL_RULES,
  reduce,
  toPlayerView,
  toPublicEvents,
  type Action,
  type Card,
  type EngineEvent,
  type GameState,
  type PlayerGameView,
  type PublicEvent,
} from '@uno/engine';
import type {
  ClientMessage,
  RoomPhase,
  RoomView,
  ServerMessage,
} from '@uno/protocol';

import type {
  ConnectionStatus,
  RoomSocketOptions,
} from '@/net/RoomSocket';
import {
  TRAINING_BOT_DELAY_MS,
  TRAINING_BOT_ID,
  TRAINING_BOT_NAME,
  TRAINING_CODE,
  TRAINING_PLAYER_ID,
  TrainingSocket,
} from '@/training/trainingSocket';

const DEFAULT_PLAYER_NAME = 'Aya';

type SeedSource = number | (() => number);

interface Harness {
  socket: TrainingSocket;
  onMessage: jest.Mock<void, [ServerMessage]>;
  onStatus: jest.Mock<void, [ConnectionStatus]>;
  messages: ServerMessage[];
  statuses: ConnectionStatus[];
}

const openSockets: TrainingSocket[] = [];

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  for (const socket of openSockets.splice(0)) {
    socket.dispose();
  }
  jest.clearAllTimers();
  jest.useRealTimers();
});

function makeSocket(
  seed: SeedSource,
  botDelayMs = TRAINING_BOT_DELAY_MS,
  joinMessage: ClientMessage = { t: 'join', create: true, name: DEFAULT_PLAYER_NAME },
): Harness {
  const messages: ServerMessage[] = [];
  const statuses: ConnectionStatus[] = [];
  const onMessage = jest.fn((message: ServerMessage) => {
    messages.push(message);
  });
  const onStatus = jest.fn((status: ConnectionStatus) => {
    statuses.push(status);
  });
  const options: RoomSocketOptions = {
    url: 'local://TR4NNG',
    getJoinMessage: () => joinMessage,
    onMessage,
    onStatus,
  };
  const seedFn = typeof seed === 'function' ? seed : () => seed;
  const socket = new TrainingSocket(options, { botDelayMs, seed: seedFn });
  openSockets.push(socket);
  return { socket, onMessage, onStatus, messages, statuses };
}

function trainingPlayers(name = DEFAULT_PLAYER_NAME): { id: string; name: string }[] {
  return [
    { id: TRAINING_PLAYER_ID, name },
    { id: TRAINING_BOT_ID, name: TRAINING_BOT_NAME },
  ];
}

function createOracle(seed: number, name = DEFAULT_PLAYER_NAME): GameState {
  return createMatch({
    players: trainingPlayers(name),
    config: OFFICIAL_RULES,
    seed,
  });
}

function findSeed(
  predicate: (state: GameState) => boolean,
  start = 1,
  limit = 50_000,
): number {
  for (let seed = start; seed < start + limit; seed += 1) {
    if (predicate(createOracle(seed))) {
      return seed;
    }
  }
  throw new Error(`No seed found in range [${start}, ${start + limit})`);
}

function applyAction(
  state: GameState,
  actorId: string,
  action: Action,
): { state: GameState; events: EngineEvent[] } {
  const result = reduce(state, actorId, action);
  if (!result.ok) {
    throw new Error(`Oracle action ${action.type} failed: ${result.error.message}`);
  }
  return { state: result.state, events: result.events };
}

function applyBotBatch(state: GameState): {
  state: GameState;
  events: EngineEvent[];
} {
  const actions = autoPlayActions(state);
  if (actions.length === 0) {
    throw new Error('Oracle expected at least one bot action');
  }
  let current = state;
  const events: EngineEvent[] = [];
  for (const action of actions) {
    const result = applyAction(current, TRAINING_BOT_ID, action);
    current = result.state;
    events.push(...result.events);
  }
  return { state: current, events };
}

function expectedView(state: GameState, name = DEFAULT_PLAYER_NAME): RoomView {
  const phase: RoomPhase = state.phase === 'aborted' ? 'lobby' : state.phase;
  return {
    code: TRAINING_CODE,
    phase,
    hostId: TRAINING_PLAYER_ID,
    settings: OFFICIAL_RULES,
    players: state.players.map((player) => ({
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
      name,
      isHost: true,
    },
    game: toPlayerView(state, TRAINING_PLAYER_ID),
    offlineWaitInMs: null,
    pendingItems: [],
    walletPenalties: [],
    walletAwards: [],
  };
}

const CARD_KIND_RANK: Record<Card['kind'], number> = {
  number: 0,
  skip: 1,
  reverse: 2,
  draw2: 3,
  wild: 4,
  wild4: 5,
};

function playCardAction(card: Card): Action {
  const action: Extract<Action, { type: 'playCard' }> = {
    type: 'playCard',
    cardId: card.id,
  };
  if (card.kind === 'wild' || card.kind === 'wild4') {
    action.chosenColor = 'red';
  }
  return action;
}

function chooseHumanAction(view: PlayerGameView): Action | null {
  if (view.phase !== 'playing') {
    return null;
  }
  if (view.you.canCallUnoNow) {
    return { type: 'callUno' };
  }
  if (view.pending !== null) {
    if (view.pending.kind === 'chooseColor') {
      return view.pending.playerId === TRAINING_PLAYER_ID
        ? { type: 'chooseColor', color: 'red' }
        : null;
    }
    return view.pending.responderId === TRAINING_PLAYER_ID
      ? { type: 'acceptPenalty' }
      : null;
  }
  if (view.currentPlayerId !== TRAINING_PLAYER_ID) {
    return null;
  }
  if (view.you.drawnCardId !== null) {
    const drawn = view.you.hand.find((card) => card.id === view.you.drawnCardId);
    if (
      drawn !== undefined &&
      view.you.playableCardIds.includes(drawn.id)
    ) {
      return playCardAction(drawn);
    }
    return { type: 'passTurn' };
  }
  const playable = view.you.hand
    .filter((card) => view.you.playableCardIds.includes(card.id))
    .sort(
      (a, b) =>
        CARD_KIND_RANK[a.kind] - CARD_KIND_RANK[b.kind] ||
        (a.value ?? 0) - (b.value ?? 0) ||
        a.id.localeCompare(b.id),
    );
  const first = playable[0];
  if (first !== undefined) {
    return playCardAction(first);
  }
  if (view.you.canDraw) {
    return { type: 'drawCard' };
  }
  return null;
}

interface Coverage {
  botWildColor: boolean;
  botDraw: boolean;
  humanDraw: boolean;
  penaltyAccepted: boolean;
  unoCalled: boolean;
}

function emptyCoverage(): Coverage {
  return {
    botWildColor: false,
    botDraw: false,
    humanDraw: false,
    penaltyAccepted: false,
    unoCalled: false,
  };
}

function recordEngineCoverage(
  coverage: Coverage,
  events: readonly EngineEvent[],
): void {
  for (const event of events) {
    if (
      event.type === 'cardPlayed' &&
      event.playerId === TRAINING_BOT_ID &&
      event.chosenColor !== undefined
    ) {
      coverage.botWildColor = true;
    }
    if (event.type === 'cardsDrawn') {
      if (event.playerId === TRAINING_BOT_ID) coverage.botDraw = true;
      if (event.playerId === TRAINING_PLAYER_ID) coverage.humanDraw = true;
    }
    if (event.type === 'penaltyAccepted') {
      coverage.penaltyAccepted = true;
    }
    if (event.type === 'unoCalled') {
      coverage.unoCalled = true;
    }
  }
}

function recordPublicCoverage(
  coverage: Coverage,
  events: readonly PublicEvent[],
): void {
  for (const event of events) {
    if (
      event.type === 'cardPlayed' &&
      event.playerId === TRAINING_BOT_ID &&
      event.chosenColor !== undefined
    ) {
      coverage.botWildColor = true;
    }
    if (event.type === 'cardsDrawn') {
      if (event.playerId === TRAINING_BOT_ID) coverage.botDraw = true;
      if (event.playerId === TRAINING_PLAYER_ID) coverage.humanDraw = true;
    }
    if (event.type === 'penaltyAccepted') {
      coverage.penaltyAccepted = true;
    }
    if (event.type === 'unoCalled') {
      coverage.unoCalled = true;
    }
  }
}

function simulateGame(
  seed: number,
): { steps: number; coverage: Coverage } | null {
  let state = createOracle(seed);
  const coverage = emptyCoverage();
  for (let step = 0; step < 3000; step += 1) {
    if (state.phase === 'matchOver') {
      return { steps: step, coverage };
    }
    if (state.phase !== 'playing') {
      return null;
    }
    const view = toPlayerView(state, TRAINING_PLAYER_ID);
    const action = chooseHumanAction(view);
    if (action !== null) {
      const result = reduce(state, TRAINING_PLAYER_ID, action);
      if (!result.ok) {
        return null;
      }
      recordEngineCoverage(coverage, result.events);
      state = result.state;
      continue;
    }
    if (state.currentPlayerId !== TRAINING_BOT_ID) {
      return null;
    }
    const actions = autoPlayActions(state);
    if (actions.length === 0) {
      return null;
    }
    let next = state;
    for (const botAction of actions) {
      const result = reduce(next, TRAINING_BOT_ID, botAction);
      if (!result.ok) {
        return null;
      }
      recordEngineCoverage(coverage, result.events);
      next = result.state;
    }
    state = next;
  }
  return null;
}

let cachedFullGame: { seed: number; coverage: Coverage } | null = null;

function fullGameSeed(): { seed: number; coverage: Coverage } {
  if (cachedFullGame !== null) {
    return cachedFullGame;
  }
  for (let seed = 1; seed <= 2000; seed += 1) {
    const sim = simulateGame(seed);
    if (
      sim !== null &&
      sim.steps < 2000 &&
      sim.coverage.botWildColor &&
      sim.coverage.penaltyAccepted &&
      sim.coverage.unoCalled &&
      (sim.coverage.botDraw || sim.coverage.humanDraw)
    ) {
      cachedFullGame = { seed, coverage: sim.coverage };
      return cachedFullGame;
    }
  }
  throw new Error('No seed found for a full training match with expected coverage');
}

function driveToMatchOver(
  socket: TrainingSocket,
  messages: ServerMessage[],
  startOracle: GameState,
  startSeq: number,
  botDelayMs = TRAINING_BOT_DELAY_MS,
): { oracle: GameState; seq: number; coverage: Coverage } {
  let oracle = startOracle;
  let seq = startSeq;
  const coverage = emptyCoverage();
  for (let step = 0; step < 3000; step += 1) {
    if (oracle.phase !== 'playing') {
      break;
    }
    const view = toPlayerView(oracle, TRAINING_PLAYER_ID);
    const humanAction = chooseHumanAction(view);
    if (humanAction !== null) {
      const result = reduce(oracle, TRAINING_PLAYER_ID, humanAction);
      expect(result.ok).toBe(true);
      if (!result.ok) {
        throw new Error(`Human oracle action failed: ${result.error.message}`);
      }
      oracle = result.state;
      const expectedEvents = toPublicEvents(TRAINING_PLAYER_ID, result.events);
      const before = messages.length;
      expect(socket.send({ t: 'action', action: humanAction })).toBe(true);
      expect(messages).toHaveLength(before + 1);
      seq += 1;
      const frame = messages[messages.length - 1];
      expect(frame).toEqual({
        t: 'state',
        seq,
        view: expectedView(oracle),
        events: expectedEvents,
      });
      recordPublicCoverage(coverage, expectedEvents);
      continue;
    }

    expect(oracle.currentPlayerId).toBe(TRAINING_BOT_ID);
    const batch = applyBotBatch(oracle);
    oracle = batch.state;
    const expectedEvents = toPublicEvents(TRAINING_PLAYER_ID, batch.events);
    const before = messages.length;
    jest.advanceTimersByTime(botDelayMs);
    expect(messages).toHaveLength(before + 1);
    seq += 1;
    const frame = messages[messages.length - 1];
    expect(frame).toEqual({
      t: 'state',
      seq,
      view: expectedView(oracle),
      events: expectedEvents,
    });
    recordPublicCoverage(coverage, expectedEvents);
  }
  expect(oracle.phase).toBe('matchOver');
  return { oracle, seq, coverage };
}

function latestView(messages: readonly ServerMessage[]): RoomView {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message !== undefined && (message.t === 'joined' || message.t === 'state')) {
      return message.view;
    }
  }
  throw new Error('No view message received');
}

describe('TrainingSocket', () => {
  it('connects into an official two-player playing match against Bot', () => {
    const seed = findSeed(
      (state) =>
        state.phase === 'playing' &&
        state.currentPlayerId === TRAINING_PLAYER_ID &&
        state.pending === null &&
        state.players.every((player) => player.hand.length === 7),
    );
    const expectedEngine = createOracle(seed);
    const { socket, onMessage, onStatus, messages, statuses } = makeSocket(seed);

    expect(socket.send({ t: 'action', action: { type: 'drawCard' } })).toBe(false);
    expect(statuses).toEqual([]);

    socket.connect();

    expect(onStatus).toHaveBeenCalledWith('open');
    expect(statuses).toEqual(['open']);
    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(messages).toHaveLength(1);
    const joined = messages[0];
    expect(joined).toBeDefined();
    if (joined === undefined || joined.t !== 'joined') {
      throw new Error('Expected joined message');
    }
    expect(joined).not.toHaveProperty('token');
    expect(joined.seq).toBe(1);
    expect(joined.view).not.toHaveProperty('matchId');
    expect(joined.view).toEqual(expectedView(expectedEngine));
    expect(joined.view.code).toBe('TR4NNG');
    expect(joined.view.phase).toBe('playing');
    expect(joined.view.hostId).toBe('you');
    expect(joined.view.players).toEqual([
      {
        id: 'you',
        name: 'Aya',
        isHost: true,
        online: true,
        cardCount: 7,
        score: 0,
        nextRoundExtraCards: 0,
        walletPoints: 0,
      },
      {
        id: 'bot',
        name: 'Bot',
        isHost: false,
        online: true,
        cardCount: 7,
        score: 0,
        nextRoundExtraCards: 0,
        walletPoints: 0,
      },
    ]);
    expect(joined.view.you).toEqual({ id: 'you', name: 'Aya', isHost: true });
    expect(joined.view.settings).toEqual(OFFICIAL_RULES);
    expect(joined.view.game).toEqual(toPlayerView(expectedEngine, 'you'));
    expect(joined.view.offlineWaitInMs).toBeNull();
    expect(joined.view.pendingItems).toEqual([]);
    expect(joined.view.walletPenalties).toEqual([]);
    expect(joined.view.walletAwards).toEqual([]);

    expect(TRAINING_PLAYER_ID).toBe('you');
    expect(TRAINING_BOT_ID).toBe('bot');
    expect(TRAINING_BOT_NAME).toBe('Bot');
    expect(TRAINING_CODE).toBe('TR4NNG');
    expect(TRAINING_BOT_DELAY_MS).toBe(800);
  });

  it('falls back to Player when the join message has no usable name', () => {
    const { socket, messages } = makeSocket(1, TRAINING_BOT_DELAY_MS, { t: 'sync' });
    socket.connect();
    expect(latestView(messages).you).toEqual({
      id: 'you',
      name: 'Player',
      isHost: true,
    });
    expect(latestView(messages).players[0]?.name).toBe('Player');

    const invalid = makeSocket(1, TRAINING_BOT_DELAY_MS, {
      t: 'join',
      create: true,
      name: '   ',
    });
    invalid.socket.connect();
    expect(latestView(invalid.messages).you.name).toBe('Player');

    const padded = makeSocket(1, TRAINING_BOT_DELAY_MS, {
      t: 'join',
      create: true,
      name: '  Aya  ',
    });
    padded.socket.connect();
    expect(latestView(padded.messages).you.name).toBe('Aya');
  });

  it('applies valid human actions and emits public state events', () => {
    const seed = findSeed(
      (state) =>
        state.phase === 'playing' &&
        state.currentPlayerId === TRAINING_PLAYER_ID &&
        state.pending === null,
    );
    const expectedEngine = createOracle(seed);
    const { socket, messages } = makeSocket(seed);
    socket.connect();
    expect(messages).toHaveLength(1);

    const action: Action = { type: 'drawCard' };
    const result = reduce(expectedEngine, TRAINING_PLAYER_ID, action);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error('Expected drawCard to be legal');
    }

    expect(socket.send({ t: 'action', action })).toBe(true);
    expect(messages).toHaveLength(2);
    const stateMessage = messages[1];
    expect(stateMessage).toEqual({
      t: 'state',
      seq: 2,
      view: expectedView(result.state),
      events: toPublicEvents(TRAINING_PLAYER_ID, result.events),
    });
    if (stateMessage === undefined || stateMessage.t !== 'state') {
      throw new Error('Expected state message');
    }
    expect(stateMessage.view.game).toEqual(
      toPlayerView(result.state, TRAINING_PLAYER_ID),
    );
  });

  it('emits an error and keeps state for an illegal action', () => {
    const seed = findSeed(
      (state) =>
        state.phase === 'playing' &&
        state.currentPlayerId === TRAINING_PLAYER_ID &&
        state.pending === null &&
        !state.turn.hasDrawn,
    );
    const expectedEngine = createOracle(seed);
    const illegalAction: Action = { type: 'passTurn' };
    const illegal = reduce(expectedEngine, TRAINING_PLAYER_ID, illegalAction);
    expect(illegal.ok).toBe(false);
    if (illegal.ok) {
      throw new Error('Expected passTurn to be illegal before drawing');
    }

    const { socket, messages } = makeSocket(seed);
    socket.connect();
    expect(messages).toHaveLength(1);

    expect(socket.send({ t: 'action', action: illegalAction })).toBe(true);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toEqual({
      t: 'error',
      code: 'illegal_action',
      message: illegal.error.message,
    });
    expect(
      messages.filter((message) => message.t === 'state'),
    ).toHaveLength(0);

    const nextAction: Action = { type: 'drawCard' };
    const nextResult = reduce(expectedEngine, TRAINING_PLAYER_ID, nextAction);
    expect(nextResult.ok).toBe(true);
    if (!nextResult.ok) {
      throw new Error('Expected drawCard to be legal after the rejected action');
    }
    expect(socket.send({ t: 'action', action: nextAction })).toBe(true);
    expect(messages).toHaveLength(3);
    expect(messages[2]).toEqual({
      t: 'state',
      seq: 2,
      view: expectedView(nextResult.state),
      events: toPublicEvents(TRAINING_PLAYER_ID, nextResult.events),
    });
  });

  it('lets the bot act after the thinking delay and stops timers at matchOver', () => {
    const seed = findSeed(
      (state) =>
        state.phase === 'playing' &&
        state.currentPlayerId === TRAINING_BOT_ID &&
        state.pending === null &&
        autoPlayActions(state).length > 0,
    );
    const expectedEngine = createOracle(seed);
    const batch = applyBotBatch(expectedEngine);
    const { socket, messages } = makeSocket(seed);
    socket.connect();
    expect(messages).toHaveLength(1);

    jest.advanceTimersByTime(TRAINING_BOT_DELAY_MS - 1);
    expect(messages).toHaveLength(1);

    jest.advanceTimersByTime(1);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toEqual({
      t: 'state',
      seq: 2,
      view: expectedView(batch.state),
      events: toPublicEvents(TRAINING_PLAYER_ID, batch.events),
    });

    socket.dispose();

    const full = fullGameSeed();
    const fullSocket = makeSocket(full.seed);
    fullSocket.socket.connect();
    const initialOracle = createOracle(full.seed);
    const driven = driveToMatchOver(
      fullSocket.socket,
      fullSocket.messages,
      initialOracle,
      1,
    );
    expect(driven.oracle.phase).toBe('matchOver');
    expect(latestView(fullSocket.messages).phase).toBe('matchOver');

    const countAtMatchOver = fullSocket.messages.length;
    jest.advanceTimersByTime(TRAINING_BOT_DELAY_MS * 10);
    expect(fullSocket.messages).toHaveLength(countAtMatchOver);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('reschedules the bot after a drawCard that keeps the bot on turn', () => {
    const seed = findSeed((state) => {
      if (
        state.phase !== 'playing' ||
        state.currentPlayerId !== TRAINING_BOT_ID ||
        state.pending !== null
      ) {
        return false;
      }
      const actions = autoPlayActions(state);
      if (actions.length !== 1 || actions[0]?.type !== 'drawCard') {
        return false;
      }
      const result = reduce(state, TRAINING_BOT_ID, actions[0]);
      return (
        result.ok &&
        result.state.phase === 'playing' &&
        result.state.currentPlayerId === TRAINING_BOT_ID &&
        result.state.turn.hasDrawn
      );
    });
    const expectedEngine = createOracle(seed);
    const firstBatch = applyBotBatch(expectedEngine);
    const { socket, messages } = makeSocket(seed);
    socket.connect();
    expect(messages).toHaveLength(1);

    jest.advanceTimersByTime(TRAINING_BOT_DELAY_MS);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toEqual({
      t: 'state',
      seq: 2,
      view: expectedView(firstBatch.state),
      events: toPublicEvents(TRAINING_PLAYER_ID, firstBatch.events),
    });

    const secondBatch = applyBotBatch(firstBatch.state);
    jest.advanceTimersByTime(TRAINING_BOT_DELAY_MS);
    expect(messages).toHaveLength(3);
    expect(messages[2]).toEqual({
      t: 'state',
      seq: 3,
      view: expectedView(secondBatch.state),
      events: toPublicEvents(TRAINING_PLAYER_ID, secondBatch.events),
    });
  });

  it('rematches from matchOver with a fresh match and empty events', () => {
    const full = fullGameSeed();
    const rematchSeed = findSeed(
      (state) =>
        state.phase === 'playing' &&
        state.players.every((player) => player.hand.length === 7),
      full.seed + 1,
    );
    const seeds = [full.seed, rematchSeed];
    let seedIndex = 0;
    const { socket, messages } = makeSocket(() => {
      const seed = seeds[seedIndex] ?? seeds[seeds.length - 1] ?? 1;
      seedIndex += 1;
      return seed;
    });
    socket.connect();
    const initialOracle = createOracle(full.seed);
    const firstGame = driveToMatchOver(
      socket,
      messages,
      initialOracle,
      1,
    );
    expect(firstGame.oracle.phase).toBe('matchOver');
    expect(firstGame.oracle.players.some((player) => player.score > 0)).toBe(true);
    expect(firstGame.coverage.botWildColor).toBe(true);
    expect(firstGame.coverage.penaltyAccepted).toBe(true);
    expect(firstGame.coverage.unoCalled).toBe(true);
    expect(firstGame.coverage.botDraw || firstGame.coverage.humanDraw).toBe(true);

    const beforeRematch = messages.length;
    expect(socket.send({ t: 'rematch' })).toBe(true);
    expect(messages).toHaveLength(beforeRematch + 1);
    const freshOracle = createOracle(rematchSeed);
    const rematchFrame = messages[messages.length - 1];
    expect(rematchFrame).toEqual({
      t: 'state',
      seq: firstGame.seq + 1,
      view: expectedView(freshOracle),
      events: [],
    });
    if (rematchFrame === undefined || rematchFrame.t !== 'state') {
      throw new Error('Expected rematch state frame');
    }
    expect(rematchFrame.view.phase).toBe('playing');
    expect(rematchFrame.view.game?.round).toBe(1);
    expect(rematchFrame.view.players.map((player) => player.cardCount)).toEqual([
      7, 7,
    ]);
    expect(rematchFrame.view.players.map((player) => player.score)).toEqual([0, 0]);
    expect(rematchFrame.view).not.toHaveProperty('matchId');

    const secondGame = driveToMatchOver(
      socket,
      messages,
      freshOracle,
      firstGame.seq + 1,
    );
    expect(secondGame.oracle.phase).toBe('matchOver');
    expect(secondGame.seq).toBeGreaterThan(firstGame.seq + 1);
  });

  it('rejects rematch outside matchOver', () => {
    const seed = findSeed((state) => state.phase === 'playing');
    const { socket, messages } = makeSocket(seed);
    socket.connect();

    expect(socket.send({ t: 'rematch' })).toBe(true);
    expect(messages).toHaveLength(2);
    const error = messages[1];
    expect(error).toBeDefined();
    if (error === undefined || error.t !== 'error') {
      throw new Error('Expected wrong_phase error');
    }
    expect(error.code).toBe('wrong_phase');
    expect(typeof error.message).toBe('string');
    expect(error.message.length).toBeGreaterThan(0);
    expect(messages.some((message) => message.t === 'state')).toBe(false);
  });

  it('ignores online-only commands', () => {
    const seed = findSeed((state) => state.phase === 'playing');
    const { socket, messages, statuses } = makeSocket(seed);
    socket.connect();
    expect(messages).toHaveLength(1);

    const ignored: ClientMessage[] = [
      { t: 'leaveRoom' },
      { t: 'hb' },
      { t: 'sync' },
      { t: 'updateSettings', patch: { callUno: false } },
      { t: 'startGame' },
      { t: 'backToLobby' },
      { t: 'removePlayer', playerId: 'bot' },
      {
        t: 'useItem',
        itemId: 'truth',
        targetId: 'bot',
        prompt: 'Tell a story',
      },
      { t: 'respondItem', pendingItemId: 'pending-1', done: true },
      { t: 'closeRoom' },
      { t: 'startNextRound' },
    ];
    for (const message of ignored) {
      expect(socket.send(message)).toBe(true);
    }
    expect(messages).toHaveLength(1);
    expect(statuses).toEqual(['open']);

    socket.setForeground(false);
    socket.setForeground(true);
    expect(messages).toHaveLength(1);
    expect(statuses).toEqual(['open']);
  });

  it('dispose clears the bot timer and late sends are rejected', () => {
    const seed = findSeed(
      (state) =>
        state.phase === 'playing' &&
        state.currentPlayerId === TRAINING_BOT_ID,
    );
    const { socket, messages, statuses } = makeSocket(seed);
    socket.connect();
    expect(messages).toHaveLength(1);
    expect(statuses).toEqual(['open']);

    socket.dispose();
    jest.advanceTimersByTime(TRAINING_BOT_DELAY_MS * 5);
    expect(messages).toHaveLength(1);
    expect(statuses).toEqual(['open']);
    expect(socket.send({ t: 'action', action: { type: 'drawCard' } })).toBe(false);
    expect(socket.send({ t: 'rematch' })).toBe(false);
    expect(socket.send({ t: 'hb' })).toBe(false);
    expect(() => {
      socket.close();
      socket.dispose();
    }).not.toThrow();
    jest.advanceTimersByTime(TRAINING_BOT_DELAY_MS * 5);
    expect(messages).toHaveLength(1);

    const closing = makeSocket(seed);
    closing.socket.connect();
    expect(closing.messages).toHaveLength(1);
    closing.socket.close();
    expect(closing.socket.send({ t: 'action', action: { type: 'drawCard' } })).toBe(
      false,
    );
    jest.advanceTimersByTime(TRAINING_BOT_DELAY_MS * 5);
    expect(closing.messages).toHaveLength(1);
    expect(() => {
      closing.socket.close();
      closing.socket.dispose();
      closing.socket.dispose();
    }).not.toThrow();
  });
});
