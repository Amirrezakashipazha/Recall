import { View } from 'react-native';

import { ScreenshotThumb } from '@/components/screenshot-thumb';
import { SwipeActions } from '@/components/swipe-actions';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { formatClock, formatMonthDay, localizeTitle } from '@/localization/datetime';
import type { Language, ScreenshotRecord } from '@/types';

function subtitle(
  record: ScreenshotRecord,
  t: ReturnType<typeof useTranslation>['t']
): string {
  if (record.status === 'withheld') return t('screenshotRow.keptPrivate');
  if (record.status === 'awaiting') return t('screenshotRow.awaiting');
  if (record.status === 'pending' || record.status === 'processing') return t('screenshotRow.organising');
  if (record.status === 'failed') return t('screenshotRow.failed');

  const label = record.category ? t(`categories.${record.category}`) : null;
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
  const { t, language } = useTranslation();
  const unfinished = ['awaiting', 'pending', 'processing'].includes(record.status);

  return (
    <SwipeActions recordId={record.id}>
      <Touchable onPress={onPress} className="flex-row items-center gap-4 px-5 py-3">
        <ScreenshotThumb record={record} />
        <View className="flex-1">
          <Text variant="body" numberOfLines={1} className="font-medium">
            {record.title
              ? localizeTitle(record.title, language)
              : unfinished
                ? t('screenshotRow.newScreenshot')
                : t('screenshotRow.screenshot')}
          </Text>
          <Text variant="footnote" tone="secondary" numberOfLines={1} className="mt-0.5">
            {subtitle(record, t)}
          </Text>
        </View>
        <Text variant="footnote" tone="tertiary">
          {formatTime(record.createdAt, language)}
        </Text>
      </Touchable>
    </SwipeActions>
  );
}

function formatTime(timestamp: number, language: Language): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (sameDay) return formatClock(date, language);
  return formatMonthDay(date, language);
}
