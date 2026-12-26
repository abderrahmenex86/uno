import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { palette } from '@/theme/tokens';

const noop = () => {};

function styleOf(node: { props: { style?: StyleProp<ViewStyle> } }): ViewStyle {
  return StyleSheet.flatten(node.props.style) ?? {};
}

describe('ConfirmDialog', () => {
  it('renders nothing when hidden', async () => {
    const { toJSON } = await render(
      <ConfirmDialog
        visible={false}
        title="Remove Aya?"
        confirmLabel="Remove"
        onConfirm={noop}
        onCancel={noop}
      />,
    );

    expect(toJSON()).toBeNull();
    expect(screen.queryByText('Remove Aya?')).toBeNull();
  });

  it('shows the title and message and defaults the cancel label to Cancel', async () => {
    await render(
      <ConfirmDialog
        visible
        title="Leave the room?"
        message="You can rejoin with this code while your seat is still open."
        confirmLabel="Leave"
        onConfirm={noop}
        onCancel={noop}
      />,
    );

    expect(screen.getByText('Leave the room?')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'You can rejoin with this code while your seat is still open.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Leave' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeOnTheScreen();
  });

  it('calls onConfirm and onCancel from the dialog buttons', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();

    await render(
      <ConfirmDialog
        visible
        title="Remove Aya?"
        confirmLabel="Remove"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('supports a custom cancel label and destructive red confirm', async () => {
    const onCancel = jest.fn();

    await render(
      <ConfirmDialog
        visible
        title="Leave the room?"
        confirmLabel="Leave"
        cancelLabel="Stay"
        destructive
        onConfirm={noop}
        onCancel={onCancel}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    const confirm = screen.getByRole('button', { name: 'Leave' });
    expect(styleOf(confirm)).toMatchObject({ backgroundColor: palette.red });

    await fireEvent.press(screen.getByRole('button', { name: 'Stay' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
