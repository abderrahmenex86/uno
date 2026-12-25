import type { RulesConfig } from './types';

export const OFFICIAL_RULES: RulesConfig = {
  stackDraw2: false,
  stackDraw4: false,
  stackDraw4OnDraw2: false,
  stackDraw2OnDraw4: false,
  sevenZero: false,
  jumpIn: false,
  drawUntilPlayable: false,
  challengeWild4: true,
  callUno: true,
  matchMode: 'single',
};

export function makeConfig(overrides: Partial<RulesConfig> = {}): RulesConfig {
  return { ...OFFICIAL_RULES, ...overrides };
}
