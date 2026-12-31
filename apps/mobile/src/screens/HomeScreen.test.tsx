import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RulesConfig } from '@uno/protocol';
import type { ReactNode } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  HomeScreen,
  HomeView,
  type HomeViewProps,
} from '@/screens/HomeScreen';
import type { SavedRoom } from '@/storage/profile';
import { SOUND_MUTED_STORAGE_KEY } from '@/storage/sound';
import { useProfile } from '@/store/profile';
import { useRulesStore } from '@/store/rules';
import { useSession } from '@/store/session';
import { useSoundStore } from '@/store/sound';
import { useWalletStore } from '@/store/wallet';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

function SafeAreaWrapper({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      {children}
    </SafeAreaProvider>
  );
}

const RECENT_ROOM: SavedRoom = {
  code: 'K7M2QX',
  token: 'tok-123',
  name: 'Aya',
  savedAt: 1_000,
};

function makeProps(overrides: Partial<HomeViewProps> = {}): HomeViewProps {
  return {
    initialName: 'Aya',
    recentRoom: null,
    joining: false,
    notice: null,
    onCreate: jest.fn(),
    onJoin: jest.fn(),
    onRejoin: jest.fn(),
    onStartTraining: jest.fn(),
    onDismissNotice: jest.fn(),
    points: 120,
    inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
    permanentSpecialBoost: false,
    onBuyItem: jest.fn(),
    ...overrides,
  };
}

async function renderHome(overrides: Partial<HomeViewProps> = {}) {
  const props = makeProps(overrides);
  const result = await render(<HomeView {...props} />, {
    wrapper: SafeAreaWrapper,
  });
  return { props, ...result };
}

