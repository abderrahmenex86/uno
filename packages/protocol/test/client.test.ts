import type { Action, RulesConfig } from '@uno/engine';
import { describe, expect, it } from 'vitest';
import {
  clientMessageSchema,
  EMOTE_IDS,
  ITEM_PROMPT_MAX_LENGTH,
  parseClientMessage,
} from '../src/index';
import type {
  Card,
  ClientMessage,
  EmoteId,
  EmoteMessage,
  ItemId,
  PendingItemInfo,
  RoomPlayerInfo,
  RoomView,
  SeerPlayerHand,
  ServerMessage,
  WalletAwardInfo,
  WalletPenaltyInfo,
} from '../src/index';

describe('parseClientMessage valid messages', () => {
  const valid: ClientMessage[] = [
    { t: 'join', name: 'Aya' },
    { t: 'join', name: 'Aya', create: true },
    { t: 'join', token: 'tok' },
    { t: 'join', name: 'Aya', permanentSpecialBoost: true },
    { t: 'join', name: 'Aya', permanentSpecialBoost: false },
    { t: 'hb' },
    { t: 'sync' },
    { t: 'updateSettings', patch: { stackDraw2: true, matchMode: 'to500' } },
    { t: 'startGame' },
    { t: 'action', action: { type: 'playCard', cardId: 'c1' } },
    { t: 'action', action: { type: 'playCard', cardId: 'c1', chosenColor: 'red', swapTargetId: 'p2' } },
    { t: 'action', action: { type: 'drawCard' } },
    { t: 'action', action: { type: 'passTurn' } },
    { t: 'action', action: { type: 'callUno' } },
    { t: 'action', action: { type: 'catchUno' } },
    { t: 'action', action: { type: 'acceptPenalty' } },
    { t: 'action', action: { type: 'useShield' } },
    { t: 'action', action: { type: 'challengeWild4' } },
    { t: 'action', action: { type: 'chooseColor', color: 'green' } },
    { t: 'startNextRound' },
    { t: 'rematch' },
    { t: 'backToLobby' },
    { t: 'removePlayer', playerId: 'p2' },
    { t: 'leaveRoom' },
    { t: 'closeRoom' },
    { t: 'useItem', itemId: 'truth', targetId: 'p2', prompt: 'Tell us a secret' },
    { t: 'useItem', itemId: 'dare', targetId: 'p2', prompt: 'Do ten push-ups' },
    { t: 'respondItem', pendingItemId: 'item1', done: true },
    { t: 'respondItem', pendingItemId: 'item1', done: false },
    { t: 'useSeer' },
    { t: 'activateBoost' },
    { t: 'forfeit' },
    { t: 'wallet', points: 0 },
    { t: 'wallet', points: 250 },
    { t: 'wallet', points: 250, permanentSpecialBoost: true },
    { t: 'wallet', points: 250, permanentSpecialBoost: false },
    ...EMOTE_IDS.map((emoteId): ClientMessage => ({ t: 'emote', emoteId })),
  ];

  for (const message of valid) {
    it(`accepts ${JSON.stringify(message)}`, () => {
      const result = parseClientMessage(JSON.stringify(message));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.message).toEqual(message);
      }
    });
  }

  it('accepts all updateSettings patch keys', () => {
    const patch = {
      stackDraw2: true,
      stackDraw4: false,
      stackDraw4OnDraw2: true,
      stackDraw2OnDraw4: false,
      sevenZero: true,
      jumpIn: true,
      drawUntilPlayable: true,
      challengeWild4: false,
      callUno: true,
      matchMode: 'single' as const,
    };
    const result = parseClientMessage(JSON.stringify({ t: 'updateSettings', patch }));
    expect(result).toEqual({ ok: true, message: { t: 'updateSettings', patch } });
  });

  it('trims surrounding whitespace from useItem prompt', () => {
    const result = parseClientMessage(
      JSON.stringify({ t: 'useItem', itemId: 'truth', targetId: 'p2', prompt: '  Tell us a secret  ' }),
    );
    expect(result).toEqual({
      ok: true,
      message: { t: 'useItem', itemId: 'truth', targetId: 'p2', prompt: 'Tell us a secret' },
    });
  });

  it('accepts a useItem prompt of exactly ITEM_PROMPT_MAX_LENGTH characters', () => {
    const prompt = 'x'.repeat(ITEM_PROMPT_MAX_LENGTH);
    const result = parseClientMessage(JSON.stringify({ t: 'useItem', itemId: 'dare', targetId: 'p2', prompt }));
    expect(result).toEqual({
      ok: true,
      message: { t: 'useItem', itemId: 'dare', targetId: 'p2', prompt },
    });
  });

  it('counts the trimmed prompt towards the maximum length', () => {
    const prompt = 'x'.repeat(ITEM_PROMPT_MAX_LENGTH);
    const result = parseClientMessage(
      JSON.stringify({ t: 'useItem', itemId: 'dare', targetId: 'p2', prompt: `  ${prompt}  ` }),
    );
    expect(result).toEqual({
      ok: true,
      message: { t: 'useItem', itemId: 'dare', targetId: 'p2', prompt },
    });
  });
});

