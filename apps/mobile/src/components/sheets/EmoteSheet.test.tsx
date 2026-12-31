import {
  StyleSheet,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';

import { EmoteSheet } from '@/components/sheets/EmoteSheet';
import { useThemeStore } from '@/store/theme';
import { EMOTE_CATALOG } from '@/game/emotes';

function styleOf(node: {
  props: { style?: StyleProp<ViewStyle> };
}): ViewStyle & TextStyle {
  return (StyleSheet.flatten(node.props.style) ?? {}) as ViewStyle &
    TextStyle;
}

function findAncestor(
  node: TestInstance,
  predicate: (candidate: TestInstance) => boolean,
): TestInstance | null {
  let current: TestInstance | null = node.parent;
  while (current !== null) {
    if (predicate(current)) {
      return current;
    }
    current = current.parent;
  }
  return null;
}

describe('EmoteSheet', () => {
  afterEach(() => {
    useThemeStore.setState({ preference: 'system' });
  });

  it('renders nothing when hidden', async () => {
    const { toJSON } = await render(
      <EmoteSheet visible={false} onPick={jest.fn()} onClose={jest.fn()} />,
    );

    expect(toJSON()).toBeNull();
    expect(screen.queryByText('Emote')).toBeNull();
    expect(screen.queryByTestId('sheet-backdrop')).toBeNull();
  });

  it('shows the title and all nine catalog buttons in order with labels and glyphs', async () => {
    await render(
      <EmoteSheet visible onPick={jest.fn()} onClose={jest.fn()} />,
    );

    expect(screen.getByRole('header', { name: 'Emote' })).toBeOnTheScreen();

    const expected = [
      ['laugh', '😂', 'Laugh'],
      ['cry', '😭', 'Cry'],
      ['angry', '😡', 'Angry'],
      ['cool', '😎', 'Cool'],
      ['clap', '👏', 'Clap'],
      ['handshake', '🤝', 'Handshake'],
      ['gg', 'GG', 'GG'],
      ['oops', 'Oops', 'Oops'],
      ['middle_finger', '🖕', 'Middle finger'],
    ] as const;

    expect(expected.map(([id]) => id)).toEqual(
      EMOTE_CATALOG.map((entry) => entry.id),
    );

    for (const [id, glyph, label] of expected) {
      const button = screen.getByTestId(`emote-${id}`);
      expect(button).toBeOnTheScreen();
      expect(button).toBe(
        screen.getByRole('button', { name: label }),
      );
      expect(within(button).getByText(glyph)).toBeOnTheScreen();
    }

    const grid = screen.getByTestId('emote-grid');
    for (const [id] of expected) {
      expect(within(grid).getByTestId(`emote-${id}`)).toBeOnTheScreen();
    }
  });

  it('renders the nine buttons in a wrapping 3x3 grid', async () => {
    await render(
      <EmoteSheet visible onPick={jest.fn()} onClose={jest.fn()} />,
    );

    const grid = screen.getByTestId('emote-grid');
    expect(styleOf(grid)).toMatchObject({
      flexDirection: 'row',
      flexWrap: 'wrap',
    });
    const buttons = within(grid).getAllByRole('button');
    expect(buttons).toHaveLength(9);
  });

  it('sizes word glyphs smaller than emoji glyphs', async () => {
    await render(
      <EmoteSheet visible onPick={jest.fn()} onClose={jest.fn()} />,
    );

    const emojiSize = styleOf(
      within(screen.getByTestId('emote-laugh')).getByText('😂'),
    ).fontSize;
    const ggSize = styleOf(
      within(screen.getByTestId('emote-gg')).getByText('GG'),
    ).fontSize;
    const oopsSize = styleOf(
      within(screen.getByTestId('emote-oops')).getByText('Oops'),
    ).fontSize;

    expect(typeof emojiSize).toBe('number');
    expect(emojiSize).toBeGreaterThan(ggSize as number);
    expect(ggSize).toBe(oopsSize);
  });

  it('calls onPick with each emote id without closing on its own', async () => {
    const onPick = jest.fn();
    const onClose = jest.fn();
    await render(<EmoteSheet visible onPick={onPick} onClose={onClose} />);

    for (const entry of EMOTE_CATALOG) {
      await fireEvent.press(screen.getByTestId(`emote-${entry.id}`));
    }

    expect(onPick.mock.calls.map(([id]) => id)).toEqual(
      EMOTE_CATALOG.map((entry) => entry.id),
    );
    expect(onPick).toHaveBeenCalledTimes(9);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes from the Close button, the backdrop, and modal requestClose', async () => {
    const onClose = jest.fn();
    await render(
      <EmoteSheet visible onPick={jest.fn()} onClose={onClose} />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(2);

    await fireEvent(screen.getByTestId('emote-modal'), 'requestClose');
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('disables all emote buttons when disabled while keeping close actions usable', async () => {
    const onPick = jest.fn();
    const onClose = jest.fn();
    await render(
      <EmoteSheet
        visible
        disabled
        onPick={onPick}
        onClose={onClose}
      />,
    );

    for (const entry of EMOTE_CATALOG) {
      const button = screen.getByTestId(`emote-${entry.id}`);
      expect(button).toBeDisabled();
      expect(button.props.accessibilityState).toMatchObject({
        disabled: true,
      });
      await fireEvent.press(button);
    }
    expect(onPick).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('uses dark theme tokens for the sheet, backdrop, buttons, and glyphs', async () => {
    useThemeStore.setState({ preference: 'dark' });
    await render(
      <EmoteSheet visible onPick={jest.fn()} onClose={jest.fn()} />,
    );

    const title = screen.getByText('Emote');
    expect(styleOf(title)).toMatchObject({ color: '#F2EBDD' });
    expect(
      findAncestor(
        title,
        (node) => styleOf(node).backgroundColor === 'rgba(0,0,0,0.6)',
      ),
    ).not.toBeNull();
    expect(
      findAncestor(
        title,
        (node) =>
          styleOf(node).backgroundColor === '#24211C' &&
          styleOf(node).borderColor === '#F2EBDD' &&
          styleOf(node).borderWidth === 2,
      ),
    ).not.toBeNull();

    const laugh = screen.getByTestId('emote-laugh');
    expect(styleOf(laugh)).toMatchObject({
      backgroundColor: '#161513',
      borderColor: '#F2EBDD',
    });
    expect(
      styleOf(within(laugh).getByText('😂')),
    ).toMatchObject({ color: '#F2EBDD' });
  });
});
