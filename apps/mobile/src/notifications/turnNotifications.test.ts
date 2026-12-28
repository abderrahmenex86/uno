import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionStatus } from 'expo';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type {
  Card,
  PlayerGameView,
  RoomPlayerInfo,
  RoomView,
} from '@uno/protocol';

import { derivePrompt } from '@/game/derive';
import { OFFICIAL_RULES } from '@/game/rules';
import {
  NOTIFICATIONS_ASKED_KEY,
  TURN_CHANNEL_ID,
  configureTurnNotifications,
  presentTurnNotification,
  turnNotificationContent,
} from '@/notifications/turnNotifications';

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 5, HIGH: 6 },
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
}));

const originalOSDescriptor = Object.getOwnPropertyDescriptor(Platform, 'OS');

function setPlatform(os: 'android' | 'ios'): void {
  Object.defineProperty(Platform, 'OS', {
    value: os,
    configurable: true,
    writable: true,
  });
}

function permissions(
  granted: boolean,
): Notifications.NotificationPermissionsStatus {
  return {
    granted,
    status: granted ? PermissionStatus.GRANTED : PermissionStatus.DENIED,
    canAskAgain: !granted,
    expires: 'never',
  };
}

const topRed5: Card = {
  id: 'top-red-5',
  kind: 'number',
  color: 'red',
  value: 5,
};
const red7: Card = { id: 'red7', kind: 'number', color: 'red', value: 7 };

function seat(
  id: string,
  name: string,
  overrides: Partial<RoomPlayerInfo> = {},
): RoomPlayerInfo {
  return {
    id,
    name,
    isHost: false,
    online: true,
    cardCount: 5,
    score: 0,
    walletPoints: 0,
    ...overrides,
  };
}

type YouView = PlayerGameView['you'];

function makeYou(overrides: Partial<YouView> = {}): YouView {
  return {
    id: 'p1',
    hand: [red7],
    playableCardIds: ['red7'],
    stackableCardIds: [],
    canDraw: true,
    canPass: false,
    canArmUno: false,
    canCallUnoNow: false,
    canCatchUno: false,
    canAcceptPenalty: false,
    canChallenge: false,
    drawnCardId: null,
    ...overrides,
  };
}

function makeGame(
  overrides: Partial<PlayerGameView> = {},
): PlayerGameView {
  return {
    phase: 'playing',
    round: 1,
    dealerId: 'p1',
    currentPlayerId: 'p1',
    direction: 1,
    activeColor: 'red',
    topCard: topRed5,
    drawPileCount: 80,
    discardCount: 1,
    players: [
      { id: 'p1', name: 'You', cardCount: 1, score: 0 },
      { id: 'p2', name: 'Aya', cardCount: 4, score: 0 },
    ],
    you: makeYou(),
    pending: null,
    unoWindow: null,
    jumpInOpen: false,
    roundResult: null,
    ...overrides,
  };
}

function makeView(
  gameOverrides: Partial<PlayerGameView> = {},
  viewOverrides: Partial<RoomView> = {},
): RoomView {
  return {
    code: 'K7M2QX',
    phase: 'playing',
    hostId: 'p1',
    settings: { ...OFFICIAL_RULES },
    players: [seat('p1', 'You', { isHost: true }), seat('p2', 'Aya')],
    you: { id: 'p1', name: 'You', isHost: true },
    game: makeGame(gameOverrides),
    offlineWaitInMs: null,
    ...viewOverrides,
  };
}

function opponentTurnView(
  gameOverrides: Partial<PlayerGameView> = {},
): RoomView {
  return makeView({
    currentPlayerId: 'p2',
    you: makeYou({ canDraw: false }),
    ...gameOverrides,
  });
}

