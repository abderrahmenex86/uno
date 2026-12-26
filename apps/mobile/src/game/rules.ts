import type { RulesConfig, RulesConfigPatch } from '@uno/protocol';

export type RuleToggleKey =
  | 'stackDraw2'
  | 'stackDraw4'
  | 'stackDraw4OnDraw2'
  | 'stackDraw2OnDraw4'
  | 'sevenZero'
  | 'jumpIn'
  | 'drawUntilPlayable'
  | 'challengeWild4'
  | 'callUno';

export interface RuleToggleDef {
  key: RuleToggleKey;
  label: string;
  description: string;
}

export const RULE_TOGGLES: readonly RuleToggleDef[] = [
  {
    key: 'stackDraw2',
    label: 'Stack +2 on +2',
    description:
      'A player facing an active +2 may play another +2 (any color) to raise the draw count.',
  },
  {
    key: 'stackDraw4',
    label: 'Stack +4 on +4',
    description:
      'A player facing an active +4 may play another Wild Draw Four to raise the draw count.',
  },
  {
    key: 'stackDraw4OnDraw2',
    label: 'Allow +4 on +2',
    description: 'A +4 may be stacked onto an active +2.',
  },
  {
    key: 'stackDraw2OnDraw4',
    label: 'Allow +2 on +4',
    description: 'A +2 may be stacked onto an active +4.',
  },
  {
    key: 'sevenZero',
    label: '7-0',
    description:
      'Playing a 7 swaps hands with a chosen player; playing a 0 rotates all hands in the current direction.',
  },
  {
    key: 'jumpIn',
    label: 'Jump-in',
    description: 'Out-of-turn play of an identical card.',
  },
  {
    key: 'drawUntilPlayable',
    label: 'Draw until playable',
    description: 'Drawing keeps going until a playable card appears.',
  },
  {
    key: 'challengeWild4',
    label: 'Wild Draw Four challenge',
    description:
      'Official challenge on a +4; when off, the app blocks illegal +4 plays.',
  },
  {
    key: 'callUno',
    label: 'Call UNO',
    description:
      'Call/arm UNO when going to one card; opponents may catch for +2; when off, all UNO mechanics disappear.',
  },
];

export const OFFICIAL_RULES: Readonly<RulesConfig> = Object.freeze({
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
});

export const MATCH_MODE_OPTIONS = [
  { value: 'single', label: 'Single round' },
  { value: 'to500', label: 'First to 500' },
] as const;

export function isOfficialRules(config: RulesConfig): boolean {
  return RULE_TOGGLES.every(
    (toggle) => config[toggle.key] === OFFICIAL_RULES[toggle.key],
  );
}

export function officialRulesPatch(): RulesConfigPatch {
  return {
    stackDraw2: OFFICIAL_RULES.stackDraw2,
    stackDraw4: OFFICIAL_RULES.stackDraw4,
    stackDraw4OnDraw2: OFFICIAL_RULES.stackDraw4OnDraw2,
    stackDraw2OnDraw4: OFFICIAL_RULES.stackDraw2OnDraw4,
    sevenZero: OFFICIAL_RULES.sevenZero,
    jumpIn: OFFICIAL_RULES.jumpIn,
    drawUntilPlayable: OFFICIAL_RULES.drawUntilPlayable,
    challengeWild4: OFFICIAL_RULES.challengeWild4,
    callUno: OFFICIAL_RULES.callUno,
  };
}

export function rulesInPlay(config: RulesConfig): string[] {
  const matchLabel =
    MATCH_MODE_OPTIONS.find((option) => option.value === config.matchMode)
      ?.label ?? 'Single round';
  const enabled = RULE_TOGGLES.filter((toggle) => config[toggle.key]).map(
    (toggle) => toggle.label,
  );
  return [matchLabel, ...enabled];
}
