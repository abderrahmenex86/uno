import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import {
  DeviceEventEmitter,
  Platform,
  StyleSheet,
} from 'react-native';
import {
  ITEM_PROMPT_MAX_LENGTH,
  type RoomPlayerInfo,
} from '@uno/protocol';

import {
  UseItemSheet,
  type UseItemSheetProps,
} from '@/components/sheets/UseItemSheet';
import { shopItem } from '@/game/shop';

function makePlayer(
  id: string,
  name: string,
  overrides: Partial<RoomPlayerInfo> = {},
): RoomPlayerInfo {
  return {
    id,
    name,
    isHost: false,
    online: true,
    cardCount: 0,
    score: 0,
    ...overrides,
  };
}

const TARGETS: RoomPlayerInfo[] = [
  makePlayer('p2', 'Yacine'),
  makePlayer('p3', 'Nora'),
];

function makeProps(
  overrides: Partial<UseItemSheetProps> = {},
): UseItemSheetProps {
  return {
    visible: true,
    item: shopItem('dare'),
    targets: TARGETS,
    onSend: jest.fn(),
    onClose: jest.fn(),
    ...overrides,
  };
}

describe('UseItemSheet', () => {
  it('renders nothing when hidden or when there is no item', async () => {
    const hidden = await render(
      <UseItemSheet {...makeProps({ visible: false })} />,
    );
    expect(hidden.toJSON()).toBeNull();
    await hidden.unmount();

    const noItem = await render(
      <UseItemSheet {...makeProps({ item: null })} />,
    );
    expect(noItem.toJSON()).toBeNull();
    expect(screen.queryByTestId('sheet-backdrop')).toBeNull();
  });

  it('shows the title, target rows, and prompt input', async () => {
    await render(<UseItemSheet {...makeProps()} />);

    expect(screen.getByText('Use Dare')).toBeOnTheScreen();
    const first = screen.getByRole('button', { name: 'Target Yacine' });
    const second = screen.getByRole('button', { name: 'Target Nora' });
    expect(first.props.accessibilityState).toMatchObject({ selected: false });
    expect(second.props.accessibilityState).toMatchObject({ selected: false });

    const input = screen.getByLabelText('Prompt');
    expect(input.props.placeholder).toBe('Type your truth or dare…');
    expect(input.props.maxLength).toBe(ITEM_PROMPT_MAX_LENGTH);
    expect(input.props.maxLength).toBe(280);
    expect(input.props.multiline).toBe(true);
  });

  it('wraps the sheet content in a keyboard-avoiding container', async () => {
    await render(<UseItemSheet {...makeProps()} />);

    const avoider = screen.getByTestId('use-item-keyboard-avoiding');
    expect(avoider).toBeOnTheScreen();
    expect(avoider.props.pointerEvents).toBe('box-none');
    expect(within(avoider).getByLabelText('Prompt')).toBeOnTheScreen();
    expect(within(avoider).getByRole('button', { name: 'Send' })).toBeOnTheScreen();
  });

  it('pads the sheet above the Android keyboard without collapsing its height', async () => {
    const originalPlatform = Platform.OS;
    Platform.OS = 'android';
    try {
      await render(<UseItemSheet {...makeProps()} />);

      const avoider = screen.getByTestId('use-item-keyboard-avoiding');
      await fireEvent(avoider, 'layout', {
        persist: () => {},
        nativeEvent: {
          layout: { x: 0, y: 12, width: 411, height: 890 },
        },
      });

      await act(async () => {
        DeviceEventEmitter.emit('keyboardDidShow', {
          duration: 0,
          easing: 'keyboard',
          endCoordinates: {
            screenX: 0,
            screenY: 584,
            width: 411,
            height: 330,
          },
        });
      });

      const shown = screen.getByTestId('use-item-keyboard-avoiding');
      expect(shown).toHaveStyle({ paddingBottom: 318 });
      expect(StyleSheet.flatten(shown.props.style).height).toBeUndefined();
      expect(within(shown).getByLabelText('Prompt')).toBeOnTheScreen();

      await act(async () => {
        DeviceEventEmitter.emit('keyboardDidHide', {
          duration: 0,
          easing: 'keyboard',
          endCoordinates: {
            screenX: 0,
            screenY: 914,
            width: 411,
            height: 0,
          },
        });
      });

      expect(
        screen.getByTestId('use-item-keyboard-avoiding'),
      ).toHaveStyle({ paddingBottom: 0 });
    } finally {
      Platform.OS = originalPlatform;
    }
  });

  it('keeps Send disabled until a target is selected and the prompt is not blank', async () => {
    const props = makeProps();
    await render(<UseItemSheet {...props} />);

    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Target Yacine' }));
    expect(send).toBeDisabled();

    await fireEvent.changeText(screen.getByLabelText('Prompt'), '   ');
    expect(send).toBeDisabled();

    await fireEvent.press(send);
    expect(props.onSend).not.toHaveBeenCalled();

    await fireEvent.changeText(
      screen.getByLabelText('Prompt'),
      'Do ten push-ups',
    );
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  it('selects a single target and updates accessibility selection state', async () => {
    await render(<UseItemSheet {...makeProps()} />);

    const first = screen.getByRole('button', { name: 'Target Yacine' });
    const second = screen.getByRole('button', { name: 'Target Nora' });

    await fireEvent.press(first);
    expect(
      screen.getByRole('button', { name: 'Target Yacine' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });
    expect(
      screen.getByRole('button', { name: 'Target Nora' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false });

    await fireEvent.press(second);
    expect(
      screen.getByRole('button', { name: 'Target Yacine' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false });
    expect(
      screen.getByRole('button', { name: 'Target Nora' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });
  });

  it('sends the selected target and trimmed prompt', async () => {
    const props = makeProps();
    await render(<UseItemSheet {...props} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Target Nora' }));
    await fireEvent.changeText(
      screen.getByLabelText('Prompt'),
      '  Sing the chorus  ',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    expect(props.onSend).toHaveBeenCalledWith('p3', 'Sing the chorus');
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });

  it('drops a selected target that disappears from the target list', async () => {
    const props = makeProps();
    const { rerender } = await render(<UseItemSheet {...props} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Target Nora' }));
    await fireEvent.changeText(screen.getByLabelText('Prompt'), 'Tell a story');
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();

    await rerender(
      <UseItemSheet {...props} targets={[TARGETS[0]!]} />,
    );

    expect(screen.queryByRole('button', { name: 'Target Nora' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Target Yacine' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false });
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(props.onSend).not.toHaveBeenCalled();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Target Yacine' }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(props.onSend).toHaveBeenCalledWith('p2', 'Tell a story');
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });

  it('calls onClose from Cancel, the backdrop, and modal requestClose', async () => {
    const props = makeProps();
    await render(<UseItemSheet {...props} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(props.onClose).toHaveBeenCalledTimes(2);

    await fireEvent(screen.getByTestId('use-item-modal'), 'requestClose');
    expect(props.onClose).toHaveBeenCalledTimes(3);
  });

  it('resets target and prompt after closing and reopening', async () => {
    const props = makeProps();
    const { rerender } = await render(<UseItemSheet {...props} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Target Yacine' }));
    await fireEvent.changeText(screen.getByLabelText('Prompt'), 'Draft text');

    await rerender(<UseItemSheet {...props} visible={false} />);
    await rerender(<UseItemSheet {...props} visible />);

    expect(screen.getByLabelText('Prompt')).toHaveDisplayValue('');
    expect(
      screen.getByRole('button', { name: 'Target Yacine' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false });

    await fireEvent.press(screen.getByRole('button', { name: 'Target Nora' }));
    await fireEvent.changeText(screen.getByLabelText('Prompt'), 'Again');
    await rerender(<UseItemSheet {...props} item={shopItem('truth')} />);

    expect(screen.getByText('Use Truth')).toBeOnTheScreen();
    expect(screen.getByLabelText('Prompt')).toHaveDisplayValue('');
    expect(
      screen.getByRole('button', { name: 'Target Nora' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false });
  });
});