describe('turnNotifications', () => {
  beforeEach(async () => {
    setPlatform('android');
    await AsyncStorage.clear();
    jest.clearAllMocks();
    jest
      .mocked(Notifications.setNotificationChannelAsync)
      .mockResolvedValue(null);
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValue(permissions(true));
    jest
      .mocked(Notifications.requestPermissionsAsync)
      .mockResolvedValue(permissions(true));
    jest
      .mocked(Notifications.scheduleNotificationAsync)
      .mockResolvedValue('notification-1');
  });

  afterEach(() => {
    if (originalOSDescriptor !== undefined) {
      Object.defineProperty(Platform, 'OS', originalOSDescriptor);
    } else {
      Reflect.deleteProperty(Platform, 'OS');
    }
  });

  it('exports the pinned channel id and storage key', () => {
    expect(TURN_CHANNEL_ID).toBe('turn-alerts');
    expect(NOTIFICATIONS_ASKED_KEY).toBe('uno.notifications.asked');
  });

  describe('turnNotificationContent', () => {
    it('returns null when there is no local decision', () => {
      expect(turnNotificationContent(null)).toBeNull();
      expect(
        turnNotificationContent(
          makeView({}, { game: null, phase: 'lobby' }),
        ),
      ).toBeNull();
      expect(turnNotificationContent(opponentTurnView())).toBeNull();
    });

    it('uses the pinned title and derived prompt for a local turn', () => {
      expect(turnNotificationContent(makeView())).toEqual({
        title: 'UNO — your turn',
        body: 'Your turn — play a card or draw',
      });
    });

    it('uses the derived prompt for pending local decisions', () => {
      expect(
        turnNotificationContent(
          makeView({
            pending: { kind: 'chooseColor', playerId: 'p1' },
          }),
        ),
      ).toEqual({
        title: 'UNO — your turn',
        body: 'Choose a color',
      });

      expect(
        turnNotificationContent(
          makeView({
            pending: {
              kind: 'penalty',
              responderId: 'p1',
              count: 4,
              topKind: 'wild4',
              challengeable: false,
              youAreResponder: true,
            },
            you: makeYou({
              canDraw: false,
              canAcceptPenalty: true,
            }),
          }),
        ),
      ).toEqual({
        title: 'UNO — your turn',
        body: 'You must take +4',
      });
    });

    it('returns content for the local late call-UNO window', () => {
      const view = opponentTurnView({
        you: makeYou({ canDraw: false, canCallUnoNow: true }),
      });
      expect(turnNotificationContent(view)).toEqual({
        title: 'UNO — your turn',
        body: derivePrompt(view),
      });
    });
  });

  describe('configureTurnNotifications', () => {
    it('configures the Android channel with high importance and default sound/vibration', async () => {
      await configureTurnNotifications();

      expect(
        Notifications.setNotificationChannelAsync,
      ).toHaveBeenCalledWith(
        TURN_CHANNEL_ID,
        expect.objectContaining({
          name: 'Turn alerts',
          importance: Notifications.AndroidImportance.HIGH,
          sound: 'default',
          vibrationPattern: expect.any(Array),
          enableVibrate: true,
        }),
      );
    });

    it('requests permission once, persists the asked flag, and skips later requests', async () => {
      await configureTurnNotifications();
      await configureTurnNotifications();

      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        NOTIFICATIONS_ASKED_KEY,
        '1',
      );
      await expect(
        AsyncStorage.getItem(NOTIFICATIONS_ASKED_KEY),
      ).resolves.toBe('1');
    });

    it('does not request permission again when the asked flag is already stored', async () => {
      await AsyncStorage.setItem(NOTIFICATIONS_ASKED_KEY, '1');
      jest.clearAllMocks();

      await configureTurnNotifications();

      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledTimes(
        1,
      );
    });

    it('stores the asked flag even when permission is denied', async () => {
      jest
        .mocked(Notifications.requestPermissionsAsync)
        .mockResolvedValue(permissions(false));

      await expect(configureTurnNotifications()).resolves.toBeUndefined();

      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
      await expect(
        AsyncStorage.getItem(NOTIFICATIONS_ASKED_KEY),
      ).resolves.toBe('1');
    });

    it('does not configure the Android channel on other platforms', async () => {
      setPlatform('ios');

      await configureTurnNotifications();

      expect(
        Notifications.setNotificationChannelAsync,
      ).not.toHaveBeenCalled();
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    });

    it('swallows channel, storage, and permission errors', async () => {
      jest
        .mocked(Notifications.setNotificationChannelAsync)
        .mockRejectedValueOnce(new Error('channel failed'));
      jest
        .mocked(Notifications.requestPermissionsAsync)
        .mockRejectedValueOnce(new Error('permission failed'));

      await expect(configureTurnNotifications()).resolves.toBeUndefined();
      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalled();
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalled();

      jest
        .mocked(AsyncStorage.getItem)
        .mockRejectedValueOnce(new Error('storage failed'));
      await expect(configureTurnNotifications()).resolves.toBeUndefined();
    });
  });

  describe('presentTurnNotification', () => {
    it('returns false without scheduling when content is null', async () => {
      await expect(presentTurnNotification(null)).resolves.toBe(false);
      await expect(
        presentTurnNotification(opponentTurnView()),
      ).resolves.toBe(false);
      expect(Notifications.getPermissionsAsync).not.toHaveBeenCalled();
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    });

    it('returns false without scheduling when permission is denied', async () => {
      jest
        .mocked(Notifications.getPermissionsAsync)
        .mockResolvedValue(permissions(false));

      await expect(presentTurnNotification(makeView())).resolves.toBe(false);
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    });

    it('schedules an immediate notification on the turn channel when permission is granted', async () => {
      await expect(presentTurnNotification(makeView())).resolves.toBe(true);

      expect(Notifications.getPermissionsAsync).toHaveBeenCalledTimes(1);
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
        content: {
          title: 'UNO — your turn',
          body: 'Your turn — play a card or draw',
          sound: 'default',
        },
        trigger: { channelId: TURN_CHANNEL_ID },
      });
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    });

    it('schedules pending decision copy', async () => {
      const view = makeView({
        pending: { kind: 'chooseColor', playerId: 'p1' },
      });

      await expect(presentTurnNotification(view)).resolves.toBe(true);

      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
        content: {
          title: 'UNO — your turn',
          body: 'Choose a color',
          sound: 'default',
        },
        trigger: { channelId: TURN_CHANNEL_ID },
      });
    });

    it('swallows permission and scheduling errors and returns false', async () => {
      jest
        .mocked(Notifications.getPermissionsAsync)
        .mockRejectedValueOnce(new Error('permission query failed'));

      await expect(presentTurnNotification(makeView())).resolves.toBe(false);
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

      jest
        .mocked(Notifications.scheduleNotificationAsync)
        .mockRejectedValueOnce(new Error('schedule failed'));

      await expect(presentTurnNotification(makeView())).resolves.toBe(false);
    });
  });
});
