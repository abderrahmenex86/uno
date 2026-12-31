import { createDeck } from './deck';
import { playerAfter } from './players';
import { takeCards } from './piles';
import type { Piles } from './piles';
import { shuffle } from './rng';
import type {
  Card,
  Color,
  EngineEvent,
  GameState,
  Pending,
  Player,
  RulesConfig,
} from './types';

export interface DealRoundInput {
  players: Player[];
  config: RulesConfig;
  round: number;
  dealerId: string;
  deck: Card[];
  rngState: number;
  extraCardsByPlayer?: Record<string, number>;
}

export function dealRound(input: DealRoundInput): { state: GameState; events: EngineEvent[] } {
  const { config, round, dealerId } = input;
  const players: Player[] = input.players.map((player) => ({
    ...player,
    hand: [],
    score: player.score,
  }));

  const dealerIndex = players.findIndex((player) => player.id === dealerId);
  if (dealerIndex === -1) {
    throw new Error(`Unknown dealer: ${dealerId}`);
  }

  const extraCardsByPlayer = input.extraCardsByPlayer;
  let totalExtras = 0;
  if (extraCardsByPlayer !== undefined) {
    for (const [playerId, count] of Object.entries(extraCardsByPlayer)) {
      if (!players.some((player) => player.id === playerId)) {
        throw new Error(`Unknown player in extraCardsByPlayer: ${playerId}`);
      }
      if (!Number.isInteger(count) || count < 0) {
        throw new Error(`Invalid extra card count for ${playerId}`);
      }
      totalExtras += count;
    }
  }

  const baseCards = players.length * 7;
  if (baseCards + totalExtras > input.deck.length - 5) {
    throw new Error('Extra cards exceed available deck capacity');
  }

  let piles: Piles = {
    drawPile: [...input.deck],
    discardPile: [],
    rngState: input.rngState,
  };

  const seatOrder: number[] = [];
  for (let offset = 1; offset <= players.length; offset++) {
    seatOrder.push((dealerIndex + offset) % players.length);
  }

  for (let cardIndex = 0; cardIndex < 7; cardIndex++) {
    for (const playerIndex of seatOrder) {
      const { piles: nextPiles, cards } = takeCards(piles, 1);
      piles = nextPiles;
      const card = cards[0];
      if (card === undefined) {
        throw new Error('Deck exhausted while dealing');
      }
      players[playerIndex].hand.push(card);
    }
  }

  for (const player of players) {
    const count =
      extraCardsByPlayer !== undefined && Object.hasOwn(extraCardsByPlayer, player.id)
        ? extraCardsByPlayer[player.id]
        : 0;
    if (count > 0) {
      const { piles: nextPiles, cards } = takeCards(piles, count);
      piles = nextPiles;
      player.hand.push(...cards);
    }
  }

  if (!piles.drawPile.some((card) => card.kind !== 'wild4')) {
    throw new Error('Deck has no valid initial card');
  }

  let initial: Card | undefined;
  while (initial === undefined) {
    const { piles: nextPiles, cards } = takeCards(piles, 1);
    piles = nextPiles;
    const card = cards[0];
    if (card === undefined) {
      throw new Error('Deck exhausted while flipping the initial card');
    }
    if (card.kind === 'wild4') {
      const shuffled = shuffle([...piles.drawPile, card], piles.rngState);
      piles = {
        drawPile: shuffled.items,
        discardPile: piles.discardPile,
        rngState: shuffled.rngState,
      };
      continue;
    }
    initial = card;
    piles = { ...piles, discardPile: [...piles.discardPile, card] };
  }

  const firstPlayer = playerAfter(players, dealerId, 1);
  let direction: 1 | -1 = 1;
  let currentPlayerId: string;
  let activeColor: Color | null = initial.color;
  let pending: Pending | null = null;

  switch (initial.kind) {
    case 'wild':
      activeColor = null;
      pending = { kind: 'chooseColor', playerId: firstPlayer };
      currentPlayerId = firstPlayer;
      break;
    case 'skip':
      currentPlayerId = playerAfter(players, firstPlayer, 1);
      break;
    case 'reverse':
      direction = -1;
      currentPlayerId = dealerId;
      break;
    case 'draw2': {
      const { piles: drawnPiles, cards } = takeCards(piles, 2);
      piles = drawnPiles;
      const firstPlayerIndex = players.findIndex((player) => player.id === firstPlayer);
      players[firstPlayerIndex].hand.push(...cards);
      currentPlayerId = playerAfter(players, firstPlayer, 1);
      break;
    }
    case 'number':
      currentPlayerId = firstPlayer;
      break;
    case 'wild4':
      throw new Error('Wild Draw Four cannot be the initial card');
  }

  const state: GameState = {
    config: { ...config },
    players,
    phase: 'playing',
    round,
    dealerId,
    currentPlayerId,
    direction,
    drawPile: piles.drawPile,
    discardPile: piles.discardPile,
    activeColor,
    turn: { hasDrawn: false, drawnCardId: null },
    pending,
    unoWindow: null,
    armedUno: false,
    jumpInOpen: false,
    lastActorId: null,
    rngState: piles.rngState,
    roundResult: null,
  };

  return {
    state,
    events: [{ type: 'roundStarted', round, dealerId }],
  };
}

export interface CreateMatchInput {
  players: { id: string; name: string }[];
  config: RulesConfig;
  seed: number;
  dealerId?: string;
  extraCardsByPlayer?: Record<string, number>;
  specialBoost?: boolean;
}

export function createMatch(input: CreateMatchInput): GameState {
  if (input.players.length < 2 || input.players.length > 4) {
    throw new Error('createMatch requires 2 to 4 players');
  }

  const ids = new Set<string>();
  for (const player of input.players) {
    if (ids.has(player.id)) {
      throw new Error(`Duplicate player id: ${player.id}`);
    }
    ids.add(player.id);
  }

  const dealerId = input.dealerId ?? input.players[0].id;
  if (!ids.has(dealerId)) {
    throw new Error(`Unknown dealer: ${dealerId}`);
  }

  const players: Player[] = input.players.map((player) => ({
    id: player.id,
    name: player.name,
    hand: [],
    score: 0,
  }));

  const specialBoost = input.specialBoost === true;
  const { items, rngState } = shuffle(createDeck({ specialBoost }), input.seed);
  const { state } = dealRound({
    players,
    config: input.config,
    round: 1,
    dealerId,
    deck: items,
    rngState,
    extraCardsByPlayer: input.extraCardsByPlayer,
  });

  return specialBoost ? { ...state, specialBoost: true } : state;
}

export function startNextRound(state: GameState, seed: number): GameState {
  if (state.phase !== 'roundOver') {
    throw new Error(`Cannot start next round from phase: ${state.phase}`);
  }

  const dealerId = playerAfter(state.players, state.dealerId, 1);
  const specialBoost = state.specialBoost === true;
  const { items, rngState } = shuffle(createDeck({ specialBoost }), seed);
  const { state: next } = dealRound({
    players: state.players,
    config: state.config,
    round: state.round + 1,
    dealerId,
    deck: items,
    rngState,
  });

  return specialBoost ? { ...next, specialBoost: true } : next;
}
