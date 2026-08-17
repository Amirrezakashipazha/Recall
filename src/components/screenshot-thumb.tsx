import { Image } from 'expo-image';
import { View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useTheme } from '@/hooks/use-theme';
import type { ScreenshotRecord } from '@/types';

const SIZES = {
  sm: { width: 44, height: 56, borderRadius: 10 },
  lg: { width: 80, height: 112, borderRadius: 14 },
} as const;

/**
 * Screenshot preview.
 *
 * A withheld screenshot never renders its pixels — the whole point of holding it
 * back is that its contents stay unseen, including in a thumbnail.
 */
export function ScreenshotThumb({
  record,
  size = 'sm',
}: {
  record: ScreenshotRecord;
  size?: keyof typeof SIZES;
}) {
  const theme = useTheme();
  const box = SIZES[size];

  const frame = {
    ...box,
    borderWidth: 1,
    borderColor: theme.hairline,
    backgroundColor: theme.sunken,
  };

  if (record.status === 'withheld') {
    return (
      <View style={[frame, { alignItems: 'center', justifyContent: 'center' }]}>
        <Text variant="footnote" tone="tertiary">
          ⌁
        </Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri: record.localUri ?? record.uri }}
      contentFit="cover"
      transition={160}
      style={frame}
    />
  );
}