describe('parseClientMessage rejections', () => {
  const invalid: Array<[string, string]> = [
    ['empty string', ''],
    ['not json', 'not json'],
    ['array', '[]'],
    ['null', 'null'],
    ['empty object', '{}'],
    ['bogus type', JSON.stringify({ t: 'bogus' })],
    ['numeric name', JSON.stringify({ t: 'join', name: 5 })],
    ['numeric token', JSON.stringify({ t: 'join', token: 7 })],
    ['extra key on join', JSON.stringify({ t: 'join', name: 'A', extra: 1 })],
    ['extra key on hb', JSON.stringify({ t: 'hb', extra: 1 })],
    ['unknown settings key', JSON.stringify({ t: 'updateSettings', patch: { unknownKey: true } })],
    ['wrong settings value type', JSON.stringify({ t: 'updateSettings', patch: { stackDraw2: 'yes' } })],
    ['playCard missing cardId', JSON.stringify({ t: 'action', action: { type: 'playCard' } })],
    ['playCard empty cardId', JSON.stringify({ t: 'action', action: { type: 'playCard', cardId: '' } })],
    [
      'playCard invalid color',
      JSON.stringify({ t: 'action', action: { type: 'playCard', cardId: 'c1', chosenColor: 'purple' } }),
    ],
    ['unknown action type', JSON.stringify({ t: 'action', action: { type: 'fly' } })],
    ['extra key on action', JSON.stringify({ t: 'action', action: { type: 'drawCard', extra: 1 } })],
    ['removePlayer missing playerId', JSON.stringify({ t: 'removePlayer' })],
    ['extra key on startGame', JSON.stringify({ t: 'startGame', extra: true })],
    ['useItem empty prompt', JSON.stringify({ t: 'useItem', itemId: 'truth', targetId: 'p2', prompt: '' })],
    [
      'useItem whitespace-only prompt',
      JSON.stringify({ t: 'useItem', itemId: 'truth', targetId: 'p2', prompt: '   \n\t ' }),
    ],
    [
      'useItem prompt of length 281',
      JSON.stringify({
        t: 'useItem',
        itemId: 'truth',
        targetId: 'p2',
        prompt: 'x'.repeat(ITEM_PROMPT_MAX_LENGTH + 1),
      }),
    ],
    ['useItem bad itemId', JSON.stringify({ t: 'useItem', itemId: 'joke', targetId: 'p2', prompt: 'hi' })],
    [
      'useItem non-social itemId seer',
      JSON.stringify({ t: 'useItem', itemId: 'seer', targetId: 'p2', prompt: 'hi' }),
    ],
    [
      'useItem non-social itemId shield',
      JSON.stringify({ t: 'useItem', itemId: 'shield', targetId: 'p2', prompt: 'hi' }),
    ],
    [
      'useItem non-social itemId boost',
      JSON.stringify({ t: 'useItem', itemId: 'boost', targetId: 'p2', prompt: 'hi' }),
    ],
    [
      'useItem non-shop itemId permanent_boost',
      JSON.stringify({ t: 'useItem', itemId: 'permanent_boost', targetId: 'p2', prompt: 'hi' }),
    ],
    ['useItem missing itemId', JSON.stringify({ t: 'useItem', targetId: 'p2', prompt: 'hi' })],
    ['useItem missing targetId', JSON.stringify({ t: 'useItem', itemId: 'truth', prompt: 'hi' })],
    ['useItem missing prompt', JSON.stringify({ t: 'useItem', itemId: 'truth', targetId: 'p2' })],
    [
      'useItem empty targetId',
      JSON.stringify({ t: 'useItem', itemId: 'truth', targetId: '', prompt: 'hi' }),
    ],
    [
      'useItem non-string prompt',
      JSON.stringify({ t: 'useItem', itemId: 'truth', targetId: 'p2', prompt: 5 }),
    ],
    [
      'useItem extra key',
      JSON.stringify({ t: 'useItem', itemId: 'truth', targetId: 'p2', prompt: 'hi', extra: 1 }),
    ],
    ['respondItem missing pendingItemId', JSON.stringify({ t: 'respondItem', done: true })],
    ['respondItem empty pendingItemId', JSON.stringify({ t: 'respondItem', pendingItemId: '', done: true })],
    ['respondItem missing done', JSON.stringify({ t: 'respondItem', pendingItemId: 'item1' })],
    ['respondItem non-boolean done', JSON.stringify({ t: 'respondItem', pendingItemId: 'item1', done: 'yes' })],
    [
      'respondItem extra key',
      JSON.stringify({ t: 'respondItem', pendingItemId: 'item1', done: true, extra: 1 }),
    ],
    ['extra key on useShield action', JSON.stringify({ t: 'action', action: { type: 'useShield', extra: 1 } })],
    ['extra key on useSeer', JSON.stringify({ t: 'useSeer', extra: 1 })],
    ['extra key on activateBoost', JSON.stringify({ t: 'activateBoost', extra: 1 })],
    ['extra key on forfeit', JSON.stringify({ t: 'forfeit', extra: 1 })],
    ['join non-boolean permanentSpecialBoost string', JSON.stringify({ t: 'join', name: 'A', permanentSpecialBoost: 'yes' })],
    ['join non-boolean permanentSpecialBoost number', JSON.stringify({ t: 'join', name: 'A', permanentSpecialBoost: 1 })],
    ['join non-boolean permanentSpecialBoost null', JSON.stringify({ t: 'join', name: 'A', permanentSpecialBoost: null })],
    ['wallet non-boolean permanentSpecialBoost string', JSON.stringify({ t: 'wallet', points: 10, permanentSpecialBoost: 'yes' })],
    ['wallet non-boolean permanentSpecialBoost number', JSON.stringify({ t: 'wallet', points: 10, permanentSpecialBoost: 1 })],
    ['wallet non-boolean permanentSpecialBoost null', JSON.stringify({ t: 'wallet', points: 10, permanentSpecialBoost: null })],
    ['wallet missing points', JSON.stringify({ t: 'wallet' })],
    ['wallet negative points', JSON.stringify({ t: 'wallet', points: -1 })],
    ['wallet fractional points', JSON.stringify({ t: 'wallet', points: 1.5 })],
    ['wallet null points', JSON.stringify({ t: 'wallet', points: null })],
    ['wallet string points', JSON.stringify({ t: 'wallet', points: '10' })],
    ['wallet boolean points', JSON.stringify({ t: 'wallet', points: true })],
    ['wallet extra key', JSON.stringify({ t: 'wallet', points: 10, extra: 1 })],
    ['emote unknown id', JSON.stringify({ t: 'emote', emoteId: 'wave' })],
    ['emote empty id', JSON.stringify({ t: 'emote', emoteId: '' })],
    ['emote numeric id', JSON.stringify({ t: 'emote', emoteId: 1 })],
    ['emote null id', JSON.stringify({ t: 'emote', emoteId: null })],
    ['emote missing emoteId', JSON.stringify({ t: 'emote' })],
    ['emote extra key', JSON.stringify({ t: 'emote', emoteId: 'laugh', extra: 1 })],
  ];

  for (const [label, raw] of invalid) {
    it(`rejects ${label}`, () => {
      const result = parseClientMessage(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(typeof result.error).toBe('string');
        expect(result.error.length).toBeGreaterThan(0);
      }
    });
  }

  it('never throws on arbitrary garbage input', () => {
    for (const raw of ['{', '"str"', '42', 'true', '{"t":"join","name":null}']) {
      expect(() => parseClientMessage(raw)).not.toThrow();
      expect(parseClientMessage(raw).ok).toBe(false);
    }
  });

  it('rejects non-finite wallet point values at the schema level', () => {
    for (const points of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(clientMessageSchema.safeParse({ t: 'wallet', points }).success).toBe(false);
    }
  });
});

