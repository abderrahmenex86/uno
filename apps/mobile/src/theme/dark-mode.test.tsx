import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReactNode } from 'react';
import {
  processColor,
  StyleSheet,
  Text,
  View,
  type ColorSchemeName,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { TestInstance } from 'test-renderer';
import type { RoomView } from '@uno/protocol';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { ShopSheet } from '@/components/sheets/ShopSheet';
import { UseItemSheet } from '@/components/sheets/UseItemSheet';
import { OFFICIAL_RULES } from '@/game/rules';
import { shopItem } from '@/game/shop';
import { HomeView, type HomeViewProps } from '@/screens/HomeScreen';
import { LobbyView, type LobbyViewProps } from '@/screens/LobbyScreen';
import { useSoundStore } from '@/store/sound';
import { useThemeStore } from '@/store/theme';
import { PaperBackground } from '@/theme/PaperBackground';

let mockScheme: ColorSchemeName | null = 'light';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme,
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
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

const noop = () => {};

function styleOf(node: {
  props: { style?: StyleProp<ViewStyle> };
}): ViewStyle & TextStyle {
  return (StyleSheet.flatten(node.props.style) ?? {}) as ViewStyle &
    TextStyle;
}

function childElements(node: TestInstance): TestInstance[] {
  return node.children.filter(
    (child): child is TestInstance => typeof child !== 'string',
  );
}

function walk(node: TestInstance, visit: (node: TestInstance) => void): void {
  visit(node);
  for (const child of childElements(node)) {
    walk(child, visit);
  }
}

function containsBackground(root: TestInstance, color: string): boolean {
  let found = false;
  walk(root, (node) => {
    if (styleOf(node).backgroundColor === color) {
      found = true;
    }
  });
  return found;
}

function findNode(
  root: TestInstance,
  predicate: (node: TestInstance) => boolean,
): TestInstance | null {
  let found: TestInstance | null = null;
  walk(root, (node) => {
    if (found === null && predicate(node)) {
      found = node;
    }
  });
  return found;
}

function homeProps(overrides: Partial<HomeViewProps> = {}): HomeViewProps {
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

function lobbyView(): RoomView {
  const players = [
    {
      id: 'p1',
      name: 'Aya',
      isHost: true,
      online: true,
      cardCount: 0,
      score: 0,
    },
    {
      id: 'p2',
      name: 'Yacine',
      isHost: false,
      online: true,
      cardCount: 0,
      score: 0,
    },
  ];
  return {
    code: 'K7M2QX',
    phase: 'lobby',
    hostId: 'p1',
    settings: { ...OFFICIAL_RULES },
    players,
    you: { id: 'p1', name: 'Aya', isHost: true },
    game: null,
    offlineWaitInMs: null,
  };
}

function lobbyProps(overrides: Partial<LobbyViewProps> = {}): LobbyViewProps {
  return {
    view: lobbyView(),
    onCopyCode: jest.fn(),
    onShare: jest.fn(),
    onUpdateSettings: jest.fn(),
    onResetRules: jest.fn(),
    onRemovePlayer: jest.fn(),
    onStartGame: jest.fn(),
    onLeave: jest.fn(),
    points: 120,
    inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
    permanentSpecialBoost: false,
    onBuyItem: jest.fn(),
    onActivateBoost: jest.fn(),
    onUseItem: jest.fn(),
    onRespondItem: jest.fn(),
    ...overrides,
  };
}

describe('dark mode rendering', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    mockScheme = 'light';
    useThemeStore.setState({ preference: 'system', hydrated: false });
    useSoundStore.setState({ muted: false, hydrated: false });
  });

  afterEach(async () => {
    await act(async () => {
      useThemeStore.setState({ preference: 'system', hydrated: false });
      useSoundStore.setState({ muted: false, hydrated: false });
    });
    mockScheme = 'light';
  });

  it('paints PaperBackground with dark tokens and a themed dot grid', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(
      <PaperBackground>
        <Text>Hello table</Text>
      </PaperBackground>,
    );

    const dots = screen.getByTestId('paper-dots');
    const root = dots.parent;
    expect(root).not.toBeNull();
    expect(styleOf(root!)).toMatchObject({ backgroundColor: '#161513' });
    const circle = findNode(root!, (node) => node.type === 'RNSVGCircle');
    expect(circle).not.toBeNull();
    expect(circle!.props.fill).toMatchObject({
      payload: processColor('rgba(242,235,221,0.07)'),
    });
    expect(circle!.props.opacity).toBeUndefined();
  });

  it('applies dark tokens to InkButton primary and secondary variants', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(
      <View>
        <InkButton label="Primary" onPress={noop} testID="primary-button" />
        <InkButton
          label="Secondary"
          onPress={noop}
          testID="secondary-button"
          variant="secondary"
        />
      </View>,
    );

    const primary = screen.getByTestId('primary-button');
    expect(styleOf(primary)).toMatchObject({
      backgroundColor: '#F2EBDD',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Primary'))).toMatchObject({
      color: '#171717',
    });
    expect(primary.parent).not.toBeNull();
    expect(containsBackground(primary.parent!, '#F0A000')).toBe(true);

    const secondary = screen.getByTestId('secondary-button');
    expect(styleOf(secondary)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Secondary'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(secondary.parent).not.toBeNull();
    expect(containsBackground(secondary.parent!, '#000000')).toBe(true);
  });

  it('applies dark tokens to PaperPanel surface, border, and shadow', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(
      <PaperPanel testID="panel">
        <Text>Panel body</Text>
      </PaperPanel>,
    );

    const wrapper = screen.getByTestId('panel');
    const [shadow, panel] = childElements(wrapper);
    expect(shadow).toBeDefined();
    expect(panel).toBeDefined();
    expect(styleOf(shadow!)).toMatchObject({ backgroundColor: '#000000' });
    expect(styleOf(panel!)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
  });

  it('applies dark scrim and danger tokens to a destructive ConfirmDialog', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(
      <ConfirmDialog
        confirmLabel="Leave"
        destructive
        onCancel={noop}
        onConfirm={noop}
        title="Leave the room?"
        visible
      />,
    );

    const root = screen.getByText('Leave the room?');
    let foundBackdrop = false;
    let current: TestInstance | null = root;
    while (current !== null) {
      if (styleOf(current).backgroundColor === 'rgba(0,0,0,0.6)') {
        foundBackdrop = true;
      }
      current = current.parent;
    }
    expect(foundBackdrop).toBe(true);

    const confirm = screen.getByRole('button', { name: 'Leave' });
    expect(styleOf(confirm)).toMatchObject({
      backgroundColor: '#E33D4A',
      borderColor: '#171717',
    });
    const label = screen.getAllByText('Leave').find(
      (node) => styleOf(node).color === '#FFFDF6',
    );
    expect(label).toBeDefined();
    expect(confirm.parent).not.toBeNull();
    expect(containsBackground(confirm.parent!, '#000000')).toBe(true);
  });

  it('themes HomeView in dark and lets the ThemeToggle switch preferences', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(<HomeView {...homeProps()} />, {
      wrapper: SafeAreaWrapper,
    });

    expect(styleOf(screen.getByText('UNO'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(screen.getByText('System')).toBeOnTheScreen();
    expect(screen.getByText('Light')).toBeOnTheScreen();
    expect(screen.getByText('Dark')).toBeOnTheScreen();
    expect(screen.getByTestId('sound-toggle')).toBeOnTheScreen();
    expect(styleOf(screen.getByTestId('sound-toggle'))).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Sound'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(
      styleOf(screen.getByRole('button', { name: 'Sound on' })),
    ).toMatchObject({ backgroundColor: '#F2EBDD' });
    expect(styleOf(screen.getByText('On'))).toMatchObject({
      color: '#171717',
    });
    expect(styleOf(screen.getByText('Off'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(screen.getByRole('button', { name: 'Training' })).toBeOnTheScreen();
    expect(
      styleOf(
        screen.getByText(
          'Play offline against a bot. No points are earned or lost.',
        ),
      ),
    ).toMatchObject({ color: 'rgba(242,235,221,0.62)' });
    expect(
      screen.getByRole('button', { name: 'Dark' }).props.accessibilityState,
    ).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Dark' }));
    await act(async () => {});
    expect(useThemeStore.getState().preference).toBe('dark');

    await fireEvent.press(screen.getByRole('button', { name: 'Light' }));
    await act(async () => {});
    expect(useThemeStore.getState().preference).toBe('light');
    expect(styleOf(screen.getByText('UNO'))).toMatchObject({
      color: '#171717',
    });
  });

  it('keeps the HomeView wordmark at light ink for the default light theme', async () => {
    await render(<HomeView {...homeProps()} />, {
      wrapper: SafeAreaWrapper,
    });

    expect(styleOf(screen.getByText('UNO'))).toMatchObject({
      color: '#171717',
    });
  });

  it('themes LobbyView in dark while keeping on-yellow RulesPanel contrast', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(<LobbyView {...lobbyProps()} />, {
      wrapper: SafeAreaWrapper,
    });

    expect(styleOf(screen.getByText('K7M2QX'))).toMatchObject({
      color: '#F2EBDD',
    });

    expect(styleOf(screen.getByText('Rules'))).toMatchObject({
      color: '#F2EBDD',
    });
    const officialPill = screen.getByText('Official rules').parent;
    expect(officialPill).not.toBeNull();
    expect(styleOf(officialPill!)).toMatchObject({
      backgroundColor: '#FFC71F',
      borderColor: '#171717',
    });
    expect(styleOf(screen.getByText('Official rules'))).toMatchObject({
      color: '#171717',
    });
    expect(styleOf(screen.getByText('Stack +2 on +2'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(screen.queryByRole('button', { name: 'Single round' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'First to 500' })).toBeNull();
  });

  it('themes the lobby wallet row, pending cards, and extra-cards hint in dark', async () => {
    useThemeStore.setState({ preference: 'dark' });
    const base = lobbyView();
    const view: RoomView = {
      ...base,
      players: base.players.map((player) =>
        player.id === 'p2'
          ? { ...player, nextRoundExtraCards: 7, specialBoost: true }
          : player,
      ),
      pendingItems: [
        {
          id: 'pi-1',
          itemId: 'dare',
          buyerId: 'p1',
          targetId: 'p2',
          prompt: 'Sing a song',
        },
      ],
    };

    await render(<LobbyView {...lobbyProps({ view })} />, {
      wrapper: SafeAreaWrapper,
    });

    expect(styleOf(screen.getByTestId('wallet-points'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Aya → Yacine · Dare'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Sing a song'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Starts next round with 14 cards'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Special boost active'))).toMatchObject({
      color: '#F2EBDD',
    });
  });

  it('themes the lobby emote button, sheet, and row bubbles in dark', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(
      <LobbyView
        {...lobbyProps({
          emotes: [{ id: 1, playerId: 'p2', emoteId: 'clap' }],
          onSendEmote: () => true,
        })}
      />,
      {
        wrapper: SafeAreaWrapper,
      },
    );

    const button = screen.getByTestId('lobby-emote-button');
    expect(styleOf(button)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    const bubble = screen.getByTestId('emote-bubble-p2');
    expect(
      findNode(
        bubble,
        (node) =>
          styleOf(node).backgroundColor === '#24211C' &&
          styleOf(node).borderColor === '#F2EBDD',
      ),
    ).not.toBeNull();
    expect(styleOf(screen.getByText('👏'))).toMatchObject({
      color: '#F2EBDD',
    });

    await fireEvent.press(button);
    expect(styleOf(screen.getByText('Emote'))).toMatchObject({
      color: '#F2EBDD',
    });
  });

  it('themes ShopSheet and UseItemSheet with dark tokens', async () => {
    useThemeStore.setState({ preference: 'dark' });

    const shop = await render(
      <ShopSheet
        visible
        canUse
        points={500}
        inventory={{ truth: 1, dare: 0, seer: 0, shield: 0, boost: 0 }}
        permanentSpecialBoost={false}
        tableBoosted
        onBuy={noop}
        onUse={noop}
        onClose={noop}
      />,
    );
    expect(styleOf(screen.getByText('Shop'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByTestId('wallet-points'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByTestId('shop-item-truth'))).toMatchObject({
      backgroundColor: '#161513',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Special boost active'))).toMatchObject({
      color: '#F2EBDD',
    });
    const backdrop = findNode(screen.getByTestId('shop-modal'), (node) =>
      styleOf(node).backgroundColor === 'rgba(0,0,0,0.6)',
    );
    expect(backdrop).not.toBeNull();
    await shop.unmount();

    await render(
      <UseItemSheet
        visible
        item={shopItem('dare')}
        targets={[
          {
            id: 'p2',
            name: 'Yacine',
            isHost: false,
            online: true,
            cardCount: 0,
            score: 0,
          },
        ]}
        onSend={noop}
        onClose={noop}
      />,
    );
    expect(styleOf(screen.getByText('Use Dare'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByLabelText('Prompt'))).toMatchObject({
      backgroundColor: '#161513',
      borderColor: '#F2EBDD',
      color: '#F2EBDD',
    });
  });
});
