import type { Action } from '@uno/engine';
import { describe, expect, it } from 'vitest';
import { parseClientMessage } from '../src/index';
import type { ClientMessage } from '../src/index';

describe('parseClientMessage valid messages', () => {
  const valid: ClientMessage[] = [
    { t: 'join', name: 'Aya' },
    { t: 'join', name: 'Aya', create: true },
    { t: 'join', token: 'tok' },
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
    { t: 'action', action: { type: 'challengeWild4' } },
    { t: 'action', action: { type: 'chooseColor', color: 'green' } },
    { t: 'startNextRound' },
    { t: 'rematch' },
    { t: 'backToLobby' },
    { t: 'removePlayer', playerId: 'p2' },
    { t: 'leaveRoom' },
    { t: 'closeRoom' },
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