describe('ClientMessage action type compatibility', () => {
  it('is assignable to the engine Action type without casts', () => {
    const message: ClientMessage = { t: 'action', action: { type: 'drawCard' } };
    if (message.t === 'action') {
      const action: Action = message.action;
      expect(action).toEqual({ type: 'drawCard' });
    }
  });
});

describe('item message and view type compatibility', () => {
  it('narrows useItem and respondItem through the ClientMessage union', () => {
    const messages: ClientMessage[] = [
      { t: 'useItem', itemId: 'truth', targetId: 'p2', prompt: 'hi' },
      { t: 'respondItem', pendingItemId: 'item1', done: true },
    ];
    const useItem = messages[0];
    const respondItem = messages[1];
    if (useItem?.t === 'useItem') {
      const itemId: ItemId = useItem.itemId;
      const prompt: string = useItem.prompt;
      expect(itemId).toBe('truth');
      expect(prompt).toBe('hi');
    }
    if (respondItem?.t === 'respondItem') {
      const done: boolean = respondItem.done;
      expect(done).toBe(true);
    }
  });

  it('constructs RoomPlayerInfo with and without nextRoundExtraCards and walletPoints', () => {
    const base: RoomPlayerInfo = {
      id: 'p1',
      name: 'Aya',
      isHost: true,
      online: true,
      cardCount: 0,
      score: 0,
    };
    const withExtra: RoomPlayerInfo = { ...base, nextRoundExtraCards: 7, walletPoints: 250 };
    expect(base.nextRoundExtraCards).toBeUndefined();
    expect(base.walletPoints).toBeUndefined();
    expect(withExtra.nextRoundExtraCards).toBe(7);
    expect(withExtra.walletPoints).toBe(250);
  });

  it('constructs RoomView with and without pendingItems, walletPenalties and walletAwards', () => {
    const settings: RulesConfig = {
      stackDraw2: false,
      stackDraw4: false,
      stackDraw4OnDraw2: false,
      stackDraw2OnDraw4: false,
      sevenZero: false,
      jumpIn: false,
      drawUntilPlayable: false,
      challengeWild4: false,
      callUno: false,
      matchMode: 'single',
    };
    const player: RoomPlayerInfo = {
      id: 'p1',
      name: 'Aya',
      isHost: true,
      online: true,
      cardCount: 0,
      score: 0,
    };
    const viewWithoutExtras: RoomView = {
      code: 'ABCDEF',
      phase: 'lobby',
      hostId: 'p1',
      settings,
      players: [player],
      you: { id: 'p1', name: 'Aya', isHost: true },
      game: null,
      offlineWaitInMs: null,
    };
    const pendingItem: PendingItemInfo = {
      id: 'item1',
      itemId: 'dare',
      buyerId: 'p1',
      targetId: 'p2',
      prompt: 'Do a dance',
    };
    const walletPenalty: WalletPenaltyInfo = {
      id: 'pen1',
      playerId: 'p2',
      points: -100,
    };
    const walletAward: WalletAwardInfo = {
      id: 'award1',
      playerId: 'p2',
      points: 155,
    };
    const viewWithExtras: RoomView = {
      ...viewWithoutExtras,
      pendingItems: [pendingItem],
      walletPenalties: [walletPenalty],
      walletAwards: [walletAward],
      matchId: 'match-1',
    };
    expect(viewWithoutExtras.pendingItems).toBeUndefined();
    expect(viewWithoutExtras.walletPenalties).toBeUndefined();
    expect(viewWithoutExtras.walletAwards).toBeUndefined();
    expect(viewWithoutExtras.matchId).toBeUndefined();
    expect(viewWithExtras.pendingItems).toEqual([pendingItem]);
    expect(viewWithExtras.walletPenalties).toEqual([walletPenalty]);
    expect(viewWithExtras.walletAwards).toEqual([walletAward]);
    expect(viewWithExtras.matchId).toBe('match-1');
  });

  it('supports forfeit and wallet messages through the ClientMessage union', () => {
    const messages: ClientMessage[] = [
      { t: 'forfeit' },
      { t: 'wallet', points: 42 },
    ];
    const forfeit = messages[0];
    const wallet = messages[1];
    expect(forfeit).toEqual({ t: 'forfeit' });
    if (wallet?.t === 'wallet') {
      const points: number = wallet.points;
      expect(points).toBe(42);
    } else {
      throw new Error('Expected wallet message');
    }
  });

  it('constructs RoomPlayerInfo with optional boost flags', () => {
    const base: RoomPlayerInfo = {
      id: 'p1',
      name: 'Aya',
      isHost: true,
      online: true,
      cardCount: 0,
      score: 0,
    };
    const boosted: RoomPlayerInfo = {
      ...base,
      specialBoost: true,
      permanentSpecialBoost: true,
    };
    expect(base.specialBoost).toBeUndefined();
    expect(base.permanentSpecialBoost).toBeUndefined();
    expect(boosted.specialBoost).toBe(true);
    expect(boosted.permanentSpecialBoost).toBe(true);
  });

  it('supports useSeer and activateBoost through the ClientMessage union', () => {
    const messages: ClientMessage[] = [{ t: 'useSeer' }, { t: 'activateBoost' }];
    expect(messages).toEqual([{ t: 'useSeer' }, { t: 'activateBoost' }]);
    const wallet: ClientMessage = { t: 'wallet', points: 10, permanentSpecialBoost: true };
    if (wallet.t === 'wallet') {
      const flag: boolean | undefined = wallet.permanentSpecialBoost;
      expect(flag).toBe(true);
    }
    const join: ClientMessage = { t: 'join', permanentSpecialBoost: true };
    if (join.t === 'join') {
      const flag: boolean | undefined = join.permanentSpecialBoost;
      expect(flag).toBe(true);
    }
  });

  it('narrows useItem itemId to SocialItemId', () => {
    const message: ClientMessage = { t: 'useItem', itemId: 'truth', targetId: 'p2', prompt: 'hi' };
    if (message.t === 'useItem') {
      const social: 'truth' | 'dare' = message.itemId;
      expect(social).toBe('truth');
    }
  });
});

