import { View } from 'react-native';

import { ScreenshotThumb } from '@/components/screenshot-thumb';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { CategoryLabels } from '@/constants/theme';
import type { ScreenshotRecord } from '@/types';

function subtitle(record: ScreenshotRecord): string {
  if (record.status === 'withheld') return 'Kept private on this device';
  if (record.status === 'pending' || record.status === 'processing') return 'Organising…';
  if (record.status === 'failed') return 'Could not be analysed — will retry';

  const label = record.category ? CategoryLabels[record.category] : null;
  return [label, record.summary].filter(Boolean).join(' · ');
}

/** One line in Recently Organized, Library, Inbox and Search. */
export function ScreenshotRow({
  record,
  onPress,
}: {
  record: ScreenshotRecord;
  onPress: () => void;
}) {
  const unfinished = record.status === 'pending' || record.status === 'processing';

  return (
    <Touchable onPress={onPress} className="flex-row items-center gap-4 px-5 py-3">
      <ScreenshotThumb record={record} />
      <View className="flex-1">
        <Text variant="body" numberOfLines={1} className="font-medium">
          {record.title ?? (unfinished ? 'New screenshot' : 'Screenshot')}
        </Text>
        <Text variant="footnote" tone="secondary" numberOfLines={1} className="mt-0.5">
          {subtitle(record)}
        </Text>
      </View>
      <Text variant="footnote" tone="tertiary">
        {formatTime(record.createdAt)}
      </Text>
    </Touchable>
  );
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (sameDay) {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
