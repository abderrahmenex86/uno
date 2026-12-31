import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import {
  PERMANENT_BOOST_ID,
  type ItemId,
  type ShopItemId,
} from '@uno/protocol';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { SHOP_ITEMS } from '@/game/shop';
import { durations } from '@/theme/motion';
import { fonts, fontSizes, radii, type ThemeColors } from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useThemedStyles } from '@/theme/useTheme';

export interface ShopSheetProps {
  visible: boolean;
  canUse: boolean;
  points: number;
  inventory: Record<ItemId, number>;
  onBuy(itemId: ShopItemId): void;
  onUse(itemId: ItemId): void;
  onClose(): void;
}

export function ShopSheet({
  visible,
  canUse,
  points,
  inventory,
  onBuy,
  onUse,
  onClose,
}: ShopSheetProps) {
  const reducedMotion = useReducedMotion();
  const styles = useThemedStyles(createStyles);
  if (!visible) {
    return null;
  }

  return (
    <Modal
      animationType="none"
      onRequestClose={onClose}
      testID="shop-modal"
      transparent
      visible={visible}
    >
      <View accessibilityViewIsModal style={styles.backdrop}>
        <Pressable
          accessible={false}
          onPress={onClose}
          testID="sheet-backdrop"
          style={StyleSheet.absoluteFill}
        />
        <Animated.View
          entering={
            reducedMotion ? undefined : SlideInDown.duration(durations.normal)
          }
          style={styles.sheetWrap}
        >
          <PaperPanel style={styles.sheet}>
            <ScrollView
              contentContainerStyle={styles.body}
              showsVerticalScrollIndicator={false}
              style={styles.scroll}
            >
              <View style={styles.headerRow}>
                <Text accessibilityRole="header" style={styles.title}>
                  Shop
                </Text>
                <Text style={styles.balance} testID="wallet-points">
                  {points} pts
                </Text>
              </View>

              <View style={styles.itemList}>
                {SHOP_ITEMS.map((item) => {
                  const owned =
                    item.id === PERMANENT_BOOST_ID
                      ? 0
                      : (inventory[item.id] ?? 0);
                  const affordable = points >= item.price;
                  return (
                    <View
                      key={item.id}
                      style={styles.itemCard}
                      testID={`shop-item-${item.id}`}
                    >
                      <View style={styles.itemHeader}>
                        <Text style={styles.itemName}>{item.name}</Text>
                        <Text style={styles.itemPrice}>{item.price} pts</Text>
                      </View>
                      <Text style={styles.itemDescription}>
                        {item.description}
                      </Text>
                      <Text style={styles.owned}>Owned: {owned}</Text>
                      <View style={styles.itemActions}>
                        <InkButton
                          accessibilityLabel={`Buy ${item.name}`}
                          disabled={!affordable}
                          label="Buy"
                          onPress={() => onBuy(item.id)}
                          style={styles.itemButton}
                          variant="secondary"
                        />
                        {canUse && owned > 0 ? (
                          <InkButton
                            accessibilityLabel={`Use ${item.name}`}
                            label="Use"
                            onPress={() => {
                              if (item.id !== PERMANENT_BOOST_ID) {
                                onUse(item.id);
                              }
                            }}
                            style={styles.itemButton}
                            variant="secondary"
                          />
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>

              <InkButton label="Close" onPress={onClose} variant="secondary" />
            </ScrollView>
          </PaperPanel>
        </Animated.View>
      </View>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      padding: 12,
      backgroundColor: colors.scrim,
    },
    sheetWrap: {
      width: '100%',
      maxWidth: 420,
      alignSelf: 'center',
    },
    sheet: {
      width: '100%',
    },
    scroll: {
      maxHeight: 600,
    },
    body: {
      padding: 16,
      gap: 14,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    title: {
      fontFamily: fonts.display,
      fontSize: 22,
      color: colors.ink,
    },
    balance: {
      fontFamily: fonts.bodyBold,
      fontSize: 16,
      color: colors.ink,
    },
    itemList: {
      gap: 12,
    },
    itemCard: {
      padding: 12,
      gap: 6,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.card,
      backgroundColor: colors.background,
    },
    itemHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    itemName: {
      fontFamily: fonts.bodyBold,
      fontSize: 17,
      color: colors.ink,
    },
    itemPrice: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    itemDescription: {
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    owned: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.inkMuted,
    },
    itemActions: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 4,
    },
    itemButton: {
      flex: 1,
    },
  });
}
