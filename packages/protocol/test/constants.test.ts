import { describe, expect, it } from 'vitest';
import * as protocol from '../src/index';
import {
  CLOSE_CODES,
  CLOSED_REASONS,
  EMOTE_COOLDOWN_MS,
  EMOTE_IDS,
  ERROR_CODES,
  FORFEIT_BONUS_POINTS,
  HEARTBEAT_INTERVAL_MS,
  ITEM_IDS,
  ITEM_PROMPT_MAX_LENGTH,
  ITEM_REFUSAL_EXTRA_CARDS,
  ITEM_REFUSAL_POINTS,
  MAX_FRAME_BYTES,
  MAX_PLAYERS,
  MIN_PLAYERS,
  NAME_MAX_LENGTH,
  PERMANENT_BOOST_ID,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SHOP_ITEM_IDS,
  SOCIAL_ITEM_IDS,
  isValidRoomCode,
  normalizeDisplayName,
  normalizeRoomCode,
} from '../src/index';
import type { EmoteId, ItemId, ShopItemId, SocialItemId } from '../src/index';

describe('room code alphabet and validation', () => {
  it('uses 31 unambiguous characters', () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(31);
    expect(ROOM_CODE_ALPHABET).toBe('ABCDEFGHJKMNPQRSTUVWXYZ23456789');
    for (const excluded of ['0', 'O', '1', 'I', 'L']) {
      expect(ROOM_CODE_ALPHABET).not.toContain(excluded);
    }
    expect(ROOM_CODE_LENGTH).toBe(6);
  });

  it('accepts valid uppercase room codes', () => {
    expect(isValidRoomCode('GHJKMN')).toBe(true);
    expect(isValidRoomCode('ABCDEF')).toBe(true);
    expect(isValidRoomCode('PQRSTU')).toBe(true);
    expect(isValidRoomCode('WXYZ23')).toBe(true);
    expect(isValidRoomCode('345678')).toBe(true);
    expect(isValidRoomCode('9ABCDE')).toBe(true);
  });

  it('rejects invalid room codes', () => {
    for (const code of [
      'ghjkmn',
      'ABCDE',
      'ABCDEFG',
      'ABCDE0',
      'ABCDEI',
      'ABCDEL',
      'ABCDEO',
      'ABCDE1',
      'ABCDE ',
      ' AB CDE',
    ]) {
      expect(isValidRoomCode(code)).toBe(false);
    }
  });

  it('normalizes room codes by trimming and uppercasing', () => {
    expect(normalizeRoomCode('  ghjkmn ')).toBe('GHJKMN');
    expect(normalizeRoomCode('ABCDEF')).toBe('ABCDEF');
    expect(normalizeRoomCode('  abcde0 ')).toBeNull();
    expect(normalizeRoomCode('ABCDE')).toBeNull();
    expect(normalizeRoomCode('')).toBeNull();
  });
});

describe('display names', () => {
  it('normalizes whitespace and control characters', () => {
    expect(normalizeDisplayName('  Aya   B ')).toBe('Aya B');
    expect(normalizeDisplayName('Aya\nB')).toBe('Aya B');
    expect(normalizeDisplayName('Aya\u0000B')).toBe('Aya B');
    expect(normalizeDisplayName('Aya')).toBe('Aya');
    expect(normalizeDisplayName('Aya\u007FB')).toBe('Aya B');
    expect(normalizeDisplayName('Aya\tB')).toBe('Aya B');
  });

  it('rejects empty and too-long names', () => {
    expect(normalizeDisplayName('')).toBeNull();
    expect(normalizeDisplayName('   ')).toBeNull();
    expect(normalizeDisplayName('x'.repeat(17))).toBeNull();
  });

  it('accepts names up to the maximum length', () => {
    expect(normalizeDisplayName('x'.repeat(16))).toBe('x'.repeat(16));
  });
});

describe('constants', () => {
  it('pins limits and timings', () => {
    expect(MIN_PLAYERS).toBe(2);
    expect(MAX_PLAYERS).toBe(4);
    expect(NAME_MAX_LENGTH).toBe(16);
    expect(HEARTBEAT_INTERVAL_MS).toBe(20_000);
    expect(MAX_FRAME_BYTES).toBe(16_384);
    expect(FORFEIT_BONUS_POINTS).toBe(100);
  });

  it('lists all error codes', () => {
    expect(ERROR_CODES).toEqual([
      'bad_message',
      'not_joined',
      'already_joined',
      'room_exists',
      'room_not_found',
      'room_full',
      'game_in_progress',
      'invalid_name',
      'bad_token',
      'not_host',
      'wrong_phase',
      'not_enough_players',
      'illegal_action',
      'unknown_player',
      'player_online',
    ]);
  });

  it('lists closed reasons and socket close codes', () => {
    expect(CLOSED_REASONS).toEqual([
      'left',
      'removed',
      'host_closed',
      'expired',
      'replaced',
      'forfeited',
    ]);
    expect(CLOSE_CODES).toEqual({
      left: 1000,
      hostClosed: 4000,
      expired: 4000,
      replaced: 4001,
      removed: 4002,
      forfeited: 4003,
    });
  });
});

describe('item constants', () => {
  it('pins item ids and values', () => {
    expect(ITEM_IDS).toEqual(['truth', 'dare', 'seer', 'shield', 'boost']);
    expect(ITEM_PROMPT_MAX_LENGTH).toBe(280);
    expect(ITEM_REFUSAL_POINTS).toBe(100);
    expect(ITEM_REFUSAL_EXTRA_CARDS).toBe(7);
  });

  it('derives ItemId from ITEM_IDS', () => {
    const itemIds: ItemId[] = [...ITEM_IDS];
    expect(itemIds).toEqual(['truth', 'dare', 'seer', 'shield', 'boost']);
  });

  it('defines social item ids and permanent boost id', () => {
    expect(SOCIAL_ITEM_IDS).toEqual(['truth', 'dare']);
    expect(PERMANENT_BOOST_ID).toBe('permanent_boost');
    const social: SocialItemId[] = [...SOCIAL_ITEM_IDS];
    expect(social).toEqual(['truth', 'dare']);
  });

  it('composes SHOP_ITEM_IDS from ITEM_IDS and PERMANENT_BOOST_ID in order', () => {
    expect(SHOP_ITEM_IDS).toEqual(['truth', 'dare', 'seer', 'shield', 'boost', 'permanent_boost']);
    expect(SHOP_ITEM_IDS).toEqual([...ITEM_IDS, PERMANENT_BOOST_ID]);
    const shopItemIds: ShopItemId[] = [...SHOP_ITEM_IDS];
    expect(shopItemIds).toEqual(['truth', 'dare', 'seer', 'shield', 'boost', 'permanent_boost']);
  });

  it('does not expose item prices from the protocol package', () => {
    expect(Object.keys(protocol).filter((key) => /PRICE/i.test(key))).toEqual([]);
  });
});

describe('emote constants', () => {
  it('pins the ordered emote ids and cooldown', () => {
    expect(EMOTE_IDS).toEqual([
      'laugh',
      'cry',
      'angry',
      'cool',
      'clap',
      'handshake',
      'gg',
      'oops',
      'middle_finger',
    ]);
    expect(EMOTE_IDS).toHaveLength(9);
    expect(new Set(EMOTE_IDS).size).toBe(9);
    expect(EMOTE_COOLDOWN_MS).toBe(2_000);
  });

  it('derives EmoteId from EMOTE_IDS', () => {
    const emoteIds: EmoteId[] = [...EMOTE_IDS];
    expect(emoteIds).toEqual(EMOTE_IDS);
  });
});
