import {
  cardSizes,
  darkTheme,
  fonts,
  lightTheme,
  palette,
  radii,
  seatTints,
  shadows,
  suitColors,
} from '@/theme/tokens';

describe('theme tokens', () => {
  it('pins the fixed brand palette', () => {
    expect(palette).toEqual({
      cream: '#FFFDF6',
      ink: '#171717',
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

  it('keeps fixed brand colors identical across both themes', () => {
    expect(palette.yellowOffset).toBe(lightTheme.primaryShadow);
    expect(palette.yellowOffset).toBe(darkTheme.primaryShadow);
    expect(palette.red).toBe(lightTheme.dangerFill);
    expect(palette.red).toBe(darkTheme.dangerFill);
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
    expect(cardSizes.hand).toEqual({ width: 76, height: 106 });
    expect(cardSizes.discard).toEqual({ width: 92, height: 128 });
    expect(cardSizes.draw).toEqual({ width: 60, height: 84 });
    expect(cardSizes.mini).toEqual({ width: 22, height: 31 });
  });

  it('pins shadows and radii', () => {
    expect(shadows.card).toEqual({ dx: 3, dy: 3 });
    expect(radii.card).toBe(8);
  });

  it('provides four seat tints', () => {
    expect(seatTints).toHaveLength(4);
  });

  describe('runtime themes', () => {
    it('pins every lightTheme token to the Paper & Ink values', () => {
      expect(lightTheme).toEqual({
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
    });

    it('pins every darkTheme token to the inverted Ink & Paper values', () => {
      expect(darkTheme).toEqual({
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
    });

    it('freezes both theme color sets', () => {
      expect(Object.isFrozen(lightTheme)).toBe(true);
      expect(Object.isFrozen(darkTheme)).toBe(true);
    });
  });
});
