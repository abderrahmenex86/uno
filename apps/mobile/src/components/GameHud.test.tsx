import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { PenaltyBanner } from '@/components/PenaltyBanner';
import { PenaltyTray } from '@/components/PenaltyTray';
import { PromptBar } from '@/components/PromptBar';
import { UnoButton } from '@/components/UnoButton';
import { palette } from '@/theme/tokens';

function styleOf(testID: string): ViewStyle {
  const node = screen.getByTestId(testID);
  return (
    StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ??
    ({} as ViewStyle)
  );
}

describe('PromptBar', () => {
  it('renders the prompt text on a yellow strip with a polite live region', async () => {
    await render(<PromptBar text="Your turn — play a card or draw" />);

    const bar = screen.getByTestId('prompt-bar');
    expect(bar).toBeOnTheScreen();
    expect(bar.props.accessibilityLiveRegion).toBe('polite');
    expect(bar.props.accessibilityLabel).toBe(
      'Your turn — play a card or draw',
    );
    expect(
      screen.getByText('Your turn — play a card or draw'),
    ).toBeOnTheScreen();
    expect(styleOf('prompt-bar').backgroundColor).toBe(palette.yellow);
  });

  it('announces updated prompt text', async () => {
    const { rerender } = await render(<PromptBar text="Your turn" />);
    expect(screen.getByText('Your turn')).toBeOnTheScreen();

    await rerender(<PromptBar text="Aya's turn" />);
    expect(screen.getByText("Aya's turn")).toBeOnTheScreen();
  });
});

describe('PenaltyBanner', () => {
  it('renders the penalty text in an ink-bordered banner', async () => {
    await render(<PenaltyBanner text="+6 to Aya — stack or take" />);

    const banner = screen.getByTestId('penalty-banner');
    expect(banner).toBeOnTheScreen();
    expect(screen.getByText('+6 to Aya — stack or take')).toBeOnTheScreen();
    expect(styleOf('penalty-banner')).toMatchObject({
      borderColor: palette.ink,
      borderWidth: 2,
    });
  });
});

describe('UnoButton', () => {
  it('renders nothing when hidden', async () => {
    const { toJSON } = await render(
      <UnoButton mode="hidden" onPress={() => {}} />,
    );

    expect(toJSON()).toBeNull();
  });

  it('renders the arm-mode UNO sticker and calls onPress', async () => {
    const onPress = jest.fn();
    await render(<UnoButton mode="arm" onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Call UNO' });
    expect(button).toBeOnTheScreen();
    expect(screen.getByText('UNO!')).toBeOnTheScreen();
    expect(styleOf('uno-button').backgroundColor).toBe(palette.yellow);

    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('blocks arm-mode presses when disabled', async () => {
    const onPress = jest.fn();
    await render(<UnoButton mode="arm" disabled onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Call UNO' });
    expect(button.props.accessibilityState).toMatchObject({
      disabled: true,
    });

    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('renders the larger call-mode sticker with Call UNO now label', async () => {
    const onPress = jest.fn();
    await render(<UnoButton mode="call" onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Call UNO now' });
    expect(button).toBeOnTheScreen();
    expect(screen.getByText('UNO!')).toBeOnTheScreen();

    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('blocks call-mode presses when disabled', async () => {
    const onPress = jest.fn();
    await render(<UnoButton mode="call" disabled onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Call UNO now' });
    expect(button.props.accessibilityState).toMatchObject({
      disabled: true,
    });

    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('renders armed mode as a non-pressable UNO! called sticker', async () => {
    const onPress = jest.fn();
    await render(<UnoButton mode="armed" onPress={onPress} />);

    expect(screen.getByText('UNO! called')).toBeOnTheScreen();
    expect(screen.getByLabelText('UNO! called')).toBeOnTheScreen();
    expect(screen.queryByRole('button')).toBeNull();
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('PenaltyTray', () => {
  it('shows Take +N and calls onAccept', async () => {
    const onAccept = jest.fn();
    const onChallenge = jest.fn();
    await render(
      <PenaltyTray
        count={6}
        challengeable
        canStack
        onAccept={onAccept}
        onChallenge={onChallenge}
      />,
    );

    const accept = screen.getByRole('button', { name: 'Take +6' });
    expect(accept).toBeOnTheScreen();
    expect(styleOf('take-penalty-button').backgroundColor).toBe(
      palette.yellow,
    );
    expect(screen.getByText('or stack a +2 / +4')).toBeOnTheScreen();

    await fireEvent.press(accept);
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onChallenge).not.toHaveBeenCalled();
  });

  it('shows Challenge only when challengeable and calls onChallenge', async () => {
    const onAccept = jest.fn();
    const onChallenge = jest.fn();
    await render(
      <PenaltyTray
        count={4}
        challengeable
        canStack={false}
        onAccept={onAccept}
        onChallenge={onChallenge}
      />,
    );

    expect(screen.queryByText('or stack a +2 / +4')).toBeNull();
    const challenge = screen.getByRole('button', { name: 'Challenge' });
    await fireEvent.press(challenge);
    expect(onChallenge).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });

  it('hides Challenge when the penalty is not challengeable', async () => {
    await render(
      <PenaltyTray
        count={4}
        challengeable={false}
        canStack={false}
        onAccept={() => {}}
        onChallenge={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'Take +4' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Challenge' })).toBeNull();
  });

  it('disables both actions when disabled', async () => {
    const onAccept = jest.fn();
    const onChallenge = jest.fn();
    await render(
      <PenaltyTray
        count={4}
        challengeable
        canStack
        disabled
        onAccept={onAccept}
        onChallenge={onChallenge}
      />,
    );

    const accept = screen.getByRole('button', { name: 'Take +4' });
    const challenge = screen.getByRole('button', { name: 'Challenge' });
    expect(accept.props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(challenge.props.accessibilityState).toMatchObject({
      disabled: true,
    });

    await fireEvent.press(accept);
    await fireEvent.press(challenge);
    expect(onAccept).not.toHaveBeenCalled();
    expect(onChallenge).not.toHaveBeenCalled();
  });
});
