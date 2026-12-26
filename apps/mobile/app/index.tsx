import { StyleSheet, Text, View } from 'react-native';

import { PaperBackground } from '@/theme/PaperBackground';
import { fonts, palette } from '@/theme/tokens';

export default function HomePlaceholder() {
  return (
    <PaperBackground>
      <View style={styles.center}>
        <Text style={styles.wordmark}>UNO</Text>
      </View>
    </PaperBackground>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmark: {
    fontFamily: fonts.display,
    fontSize: 88,
    color: palette.ink,
  },
});