describe('HomeView', () => {
  it('renders the wordmark, initial name, and actions with join gated', async () => {
    await renderHome({ initialName: 'Yacine' });

    expect(screen.getByText('UNO')).toBeOnTheScreen();
    expect(screen.getByLabelText('Your name')).toHaveDisplayValue('Yacine');
    expect(screen.getByLabelText('Your name')).toHaveProp(
      'placeholder',
      'Player',
    );
    expect(screen.getByRole('button', { name: 'Create room' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Join room' })).toBeDisabled();
    expect(screen.queryByText(/^Rejoin /)).toBeNull();
  });

  it('filters and uppercases the room code, gates Join room, and calls onJoin', async () => {
    const { props } = await renderHome();

    await fireEvent.changeText(screen.getByLabelText('Room code'), 'k7m2- qx');

    expect(screen.getByLabelText('Room code')).toHaveDisplayValue('K7M2QX');
    expect(screen.getByRole('button', { name: 'Join room' })).toBeEnabled();
    expect(screen.getByLabelText('Room code')).toHaveProp(
      'autoCapitalize',
      'characters',
    );
    expect(screen.getByLabelText('Room code')).toHaveProp('autoCorrect', false);
    expect(screen.getByLabelText('Room code')).toHaveProp('maxLength', 6);

    await fireEvent.press(screen.getByRole('button', { name: 'Join room' }));

    expect(props.onJoin).toHaveBeenCalledWith('K7M2QX', 'Aya');
    expect(props.onJoin).toHaveBeenCalledTimes(1);
  });

  it('keeps Join room disabled until 6 valid code characters are present', async () => {
    await renderHome();
    const codeInput = screen.getByLabelText('Room code');

    await fireEvent.changeText(codeInput, 'K7M2Q');
    expect(screen.getByRole('button', { name: 'Join room' })).toBeDisabled();

    await fireEvent.changeText(codeInput, 'K7M2Q0');
    expect(codeInput).toHaveDisplayValue('K7M2Q');
    expect(screen.getByRole('button', { name: 'Join room' })).toBeDisabled();

    await fireEvent.changeText(codeInput, 'K7M2QX');
    expect(screen.getByRole('button', { name: 'Join room' })).toBeEnabled();
  });

  it('normalizes the name on join and create', async () => {
    const { props } = await renderHome();

    await fireEvent.changeText(screen.getByLabelText('Your name'), '  Aya   Noor  ');
    await fireEvent.changeText(screen.getByLabelText('Room code'), 'K7M2QX');
    await fireEvent.press(screen.getByRole('button', { name: 'Join room' }));

    expect(props.onJoin).toHaveBeenCalledWith('K7M2QX', 'Aya Noor');

    await fireEvent.press(screen.getByRole('button', { name: 'Create room' }));
    expect(props.onCreate).toHaveBeenCalledWith('Aya Noor');
  });

  it('shows a local error and does not create for a blank name', async () => {
    const { props } = await renderHome();

    await fireEvent.changeText(screen.getByLabelText('Your name'), '   ');
    await fireEvent.press(screen.getByRole('button', { name: 'Create room' }));

    expect(screen.getByText('Enter a name (1–16 characters)')).toBeOnTheScreen();
    expect(props.onCreate).not.toHaveBeenCalled();
  });

  it('shows a local error and does not create for a name over 16 characters', async () => {
    const { props } = await renderHome();

    await fireEvent.changeText(
      screen.getByLabelText('Your name'),
      'ABCDEFGHIJKLMNOPQ',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Create room' }));

    expect(screen.getByText('Enter a name (1–16 characters)')).toBeOnTheScreen();
    expect(props.onCreate).not.toHaveBeenCalled();
  });

  it('clears the local name error after a valid submit', async () => {
    const { props } = await renderHome();

    await fireEvent.changeText(screen.getByLabelText('Your name'), '  ');
    await fireEvent.press(screen.getByRole('button', { name: 'Create room' }));
    expect(screen.getByText('Enter a name (1–16 characters)')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText('Your name'), 'Aya');
    await fireEvent.press(screen.getByRole('button', { name: 'Create room' }));

    expect(screen.queryByText('Enter a name (1–16 characters)')).toBeNull();
    expect(props.onCreate).toHaveBeenCalledWith('Aya');
  });

  it('shows Rejoin for a recent room and calls onRejoin with the saved room', async () => {
    const { props } = await renderHome({ recentRoom: RECENT_ROOM });

    const rejoin = screen.getByRole('button', { name: 'Rejoin K7M2QX' });
    expect(rejoin).toBeOnTheScreen();

    await fireEvent.press(rejoin);

    expect(props.onRejoin).toHaveBeenCalledWith(RECENT_ROOM, 'Aya');
    expect(props.onRejoin).toHaveBeenCalledTimes(1);
  });

  it('hides Rejoin when there is no recent room', async () => {
    await renderHome({ recentRoom: null });

    expect(screen.queryByText('Rejoin K7M2QX')).toBeNull();
  });

  it('shows a notice alert and calls onDismissNotice when dismissed', async () => {
    const { props } = await renderHome({ notice: 'Room not found' });

    const alert = screen.getByRole('alert');
    expect(alert).toBeOnTheScreen();
    expect(screen.getByText('Room not found')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));

    expect(props.onDismissNotice).toHaveBeenCalledTimes(1);
  });

  it('disables all actions while joining', async () => {
    await renderHome({ joining: true, recentRoom: RECENT_ROOM });

    expect(screen.getByRole('button', { name: 'Create room' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Join room' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Rejoin K7M2QX' }),
    ).toBeDisabled();
  });

  it('shows Connecting… only on the pressed Create room button and resets', async () => {
    const { props, rerender } = await renderHome({
      recentRoom: RECENT_ROOM,
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Create room' }));
    expect(props.onCreate).toHaveBeenCalledWith('Aya');

    await rerender(<HomeView {...props} joining />);

    expect(screen.getByText('Connecting…')).toBeOnTheScreen();
    expect(screen.queryByText('Create room')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Join room' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Rejoin K7M2QX' }),
    ).toBeDisabled();
    expect(screen.getByText('Join room')).toBeOnTheScreen();
    expect(screen.getByText('Rejoin K7M2QX')).toBeOnTheScreen();

    await rerender(<HomeView {...props} joining={false} />);

    expect(screen.getByRole('button', { name: 'Create room' })).toBeEnabled();
    expect(screen.queryByText('Connecting…')).toBeNull();
  });

  it('shows Connecting… only on the pressed Join room button', async () => {
    const { props, rerender } = await renderHome({
      recentRoom: RECENT_ROOM,
    });

    await fireEvent.changeText(screen.getByLabelText('Room code'), 'K7M2QX');
    await fireEvent.press(screen.getByRole('button', { name: 'Join room' }));
    expect(props.onJoin).toHaveBeenCalledWith('K7M2QX', 'Aya');

    await rerender(<HomeView {...props} joining />);

    expect(screen.getByText('Connecting…')).toBeOnTheScreen();
    expect(screen.queryByText('Join room')).toBeNull();
    expect(screen.getByText('Create room')).toBeOnTheScreen();
    expect(screen.getByText('Rejoin K7M2QX')).toBeOnTheScreen();
  });

  it('renders the Training panel copy and starts training with the normalized name', async () => {
    const { props } = await renderHome();

    expect(screen.getAllByText('Training')).toHaveLength(2);
    expect(
      screen.getByText('Play offline against a bot. No points are earned or lost.'),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Create room' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Join room' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Shop' })).toBeOnTheScreen();
    expect(screen.getByTestId('training-button')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText('Your name'), '  Aya   Noor  ');
    await fireEvent.press(screen.getByRole('button', { name: 'Training' }));

    expect(props.onStartTraining).toHaveBeenCalledWith('Aya Noor');
    expect(props.onStartTraining).toHaveBeenCalledTimes(1);
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(props.onJoin).not.toHaveBeenCalled();
  });

  it('rejects blank and invalid names for Training without starting', async () => {
    const { props } = await renderHome();

    await fireEvent.changeText(screen.getByLabelText('Your name'), '   ');
    await fireEvent.press(screen.getByRole('button', { name: 'Training' }));

    expect(screen.getByText('Enter a name (1–16 characters)')).toBeOnTheScreen();
    expect(props.onStartTraining).not.toHaveBeenCalled();

    await fireEvent.changeText(
      screen.getByLabelText('Your name'),
      'ABCDEFGHIJKLMNOPQ',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Training' }));

    expect(screen.getByText('Enter a name (1–16 characters)')).toBeOnTheScreen();
    expect(props.onStartTraining).not.toHaveBeenCalled();
  });

  it('disables the Training button while joining', async () => {
    await renderHome({ joining: true });

    expect(screen.getByRole('button', { name: 'Training' })).toBeDisabled();
  });

  it('saves the profile name and opens /training without touching the online session', async () => {
    await AsyncStorage.clear();
    useProfile.setState({ name: '', recent: null, hydrated: false });
    useSession.getState().reset();
    mockRouter.push.mockClear();
    mockRouter.replace.mockClear();
    const createRoom = jest
      .spyOn(useSession.getState(), 'createRoom')
      .mockImplementation(() => {});

    try {
      await render(<HomeScreen />, { wrapper: SafeAreaWrapper });
      await act(async () => {});

      await fireEvent.changeText(screen.getByLabelText('Your name'), '  Aya   Noor  ');
      await fireEvent.press(screen.getByRole('button', { name: 'Training' }));

      expect(useProfile.getState().name).toBe('Aya Noor');
      expect(mockRouter.push).toHaveBeenCalledWith('/training');
      expect(createRoom).not.toHaveBeenCalled();
      expect(useSession.getState().joining).toBe(false);
      expect(useSession.getState().view).toBeNull();
    } finally {
      createRoom.mockRestore();
      useProfile.setState({ name: '', recent: null, hydrated: false });
    }
  });

  it('passes the remembered last rules to createRoom when creating a room', async () => {
    await AsyncStorage.clear();
    useProfile.setState({ name: '', recent: null, hydrated: false });
    useSession.getState().reset();
    const rules: RulesConfig = {
      stackDraw2: true,
      stackDraw4: false,
      stackDraw4OnDraw2: false,
      stackDraw2OnDraw4: false,
      sevenZero: true,
      jumpIn: false,
      drawUntilPlayable: false,
      challengeWild4: true,
      callUno: true,
      matchMode: 'to500',
    };
    useRulesStore.setState({ lastRules: rules, hydrated: true });
    const createRoom = jest
      .spyOn(useSession.getState(), 'createRoom')
      .mockImplementation(() => {});

    try {
      await render(<HomeScreen />, { wrapper: SafeAreaWrapper });
      await act(async () => {});
      await fireEvent.changeText(screen.getByLabelText('Your name'), 'Aya');
      await fireEvent.press(screen.getByRole('button', { name: 'Create room' }));

      expect(createRoom).toHaveBeenCalledWith('Aya', rules);
    } finally {
      createRoom.mockRestore();
      useRulesStore.setState({ lastRules: null, hydrated: false });
      useProfile.setState({ name: '', recent: null, hydrated: false });
    }
  });

  it('shows wallet points and opens the shop sheet', async () => {
    await renderHome({
      points: 250,
      inventory: { truth: 2, dare: 0, seer: 0, shield: 0, boost: 0 },
    });

    expect(screen.getByTestId('wallet-points')).toHaveTextContent('250 pts');
    expect(screen.queryByTestId('shop-item-truth')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));

    expect(screen.getByTestId('shop-item-truth')).toBeOnTheScreen();
    expect(screen.getByTestId('shop-item-dare')).toBeOnTheScreen();
    expect(screen.getByText('Owned: 2')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Use Truth' })).toBeNull();
  });

  it('calls onBuyItem when buying from the home shop', async () => {
    const { props } = await renderHome({
      points: 250,
      inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
    expect(screen.getByRole('button', { name: 'Buy Truth' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Buy Dare' })).toBeDisabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Buy Truth' }));
    expect(props.onBuyItem).toHaveBeenCalledWith('truth');
  });

  it('shows all six items in the home shop, buys new items, and never shows Use', async () => {
    const { props } = await renderHome({
      points: 2000,
      inventory: { truth: 1, dare: 0, seer: 0, shield: 0, boost: 1 },
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));

    for (const id of [
      'truth',
      'dare',
      'seer',
      'shield',
      'boost',
      'permanent_boost',
    ]) {
      expect(screen.getByTestId(`shop-item-${id}`)).toBeOnTheScreen();
    }
    for (const name of [
      'Truth',
      'Dare',
      'Seer',
      'Shield',
      'Special Boost',
      'Permanent Boost',
    ]) {
      expect(screen.queryByRole('button', { name: `Use ${name}` })).toBeNull();
    }

    await fireEvent.press(screen.getByRole('button', { name: 'Buy Seer' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Buy Shield' }));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Buy Special Boost' }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: 'Buy Permanent Boost' }),
    );

    expect(props.onBuyItem).toHaveBeenNthCalledWith(1, 'seer');
    expect(props.onBuyItem).toHaveBeenNthCalledWith(2, 'shield');
    expect(props.onBuyItem).toHaveBeenNthCalledWith(3, 'boost');
    expect(props.onBuyItem).toHaveBeenNthCalledWith(4, 'permanent_boost');
  });

  it('shows the owned permanent boost as owned and disables Buy in the home shop', async () => {
    const { props } = await renderHome({
      points: 5000,
      permanentSpecialBoost: true,
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));

    expect(
      within(screen.getByTestId('shop-item-permanent_boost')).getByText(
        'Owned: Yes',
      ),
    ).toBeOnTheScreen();
    const buyPermanent = screen.getByRole('button', {
      name: 'Buy Permanent Boost',
    });
    expect(buyPermanent).toBeDisabled();
    await fireEvent.press(buyPermanent);
    expect(props.onBuyItem).not.toHaveBeenCalled();
  });

  it('passes permanentSpecialBoost from the wallet store to the home shop', async () => {
    await AsyncStorage.clear();
    useProfile.setState({ name: '', recent: null, hydrated: false });
    useSession.getState().reset();
    useWalletStore.setState({
      points: 2000,
      inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
      permanentSpecialBoost: true,
    });

    const view = await render(<HomeScreen />, { wrapper: SafeAreaWrapper });
    try {
      await act(async () => {});

      await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
      expect(
        within(screen.getByTestId('shop-modal')).getByTestId('wallet-points'),
      ).toHaveTextContent('2000 pts');
      expect(
        within(screen.getByTestId('shop-item-permanent_boost')).getByText(
          'Owned: Yes',
        ),
      ).toBeOnTheScreen();
      expect(
        screen.getByRole('button', { name: 'Buy Permanent Boost' }),
      ).toBeDisabled();

      await fireEvent.press(screen.getByRole('button', { name: 'Buy Seer' }));
      expect(useWalletStore.getState()).toMatchObject({
        points: 1850,
        inventory: { seer: 1, shield: 0, boost: 0 },
      });
    } finally {
      await view.unmount();
      await act(async () => {
        useWalletStore.getState().reset();
        useProfile.setState({ name: '', recent: null, hydrated: false });
      });
    }
  });

  it('renders the sound toggle near the theme toggle and persists mute changes', async () => {
    await AsyncStorage.clear();
    useSoundStore.setState({ muted: false, hydrated: false });
    await renderHome();

    expect(screen.getByTestId('sound-toggle')).toBeOnTheScreen();
    expect(screen.getByText('Sound')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Sound on' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Sound off' }));
    await act(async () => {});

    expect(useSoundStore.getState().muted).toBe(true);
    expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('1');
    expect(
      screen.getByRole('button', { name: 'Sound off' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });
    useSoundStore.setState({ muted: false, hydrated: false });
  });
});
