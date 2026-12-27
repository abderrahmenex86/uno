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

export type ThemeMode = 'light' | 'dark';

export interface ThemeColors {
  background: string;
  backgroundDot: string;
  surface: string;
  ink: string;
  inkMuted: string;
  shadow: string;
  scrim: string;
  primaryFill: string;
  primaryLabel: string;
  primaryShadow: string;
  secondaryFill: string;
  secondaryBorder: string;
  secondaryLabel: string;
  secondaryShadow: string;
  ghostLabel: string;
  dangerFill: string;
  dangerLabel: string;
  dangerShadow: string;
}

export const lightTheme: ThemeColors = Object.freeze({
  background: '#F5EFE2',
  backgroundDot: 'rgba(23,23,23,0.08)',
  surface: '#FFFDF6',
  ink: '#171717',
  inkMuted: 'rgba(23,23,23,0.55)',
  shadow: '#171717',
  scrim: 'rgba(23,23,23,0.45)',
  primaryFill: '#171717',
  primaryLabel: '#FFFDF6',
  primaryShadow: '#F0A000',
  secondaryFill: '#FFFDF6',
  secondaryBorder: '#171717',
  secondaryLabel: '#171717',
  secondaryShadow: '#171717',
  ghostLabel: '#171717',
  dangerFill: '#E33D4A',
  dangerLabel: '#FFFDF6',
  dangerShadow: '#171717',
});

export const darkTheme: ThemeColors = Object.freeze({
  background: '#161513',
  backgroundDot: 'rgba(242,235,221,0.07)',
  surface: '#24211C',
  ink: '#F2EBDD',
  inkMuted: 'rgba(242,235,221,0.62)',
  shadow: '#000000',
  scrim: 'rgba(0,0,0,0.6)',
  primaryFill: '#F2EBDD',
  primaryLabel: '#171717',
  primaryShadow: '#F0A000',
  secondaryFill: '#24211C',
  secondaryBorder: '#F2EBDD',
  secondaryLabel: '#F2EBDD',
  secondaryShadow: '#000000',
  ghostLabel: '#F2EBDD',
  dangerFill: '#E33D4A',
  dangerLabel: '#FFFDF6',
  dangerShadow: '#000000',
});
