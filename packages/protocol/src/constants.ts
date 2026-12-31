export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export function isValidRoomCode(value: string): boolean {
  if (value.length !== ROOM_CODE_LENGTH) return false;
  for (const char of value) {
    if (!ROOM_CODE_ALPHABET.includes(char)) return false;
  }
  return true;
}

export function normalizeRoomCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return isValidRoomCode(code) ? code : null;
}

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const NAME_MAX_LENGTH = 16;

export function normalizeDisplayName(raw: string): string | null {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 1 || cleaned.length > NAME_MAX_LENGTH) return null;
  return cleaned;
}

export const HEARTBEAT_INTERVAL_MS = 20_000;
export const MAX_FRAME_BYTES = 16_384;

export const CLOSE_CODES = {
  left: 1000,
  hostClosed: 4000,
  expired: 4000,
  replaced: 4001,
  removed: 4002,
  forfeited: 4003,
} as const;

export const ERROR_CODES = [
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
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const CLOSED_REASONS = ['left', 'removed', 'host_closed', 'expired', 'replaced', 'forfeited'] as const;
export type ClosedReason = (typeof CLOSED_REASONS)[number];

export const FORFEIT_BONUS_POINTS = 100;

export const ITEM_IDS = ['truth', 'dare', 'seer', 'shield', 'boost'] as const;
export type ItemId = (typeof ITEM_IDS)[number];
export const SOCIAL_ITEM_IDS = ['truth', 'dare'] as const;
export type SocialItemId = (typeof SOCIAL_ITEM_IDS)[number];
export const PERMANENT_BOOST_ID = 'permanent_boost' as const;
export const SHOP_ITEM_IDS = [...ITEM_IDS, PERMANENT_BOOST_ID] as const;
export type ShopItemId = (typeof SHOP_ITEM_IDS)[number];
export const EMOTE_IDS = [
  'laugh',
  'cry',
  'angry',
  'cool',
  'clap',
  'handshake',
  'gg',
  'oops',
  'middle_finger',
] as const;
export type EmoteId = (typeof EMOTE_IDS)[number];
export const EMOTE_COOLDOWN_MS = 2_000;

export const ITEM_PROMPT_MAX_LENGTH = 280;
export const ITEM_REFUSAL_POINTS = 100;
export const ITEM_REFUSAL_EXTRA_CARDS = 7;
