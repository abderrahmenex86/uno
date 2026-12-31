import { AccessibilityInfo, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import type { EmoteId } from '@uno/protocol';
import type { TestInstance } from 'test-renderer';

import { EmoteBubble } from '@/components/EmoteBubble';
import { useThemeStore } from '@/store/theme';

function styleOf(node: {
  props: { style?: StyleProp<ViewStyle> };
}): ViewStyle {
  return (StyleSheet.flatten(node.props.style) ?? {}) as ViewStyle;
}

function childElements(node: TestInstance): TestInstance[] {
  return node.children.filter(
    (child): child is TestInstance => typeof child !== 'string',
  );
}

describe('EmoteBubble', () => {
  afterEach(() => {
    useThemeStore.setState({ preference: 'system' });
    jest.restoreAllMocks();
  });

  it('renders the glyph with its testID and accessible player label', async () => {
    await render(
      <EmoteBubble playerId="p2" playerName="Aya" emoteId="laugh" />,
    );

    const bubble = screen.getByTestId('emote-bubble-p2');
    expect(bubble).toBeOnTheScreen();
    expect(bubble).toBe(screen.getByLabelText('Aya: Laugh'));
    expect(screen.getByText('😂')).toBeOnTheScreen();
  });

  it('labels the middle finger emote and renders word glyphs', async () => {
    const finger = await render(
      <EmoteBubble
        playerId="p2"
        playerName="Aya"
        emoteId="middle_finger"
      />,
    );
    expect(screen.getByLabelText('Aya: Middle finger')).toBeOnTheScreen();
    expect(screen.getByText('🖕')).toBeOnTheScreen();
    await finger.unmount();

    const word = await render(
      <EmoteBubble playerId="p1" playerName="Yacine" emoteId="gg" />,
    );
    expect(screen.getByTestId('emote-bubble-p1')).toBe(
      screen.getByLabelText('Yacine: GG'),
    );
    expect(screen.getByText('GG')).toBeOnTheScreen();
    await word.unmount();

    await render(
      <EmoteBubble playerId="p3" playerName="Nora" emoteId="oops" />,
    );
    expect(screen.getByLabelText('Nora: Oops')).toBeOnTheScreen();
  });

  it('renders nothing for an unknown emote id without crashing', async () => {
    const { toJSON } = await render(
      <EmoteBubble
        playerId="p2"
        playerName="Aya"
        emoteId={'unknown' as EmoteId}
      />,
    );

    expect(toJSON()).toBeNull();
    expect(screen.queryByTestId('emote-bubble-p2')).toBeNull();
  });

  it('keeps the bubble static when reduce motion is enabled', async () => {
    const spy = jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(true);
    try {
      await render(
        <EmoteBubble playerId="p2" playerName="Aya" emoteId="clap" />,
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.getByTestId('emote-bubble-p2')).toBeOnTheScreen();
      expect(styleOf(screen.getByTestId('emote-bubble-p2')).transform).toEqual(
        [{ scale: 1 }],
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('uses dark theme tokens for the pill, shadow, and glyph', async () => {
    useThemeStore.setState({ preference: 'dark' });
    await render(
      <EmoteBubble playerId="p2" playerName="Aya" emoteId="laugh" />,
    );

    const bubble = screen.getByTestId('emote-bubble-p2');
    const [shadow, pill] = childElements(bubble);
    expect(shadow).toBeDefined();
    expect(pill).toBeDefined();
    expect(styleOf(shadow!)).toMatchObject({ backgroundColor: '#000000' });
    expect(styleOf(pill!)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('😂'))).toMatchObject({
      color: '#F2EBDD',
    });
  });
});
