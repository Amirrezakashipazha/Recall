import { View } from 'react-native';

import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';

/**
 * A smart collection entry.
 *
 * No icon, no colour badge — the label and the count are the whole design.
 */
export function CollectionTile({
  label,
  count,
  onPress,
}: {
  label: string;
  count: number;
  onPress: () => void;
}) {
  return (
    <Touchable
      onPress={onPress}
      className="mb-2 flex-1 rounded-tile border border-hairline bg-paper-raised px-4 py-3.5 dark:border-hairline-dark dark:bg-night-raised">
      <View className="flex-row items-baseline justify-between">
        <Text variant="body" className="font-medium">
          {label}
        </Text>
        <Text variant="footnote" tone="tertiary">
          {count}
        </Text>
      </View>
    </Touchable>
  );
}
