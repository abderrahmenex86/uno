import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { RoomView } from '@uno/protocol';

import { PenaltyBanner } from '@/components/PenaltyBanner';
import { PenaltyTray } from '@/components/PenaltyTray';
import { PromptBar } from '@/components/PromptBar';
import { UnoButton } from '@/components/UnoButton';
import {
  MenuSheet,
  type MenuSheetProps,
} from '@/components/sheets/MenuSheet';
import { OFFICIAL_RULES } from '@/game/rules';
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
    const onShield = jest.fn();
    await render(
      <PenaltyTray
        count={6}
        challengeable
        canStack
        shieldCount={0}
        onAccept={onAccept}
        onChallenge={onChallenge}
        onShield={onShield}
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
    expect(onShield).not.toHaveBeenCalled();
  });

  it('shows Challenge only when challengeable and calls onChallenge', async () => {
    const onAccept = jest.fn();
    const onChallenge = jest.fn();
    await render(
      <PenaltyTray
        count={4}
        challengeable
        canStack={false}
        shieldCount={0}
        onAccept={onAccept}
        onChallenge={onChallenge}
        onShield={() => {}}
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
        shieldCount={0}
        onAccept={() => {}}
        onChallenge={() => {}}
        onShield={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'Take +4' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Challenge' })).toBeNull();
  });

  it('hides the Shield button when shieldCount is zero', async () => {
    await render(
      <PenaltyTray
        count={4}
        challengeable={false}
        canStack={false}
        shieldCount={0}
        onAccept={() => {}}
        onChallenge={() => {}}
        onShield={() => {}}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Use Shield' })).toBeNull();
    expect(screen.queryByText(/Shield/)).toBeNull();
  });

  it('shows Shield (n) with an accessible label and calls onShield', async () => {
    const onShield = jest.fn();
    const onAccept = jest.fn();
    const onChallenge = jest.fn();
    await render(
      <PenaltyTray
        count={4}
        challengeable={false}
        canStack={false}
        shieldCount={2}
        onAccept={onAccept}
        onChallenge={onChallenge}
        onShield={onShield}
      />,
    );

    expect(screen.getByText('Shield (2)')).toBeOnTheScreen();
    const shield = screen.getByRole('button', { name: 'Use Shield' });
    expect(shield).toBeOnTheScreen();
    expect(screen.getByText('Shield (2)')).toBeOnTheScreen();

    await fireEvent.press(shield);
    expect(onShield).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
    expect(onChallenge).not.toHaveBeenCalled();
  });

  it('disables all actions including Shield when disabled', async () => {
    const onAccept = jest.fn();
    const onChallenge = jest.fn();
    const onShield = jest.fn();
    await render(
      <PenaltyTray
        count={4}
        challengeable
        canStack
        shieldCount={1}
        disabled
        onAccept={onAccept}
        onChallenge={onChallenge}
        onShield={onShield}
      />,
    );

    const accept = screen.getByRole('button', { name: 'Take +4' });
    const challenge = screen.getByRole('button', { name: 'Challenge' });
    const shield = screen.getByRole('button', { name: 'Use Shield' });
    expect(accept.props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(challenge.props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(shield.props.accessibilityState).toMatchObject({
      disabled: true,
    });

    await fireEvent.press(accept);
    await fireEvent.press(challenge);
    await fireEvent.press(shield);
    expect(onAccept).not.toHaveBeenCalled();
    expect(onChallenge).not.toHaveBeenCalled();
    expect(onShield).not.toHaveBeenCalled();
  });
});

function makeMenuView(overrides: Partial<RoomView> = {}): RoomView {
  return {
    code: 'K7M2QX',
    phase: 'playing',
    hostId: 'p1',
    settings: { ...OFFICIAL_RULES },
    players: [
      {
        id: 'p1',
        name: 'A',
        isHost: true,
        online: true,
        cardCount: 3,
        score: 0,
      },
      {
        id: 'p2',
        name: 'Aya',
        isHost: false,
        online: true,
        cardCount: 4,
        score: 0,
      },
    ],
    you: { id: 'p1', name: 'A', isHost: true },
    game: null,
    offlineWaitInMs: null,
    ...overrides,
  };
}

function renderMenu(overrides: Partial<MenuSheetProps> = {}) {
  return render(
    <MenuSheet
      visible
      view={makeMenuView()}
      onCopyCode={() => {}}
      onRemovePlayer={() => {}}
      onBackToLobby={() => {}}
      onForfeit={() => {}}
      onLeave={() => {}}
      onCloseRoom={() => {}}
      onDismiss={() => {}}
      seerCount={2}
      onUseSeer={() => {}}
      {...overrides}
    />,
  );
}

describe('MenuSheet Items section', () => {
  it('shows Items with Use Seer (n) while online and playing and calls onUseSeer', async () => {
    const onUseSeer = jest.fn();
    await renderMenu({ onUseSeer, seerCount: 2 });

    expect(screen.getByText('Items')).toBeOnTheScreen();
    expect(screen.getByText('Use Seer (2)')).toBeOnTheScreen();
    const useSeer = screen.getByRole('button', { name: 'Use Seer' });
    await fireEvent.press(useSeer);
    expect(onUseSeer).toHaveBeenCalledTimes(1);
  });

  it('hides Items when seerCount is zero', async () => {
    await renderMenu({ seerCount: 0 });

    expect(screen.queryByText('Items')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use Seer' })).toBeNull();
  });

  it('hides Items outside the playing phase', async () => {
    const matchOver = await renderMenu({
      view: makeMenuView({ phase: 'matchOver' }),
    });
    expect(screen.queryByText('Items')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use Seer' })).toBeNull();
    await matchOver.unmount();

    const roundOver = await renderMenu({
      view: makeMenuView({ phase: 'roundOver' }),
    });
    expect(screen.queryByText('Items')).toBeNull();
    await roundOver.unmount();
  });

  it('hides Items in training even with seer inventory', async () => {
    await renderMenu({ training: true, seerCount: 2 });

    expect(screen.queryByText('Items')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use Seer' })).toBeNull();
  });

  it('disables Use Seer when disabled', async () => {
    const onUseSeer = jest.fn();
    await renderMenu({ disabled: true, onUseSeer, seerCount: 1 });

    const useSeer = screen.getByRole('button', { name: 'Use Seer' });
    expect(useSeer.props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await fireEvent.press(useSeer);
    expect(onUseSeer).not.toHaveBeenCalled();
  });
});
