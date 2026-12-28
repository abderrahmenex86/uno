import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { TrainingScreen } from '@/screens/TrainingScreen';
import { useProfile } from '@/store/profile';
import { useWalletStore } from '@/store/wallet';
import {
  TRAINING_BOT_DELAY_MS,
  TrainingSocket,
} from '@/training/trainingSocket';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn(() => true);
const mockRouter = {
  back: mockBack,
  replace: mockReplace,
  canGoBack: mockCanGoBack,
};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn().mockResolvedValue(true),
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

async function leaveTraining(): Promise<void> {
  await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
  await fireEvent.press(
    screen.getByRole('button', { name: 'Leave training' }),
  );
  expect(screen.getByText('Leave training?')).toBeOnTheScreen();
  expect(
    screen.getByText('Return to Home? Training progress is not saved.'),
  ).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
}

describe('TrainingScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.restoreAllMocks();
    jest.clearAllMocks();
    mockCanGoBack.mockReturnValue(true);
    jest
      .spyOn(Math, 'random')
      .mockReturnValue((7 + 0.5) / 0x1_0000_0000);
    useProfile.setState({ name: 'Aya', recent: null, hydrated: true });
    useWalletStore.getState().reset();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    useWalletStore.getState().reset();
    useProfile.setState({ name: '', recent: null, hydrated: false });
  });

  it('renders the offline training game against Bot', async () => {
    await render(<TrainingScreen />, { wrapper: SafeAreaWrapper });

    expect(screen.getByTestId('table-center')).toBeOnTheScreen();
    expect(
      screen.getByLabelText(/Bot, 7 cards, 0 points, online/),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('hand')).toBeOnTheScreen();
    expect(screen.queryByText('Room code')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Shop' })).toBeNull();
  });

  it('leaves training back to Home when navigation history exists', async () => {
    await render(<TrainingScreen />, { wrapper: SafeAreaWrapper });

    await leaveTraining();

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('replaces with Home when there is no navigation history to go back to', async () => {
    mockCanGoBack.mockReturnValue(false);
    await render(<TrainingScreen />, { wrapper: SafeAreaWrapper });

    await leaveTraining();

    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('unmount disposes training timers', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const disposeSpy = jest.spyOn(TrainingSocket.prototype, 'dispose');

    const { unmount } = await render(<TrainingScreen />, {
      wrapper: SafeAreaWrapper,
    });
    await unmount();

    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(TRAINING_BOT_DELAY_MS * 3);
    });
    expect(consoleError).not.toHaveBeenCalled();
  });
});
