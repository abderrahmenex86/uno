import {
  cardSizes,
  fonts,
  palette,
  radii,
  seatTints,
  shadows,
  suitColors,
} from '@/theme/tokens';

describe('theme tokens', () => {
  it('pins the Paper & Ink palette', () => {
    expect(palette).toEqual({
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
    });
  });

  it('maps suits to palette colors', () => {
    expect(suitColors).toEqual({
      red: palette.red,
      yellow: palette.yellow,
      green: palette.green,
      blue: palette.blue,
    });
  });

  it('pins font family names', () => {
    expect(fonts).toEqual({
      display: 'ArchivoBlack_400Regular',
      body: 'SpaceGrotesk_500Medium',
      bodySemi: 'SpaceGrotesk_600SemiBold',
      bodyBold: 'SpaceGrotesk_700Bold',
    });
  });

  it('pins card sizes', () => {
    expect(cardSizes.hand).toEqual({ width: 64, height: 90 });
    expect(cardSizes.discard).toEqual({ width: 76, height: 106 });
    expect(cardSizes.mini).toEqual({ width: 22, height: 31 });
  });

  it('pins shadows and radii', () => {
    expect(shadows.card).toEqual({ dx: 3, dy: 3 });
    expect(radii.card).toBe(8);
  });

  it('provides four seat tints', () => {
    expect(seatTints).toHaveLength(4);
  });
});