describe('emote message type compatibility', () => {
  it('narrows emote through the ClientMessage union', () => {
    const message: ClientMessage = { t: 'emote', emoteId: 'middle_finger' };
    if (message.t === 'emote') {
      const emoteId: EmoteId = message.emoteId;
      expect(emoteId).toBe('middle_finger');
    } else {
      throw new Error('Expected emote message');
    }
  });

  it('builds EmoteMessage and narrows the ServerMessage union', () => {
    const message: ServerMessage = { t: 'emote', playerId: 'p2', emoteId: 'gg' };
    expect(message.t).toBe('emote');
    if (message.t === 'emote') {
      const emoteMessage: EmoteMessage = message;
      const playerId: string = emoteMessage.playerId;
      const emoteId: EmoteId = emoteMessage.emoteId;
      expect(playerId).toBe('p2');
      expect(emoteId).toBe('gg');
    }
  });
});

describe('seer server message types', () => {
  it('builds SeerPlayerHand and narrows the ServerMessage union', () => {
    const card: Card = { id: 'c1', kind: 'number', color: 'red', value: 7 };
    const hand: SeerPlayerHand = { playerId: 'p2', name: 'Aya', cards: [card] };
    const message: ServerMessage = { t: 'seer', players: [hand] };
    expect(message.t).toBe('seer');
    if (message.t === 'seer') {
      const players: SeerPlayerHand[] = message.players;
      expect(players).toEqual([hand]);
      const cards: Card[] = players[0]!.cards;
      expect(cards).toEqual([card]);
    }
  });
});
