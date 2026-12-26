import type { Color } from '@uno/protocol';

export const palette = {
  paper: '#F5EFE2',
  cream: '#FFFDF6',
  ink: '#171717',
  inkMuted: 'rgba(23,23,23,0.55)',
  inkDot: 'rgba(23,23,23,0.08)',
  red: '#E33D4A',
  blue: '#2C66E0',
  green: '#1D9A63',
  yellow: '#FFC71F',
  yellowOffset: '#F0A000',
  seatBlush: '#F6C9C4',
  seatYellow: '#FFE8A3',
  seatSky: '#C9DDF7',
  seatMint: '#C8EBD8',
} as const;

export const suitColors: Record<Color, string> = {
  red: palette.red,
  yellow: palette.yellow,
  green: palette.green,
  blue: palette.blue,
};

export const seatTints = [
  palette.seatBlush,
  palette.seatYellow,
  palette.seatSky,
  palette.seatMint,
] as const;

export const fonts = {
  display: 'ArchivoBlack_400Regular',
  body: 'SpaceGrotesk_500Medium',
  bodySemi: 'SpaceGrotesk_600SemiBold',
  bodyBold: 'SpaceGrotesk_700Bold',
} as const;

export const shadows = {
  card: { dx: 3, dy: 3 },
  cardLifted: { dx: 5, dy: 5 },
  panel: { dx: 4, dy: 4 },
  button: { dx: 3, dy: 3 },
} as const;

export const radii = {
  card: 8,
  panel: 14,
  button: 12,
  pill: 999,
} as const;

export const cardSizes = {
  hand: { width: 64, height: 90 },
  discard: { width: 76, height: 106 },
  mini: { width: 22, height: 31 },
} as const;

export type CardSize = keyof typeof cardSizes;

export const fontSizes = {
  body: 15,
  secondary: 13,
  micro: 12,
} as const;
