import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { RulesConfig, RulesConfigPatch } from '@uno/protocol';

import { PaperPanel } from '@/components/PaperPanel';
import {
  isOfficialRules,
  MATCH_MODE_OPTIONS,
  RULE_TOGGLES,
  type RuleToggleDef,
} from '@/game/rules';
import { fonts, fontSizes, palette, radii, type ThemeColors } from '@/theme/tokens';
import { useThemedStyles } from '@/theme/useTheme';

export interface RulesPanelProps {
  settings: RulesConfig;
  isHost: boolean;
  disabled?: boolean;
  onChange(patch: RulesConfigPatch): void;
  onReset(): void;
}

export function RulesPanel({
  settings,
  isHost,
  disabled = false,
  onChange,
  onReset,
}: RulesPanelProps) {
  const styles = useThemedStyles(createStyles);
  const official = isOfficialRules(settings);
  const locked = !isHost || disabled;

  const selectMode = (value: (typeof MATCH_MODE_OPTIONS)[number]['value']) => {
    if (locked || value === settings.matchMode) {
      return;
    }
    onChange({ matchMode: value });
  };

  const toggleRule = (toggle: RuleToggleDef) => {
    if (locked) {
      return;
    }
    const patch: RulesConfigPatch = {};
    patch[toggle.key] = !settings[toggle.key];
    onChange(patch);
  };

  return (
    <PaperPanel>
      <View style={styles.body}>
        <View style={styles.headerRow}>
          <Text accessibilityRole="header" style={styles.title}>
            Rules
          </Text>
          {official ? (
            <View style={styles.officialPill}>
              <Text style={styles.officialText}>Official rules</Text>
            </View>
          ) : null}
        </View>

        {isHost && !official ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset to official"
            accessibilityState={{ disabled: disabled }}
            disabled={disabled}
            onPress={onReset}
            style={[styles.resetLink, disabled && styles.disabledControl]}
          >
            <Text style={styles.resetText}>Reset to official</Text>
          </Pressable>
        ) : null}

        <View style={styles.segmentRow}>
          {MATCH_MODE_OPTIONS.map((option) => {
            const selected = settings.matchMode === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityLabel={option.label}
                accessibilityState={{ selected, disabled: locked }}
                disabled={locked}
                onPress={() => selectMode(option.value)}
                style={[
                  styles.segment,
                  selected && styles.segmentSelected,
                  locked && styles.disabledControl,
                ]}
              >
                <Text
                  style={[
                    styles.segmentLabel,
                    selected && styles.segmentLabelSelected,
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {!isHost ? (
          <Text style={styles.hostHint}>
            Only the host can change the rules
          </Text>
        ) : null}

        <View style={styles.ruleList}>
          {RULE_TOGGLES.map((toggle) => {
            const checked = settings[toggle.key];
            return (
              <Pressable
                key={toggle.key}
                accessibilityRole="switch"
                accessibilityLabel={toggle.label}
                accessibilityState={{ checked, disabled: locked }}
                disabled={locked}
                onPress={() => toggleRule(toggle)}
                style={styles.ruleRow}
              >
                <View style={styles.ruleText}>
                  <Text style={styles.ruleLabel}>{toggle.label}</Text>
                  <Text style={styles.ruleDescription}>
                    {toggle.description}
                  </Text>
                </View>
                <View
                  style={[
                    styles.track,
                    checked && styles.trackOn,
                    locked && styles.disabledControl,
                  ]}
                >
                  <View
                    style={[
                      styles.knob,
                      checked && styles.knobOn,
                    ]}
                  />
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    </PaperPanel>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    body: {
      padding: 14,
      gap: 12,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    title: {
      fontFamily: fonts.bodyBold,
      fontSize: 18,
      color: colors.ink,
    },
    officialPill: {
      paddingHorizontal: 10,
      paddingVertical: 3,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: palette.ink,
      backgroundColor: palette.yellow,
    },
    officialText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.micro,
      color: palette.ink,
    },
    resetLink: {
      alignSelf: 'flex-start',
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: 2,
    },
    resetText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
      textDecorationLine: 'underline',
    },
    segmentRow: {
      flexDirection: 'row',
      gap: 8,
    },
    segment: {
      flex: 1,
      minHeight: 44,
      paddingHorizontal: 10,
      paddingVertical: 10,
      borderRadius: radii.button,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segmentSelected: {
      backgroundColor: palette.yellow,
      borderColor: palette.ink,
    },
    segmentLabel: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
      textAlign: 'center',
    },
    segmentLabelSelected: {
      color: palette.ink,
    },
    hostHint: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.secondary,
      color: colors.inkMuted,
    },
    ruleList: {
      gap: 4,
    },
    ruleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 48,
      paddingVertical: 8,
    },
    ruleText: {
      flex: 1,
      gap: 2,
    },
    ruleLabel: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    ruleDescription: {
      fontFamily: fonts.body,
      fontSize: fontSizes.secondary,
      lineHeight: 18,
      color: colors.inkMuted,
    },
    track: {
      width: 48,
      height: 28,
      paddingHorizontal: 2,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.surface,
      alignItems: 'flex-start',
      justifyContent: 'center',
    },
    trackOn: {
      backgroundColor: palette.yellow,
      borderColor: palette.ink,
    },
    knob: {
      width: 20,
      height: 20,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.inkMuted,
    },
    knobOn: {
      backgroundColor: palette.ink,
      borderColor: palette.ink,
      transform: [{ translateX: 20 }],
    },
    disabledControl: {
      opacity: 0.5,
    },
  });
}
