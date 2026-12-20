import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { ScreenshotThumb } from '@/components/screenshot-thumb';
import { Card, SectionHeader } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { formatClock } from '@/localization/datetime';
import { screenshotQueue } from '@/services/screenshots';
import { useLibraryStore } from '@/store/libraryStore';

/** "Analyse this screenshot?" for every one whose notification was not answered. */
export function AnalyseQuestions() {
  const router = useRouter();
  const { t, language } = useTranslation();
  const awaiting = useLibraryStore((state) => state.awaiting);
  const hiddenIds = useLibraryStore((state) => state.hiddenIds);

  const shown = awaiting.filter((record) => !hiddenIds.includes(record.id));
  if (!shown.length) return null;

  return (
    <>
      <SectionHeader title={t('ask.section')} />
      {shown.map((record) => (
        <Card key={record.id} className="mx-5 mb-3 overflow-hidden">
          <Touchable
            onPress={() => router.push(`/screenshot/${record.id}`)}
            className="flex-row items-center gap-4 p-4">
            <ScreenshotThumb record={record} />
            <View className="flex-1">
              <Text variant="headline" numberOfLines={1}>
                {t('ask.title')}
              </Text>
              <Text variant="footnote" tone="secondary" numberOfLines={1} className="mt-1">
                {t('ask.body', { time: formatClock(new Date(record.createdAt), language) })}
              </Text>
            </View>
          </Touchable>
          <View className="flex-row border-t border-hairline dark:border-hairline-dark">
            <Touchable
              onPress={() => void screenshotQueue.answer(record.assetId, true)}
              className="flex-1 items-center py-3.5">
              <Text variant="callout" tone="accent" className="font-medium">
                {t('ask.yes')}
              </Text>
            </Touchable>
            <View className="w-px bg-hairline dark:bg-hairline-dark" />
            <Touchable
              onPress={() => void screenshotQueue.answer(record.assetId, false)}
              haptic={false}
              className="w-28 items-center py-3.5">
              <Text variant="callout" tone="tertiary">
                {t('ask.no')}
              </Text>
            </Touchable>
          </View>
        </Card>
      ))}
    </>
  );
}
