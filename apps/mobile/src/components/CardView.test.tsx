import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import type { Card } from '@uno/protocol';

import { CardBack, CardView } from '@/components/CardView';

const red7: Card = { id: 'red-7', kind: 'number', color: 'red', value: 7 };
const blueSkip: Card = { id: 'blue-skip', kind: 'skip', color: 'blue', value: null };
const greenReverse: Card = {
  id: 'green-reverse',
  kind: 'reverse',
  color: 'green',
  value: null,
};
const yellowDraw2: Card = {
  id: 'yellow-draw2',
  kind: 'draw2',
  color: 'yellow',
  value: null,
};
const wild: Card = { id: 'wild', kind: 'wild', color: null, value: null };
const wild4: Card = { id: 'wild4', kind: 'wild4', color: null, value: null };

function styleOf(testID: string): ViewStyle {
  const node = screen.getByTestId(testID);
  return (
    StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ?? ({} as ViewStyle)
  );
}

describe('CardView', () => {
  it('renders a red 7 number card with its oval and numeral', async () => {
    await render(<CardView card={red7} size="hand" state="playable" testID="c1" />);

    expect(screen.getByTestId('c1')).toBeOnTheScreen();
    expect(screen.getByTestId('card-oval')).toBeOnTheScreen();
    expect(screen.getAllByText('7').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText('Red 7, playable')).toBeOnTheScreen();
  });

  it('draws corner indices top-left and bottom-right around the center numeral', async () => {
    await render(<CardView card={red7} testID="c1" />);

    expect(screen.getAllByText('7')).toHaveLength(3);
  });

  it('renders action cards, wild cards, and the wild draw four stack', async () => {
    await render(
      <View>
        <CardView card={blueSkip} testID="skip" />
        <CardView card={greenReverse} testID="reverse" />
        <CardView card={yellowDraw2} testID="draw2" />
        <CardView card={wild} testID="wild" />
        <CardView card={wild4} testID="wild4" />
      </View>,
    );

    expect(screen.getByTestId('skip')).toBeOnTheScreen();
    expect(screen.getByTestId('reverse')).toBeOnTheScreen();
    expect(screen.getByTestId('draw2')).toBeOnTheScreen();
    expect(screen.getByTestId('wild')).toBeOnTheScreen();
    expect(screen.getByTestId('wild4')).toBeOnTheScreen();
    expect(screen.getAllByTestId('card-oval')).toHaveLength(5);
    expect(screen.getAllByText('+2')).toHaveLength(3);
    expect(screen.getAllByText('+4').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('W')).toHaveLength(2);
  });

  it('sizes cards from the theme cardSizes tokens', async () => {
    await render(
      <View>
        <CardView card={red7} size="hand" testID="hand" />
        <CardView card={red7} size="discard" testID="discard" />
        <CardView card={red7} size="mini" testID="mini" />
      </View>,
    );

    expect(styleOf('hand')).toMatchObject({ width: 76, height: 106 });
    expect(styleOf('discard')).toMatchObject({ width: 92, height: 128 });
    expect(styleOf('mini')).toMatchObject({ width: 22, height: 31 });
  });

  it('applies the transform and opacity for every visual state', async () => {
    await render(
      <View>
        <CardView card={red7} state="default" testID="default" />
        <CardView card={red7} state="playable" testID="playable" />
        <CardView card={red7} state="lifted" testID="lifted" />
        <CardView card={red7} state="selected" testID="selected" />
        <CardView card={red7} state="dim" testID="dim" />
      </View>,
    );

    expect(styleOf('default').transform).toBeUndefined();
    expect(styleOf('default').opacity).toBeUndefined();
    expect(styleOf('playable').transform).toEqual([{ translateY: -10 }]);
    expect(styleOf('lifted').transform).toEqual([{ translateY: -10 }]);
    expect(styleOf('selected').transform).toEqual([
      { translateY: -18 },
      { scale: 1.04 },
    ]);
    expect(styleOf('dim').opacity).toBe(0.45);
    expect(styleOf('dim').transform).toBeUndefined();
  });

  it('renders the dim and selected states without throwing', async () => {
    await render(
      <View>
        <CardView card={blueSkip} state="dim" testID="dim-card" />
        <CardView card={wild4} state="selected" testID="selected-card" />
      </View>,
    );

    expect(screen.getByTestId('dim-card')).toBeOnTheScreen();
    expect(screen.getByTestId('selected-card')).toBeOnTheScreen();
    expect(screen.getByLabelText('Blue Skip')).toBeOnTheScreen();
    expect(screen.getByLabelText('Wild Draw Four, selected')).toBeOnTheScreen();
  });

  it('omits the root accessibility props when accessible is false', async () => {
    await render(
      <View>
        <CardView card={red7} testID="plain" accessible={false} />
        <CardBack testID="plain-back" accessible={false} />
      </View>,
    );

    const card = screen.getByTestId('plain');
    expect(card.props.accessible).toBeUndefined();
    expect(card.props.accessibilityRole).toBeUndefined();
    expect(card.props.accessibilityLabel).toBeUndefined();

    const back = screen.getByTestId('plain-back');
    expect(back.props.accessible).toBeUndefined();
    expect(back.props.accessibilityRole).toBeUndefined();
    expect(back.props.accessibilityLabel).toBeUndefined();

    expect(screen.queryByLabelText('Red 7')).toBeNull();
    expect(screen.queryByLabelText('UNO card back')).toBeNull();
  });

  it('uses a unique halftone pattern id for each card instance', async () => {
    await render(
      <View>
        <CardView card={red7} testID="c1" />
        <CardView card={red7} testID="c2" />
      </View>,
    );

    const tree = screen.toJSON();
    const ids = new Set<string>();
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      if (node === null || typeof node !== 'object') return;
      const record = node as { props?: Record<string, unknown>; children?: unknown };
      for (const key of ['id', 'name']) {
        const value = record.props?.[key];
        if (typeof value === 'string' && value.startsWith('cardDots')) {
          ids.add(value);
        }
      }
      if (record.children) visit(record.children);
    };
    visit(tree);

    expect(ids.size).toBe(2);
  });
});

describe('CardBack', () => {
  it('renders the ink card back with the UNO ring wordmark', async () => {
    await render(<CardBack />);

    expect(screen.getByTestId('card-back')).toBeOnTheScreen();
    expect(screen.getByText('UNO')).toBeOnTheScreen();
  });

  it('scales from cardSizes and honors a custom testID', async () => {
    await render(<CardBack size="mini" testID="back-mini" />);

    expect(styleOf('back-mini')).toMatchObject({ width: 22, height: 31 });
    expect(screen.getByText('UNO')).toBeOnTheScreen();
  });

  it('renders the compact draw-pile card back size', async () => {
    await render(<CardBack size="draw" testID="back-draw" />);

    expect(styleOf('back-draw')).toMatchObject({ width: 60, height: 84 });
    expect(screen.getByText('UNO')).toBeOnTheScreen();
  });
});
