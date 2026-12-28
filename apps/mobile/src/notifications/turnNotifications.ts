import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { RoomView } from '@uno/protocol';

import { derivePrompt } from '@/game/derive';
import { localTurnKey } from '@/game/turn';

export const TURN_CHANNEL_ID = 'turn-alerts';
export const NOTIFICATIONS_ASKED_KEY = 'uno.notifications.asked';

export interface TurnNotificationContent {
  title: string;
  body: string;
}

const TURN_TITLE = 'UNO — your turn';
const CHANNEL_NAME = 'Turn alerts';
const VIBRATION_PATTERN = [0, 250, 250, 250];

export function turnNotificationContent(
  view: RoomView | null,
): TurnNotificationContent | null {
  if (view === null || localTurnKey(view) === null) {
    return null;
  }
  return { title: TURN_TITLE, body: derivePrompt(view) };
}

export async function configureTurnNotifications(): Promise<void> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(TURN_CHANNEL_ID, {
        name: CHANNEL_NAME,
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: [...VIBRATION_PATTERN],
        enableVibrate: true,
      });
    }
  } catch {
    // Notification channel setup is best effort and must never throw.
  }

  try {
    const asked = await AsyncStorage.getItem(NOTIFICATIONS_ASKED_KEY);
    if (asked === null) {
      await Notifications.requestPermissionsAsync();
      await AsyncStorage.setItem(NOTIFICATIONS_ASKED_KEY, '1');
    }
  } catch {
    // Permission prompting and persistence are best effort and must never throw.
  }
}

export async function presentTurnNotification(
  view: RoomView | null,
): Promise<boolean> {
  try {
    const content = turnNotificationContent(view);
    if (content === null) {
      return false;
    }
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) {
      return false;
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title: content.title,
        body: content.body,
        sound: 'default',
      },
      trigger: { channelId: TURN_CHANNEL_ID },
    });
    return true;
  } catch {
    return false;
  }
}
