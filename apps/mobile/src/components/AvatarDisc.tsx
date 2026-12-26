import { StyleSheet, Text, View } from 'react-native';

import { fonts, palette, seatTints } from '@/theme/tokens';

export interface AvatarDiscProps {
  name: string;
  tintIndex: number;
  size?: number;
  online?: boolean;
  showPresence?: boolean;
}

function initialFor(name: string): string {
  const first = Array.from(name.trim())[0];
  return first === undefined ? '?' : first.toUpperCase();
}

export function AvatarDisc({
  name,
  tintIndex,
  size = 40,
  online,
  showPresence = false,
}: AvatarDiscProps) {
  const tint = seatTints[((tintIndex % seatTints.length) + seatTints.length) % seatTints.length];
  const dotSize = Math.max(10, Math.round(size * 0.3));
  const isOnline = online === true;

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: palette.ink,
        backgroundColor: tint,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      testID="avatar-disc"
    >
      <Text
        numberOfLines={1}
        style={[
          styles.initial,
          { fontSize: Math.max(12, Math.round(size * 0.42)) },
        ]}
      >
        {initialFor(name)}
      </Text>
      {showPresence ? (
        <View
          style={[
            styles.presence,
            {
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
            },
            isOnline ? styles.presenceOnline : styles.presenceOffline,
          ]}
          testID="avatar-presence"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  initial: {
    fontFamily: fonts.display,
    color: palette.ink,
    textAlign: 'center',
    includeFontPadding: false,
  },
  presence: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    borderWidth: 2,
  },
  presenceOnline: {
    backgroundColor: palette.ink,
    borderColor: palette.cream,
  },
  presenceOffline: {
    backgroundColor: palette.cream,
    borderColor: palette.inkMuted,
    borderStyle: 'dashed',
  },
});
