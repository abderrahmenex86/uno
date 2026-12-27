import type { RulesConfig } from '@uno/protocol';

import {
  isOfficialRules,
  OFFICIAL_RULES,
  officialRulesPatch,
  RULE_TOGGLES,
  rulesInPlay,
} from '@/game/rules';

const EXPECTED_TOGGLES = [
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
] as const;

const EXPECTED_OFFICIAL: RulesConfig = {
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

describe('rules metadata', () => {
  it('lists the eight rule toggles in design-table order with exact labels and descriptions', () => {
    expect(
      RULE_TOGGLES.map(({ key, label, description }) => ({
        key,
        label,
        description,
      })),
    ).toEqual(EXPECTED_TOGGLES);
  });

  it('defines the official defaults including hidden legacy fields', () => {
    expect(OFFICIAL_RULES).toEqual(EXPECTED_OFFICIAL);
    expect(OFFICIAL_RULES.sevenZero).toBe(false);
    expect(OFFICIAL_RULES.matchMode).toBe('single');
  });

  it('treats rules as official based only on the eight visible booleans', () => {
    expect(isOfficialRules(OFFICIAL_RULES)).toBe(true);
    expect(isOfficialRules({ ...OFFICIAL_RULES, matchMode: 'to500' })).toBe(
      true,
    );
    expect(isOfficialRules({ ...OFFICIAL_RULES, sevenZero: true })).toBe(
      true,
    );

    for (const toggle of RULE_TOGGLES) {
      const changed: RulesConfig = { ...OFFICIAL_RULES };
      changed[toggle.key] = !changed[toggle.key];
      expect(isOfficialRules(changed)).toBe(false);
    }
  });

  it('builds an official reset patch with the eight visible booleans plus hidden defaults', () => {
    const patch = officialRulesPatch();

    expect(Object.keys(patch).sort()).toEqual(
      [
        ...RULE_TOGGLES.map((toggle) => toggle.key),
        'sevenZero',
        'matchMode',
      ].sort(),
    );
    expect(patch).toEqual({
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
  });

  it('lists only enabled toggles in play without a match-length label', () => {
    expect(
      rulesInPlay({
        ...OFFICIAL_RULES,
        matchMode: 'to500',
        sevenZero: true,
      }),
    ).toEqual(['Wild Draw Four challenge', 'Call UNO']);

    expect(rulesInPlay(OFFICIAL_RULES)).toEqual([
      'Wild Draw Four challenge',
      'Call UNO',
    ]);

    expect(
      rulesInPlay({
        ...OFFICIAL_RULES,
        stackDraw2: true,
        jumpIn: true,
      }),
    ).toEqual([
      'Stack +2 on +2',
      'Jump-in',
      'Wild Draw Four challenge',
      'Call UNO',
    ]);
  });
});
