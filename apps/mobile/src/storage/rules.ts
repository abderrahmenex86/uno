import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RulesConfig } from '@uno/protocol';

export const RULES_STORAGE_KEY = 'uno.rules.last';

const RULES_FIELD_COUNT = 10;

function parseRulesConfig(value: unknown): RulesConfig | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const {
    stackDraw2,
    stackDraw4,
    stackDraw4OnDraw2,
    stackDraw2OnDraw4,
    sevenZero,
    jumpIn,
    drawUntilPlayable,
    challengeWild4,
    callUno,
    matchMode,
  } = value as Record<string, unknown>;
  if (
    typeof stackDraw2 !== 'boolean' ||
    typeof stackDraw4 !== 'boolean' ||
    typeof stackDraw4OnDraw2 !== 'boolean' ||
    typeof stackDraw2OnDraw4 !== 'boolean' ||
    typeof sevenZero !== 'boolean' ||
    typeof jumpIn !== 'boolean' ||
    typeof drawUntilPlayable !== 'boolean' ||
    typeof challengeWild4 !== 'boolean' ||
    typeof callUno !== 'boolean' ||
    (matchMode !== 'single' && matchMode !== 'to500')
  ) {
    return null;
  }
  if (Object.keys(value).length !== RULES_FIELD_COUNT) {
    return null;
  }
  return {
    stackDraw2,
    stackDraw4,
    stackDraw4OnDraw2,
    stackDraw2OnDraw4,
    sevenZero,
    jumpIn,
    drawUntilPlayable,
    challengeWild4,
    callUno,
    matchMode,
  };
}

export async function loadLastRules(): Promise<RulesConfig | null> {
  try {
    const raw = await AsyncStorage.getItem(RULES_STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    return parseRulesConfig(parsed);
  } catch {
    return null;
  }
}

export async function saveLastRules(config: RulesConfig): Promise<void> {
  try {
    await AsyncStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Best effort persistence; storage failures must not break the app.
  }
}
