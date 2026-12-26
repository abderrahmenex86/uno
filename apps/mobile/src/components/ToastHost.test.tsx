import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ToastHost } from '@/components/ToastHost';
import { createSessionStore, type SessionStore } from '@/store/session';

function makeStore(): SessionStore {
  return createSessionStore({
    createSocket: () => ({
      connect: () => undefined,
      send: () => true,
      close: () => undefined,
      setForeground: () => undefined,
      dispose: () => undefined,
    }),
    generateCode: () => 'K7M2QX',
    now: () => 1_000,
    saveRecentRoom: () => undefined,
    clearRecentRoom: () => undefined,
  });
}

describe('ToastHost', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders a toast as a polite live-region pill and dismisses it on press', async () => {
    const store = makeStore();
    await render(<ToastHost store={store} />);
    expect(screen.queryByText('Something failed')).toBeNull();

    await act(async () => {
      store.getState().toast('Something failed');
    });

    const toast = screen.getByText('Something failed');
    expect(toast).toBeOnTheScreen();
    expect(screen.getByTestId('toast-1')).toHaveProp(
      'accessibilityLiveRegion',
      'polite',
    );
    expect(store.getState().toasts).toHaveLength(1);

    await fireEvent.press(toast);

    expect(screen.queryByText('Something failed')).toBeNull();
    expect(store.getState().toasts).toHaveLength(0);
  });

  it('auto-dismisses each toast after 3500 ms', async () => {
    jest.useFakeTimers();
    const store = makeStore();
    await render(<ToastHost store={store} />);

    await act(async () => {
      store.getState().toast('Something failed');
    });
    expect(screen.getByText('Something failed')).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(3499);
    });
    expect(screen.getByText('Something failed')).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Something failed')).toBeNull();
    expect(store.getState().toasts).toHaveLength(0);
  });

  it('times out each toast from its own appearance time', async () => {
    jest.useFakeTimers();
    const store = makeStore();
    await render(<ToastHost store={store} />);

    await act(async () => {
      store.getState().toast('First');
    });
    await act(async () => {
      jest.advanceTimersByTime(2_000);
    });
    await act(async () => {
      store.getState().toast('Second');
    });

    await act(async () => {
      jest.advanceTimersByTime(1_500);
    });
    expect(screen.queryByText('First')).toBeNull();
    expect(screen.getByText('Second')).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(2_000);
    });
    expect(screen.queryByText('Second')).toBeNull();
    expect(store.getState().toasts).toHaveLength(0);
  });

  it('clears pending timers on unmount', async () => {
    jest.useFakeTimers();
    const store = makeStore();
    const { unmount } = await render(<ToastHost store={store} />);

    await act(async () => {
      store.getState().toast('Stays queued');
    });
    await unmount();

    await act(async () => {
      jest.advanceTimersByTime(3_500);
    });
    expect(store.getState().toasts).toHaveLength(1);
  });
});
