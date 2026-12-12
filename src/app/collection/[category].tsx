import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ScreenshotRow } from '@/components/screenshot-row';
import { EmptyState, Screen } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { useLibraryStore } from '@/store/libraryStore';
import { SCREENSHOT_CATEGORIES, type ScreenshotCategory, type ScreenshotRecord } from '@/types';

export default function CollectionScreen() {
  const { category } = useLocalSearchParams<{ category: string }>();
  const router = useRouter();
  const { t, isRTL } = useTranslation();
  const listByCategory = useLibraryStore((state) => state.listByCategory);

  const lastRefreshedAt = useLibraryStore((state) => state.lastRefreshedAt);

  const [records, setRecords] = useState<ScreenshotRecord[]>([]);

  const resolved = SCREENSHOT_CATEGORIES.includes(category as ScreenshotCategory)
    ? (category as ScreenshotCategory)
    : null;

  useEffect(() => {
    if (!resolved) return;
    void listByCategory(resolved).then(setRecords);
  }, [lastRefreshedAt, listByCategory, resolved]);

  return (
    <Screen>
      <View className="px-5 pb-2">
        <Touchable onPress={() => router.back()} haptic={false} className="self-start py-2 pe-4">
          <Text variant="callout" tone="accent">
            {isRTL ? '›' : '‹'} {t('common.back')}
          </Text>
        </Touchable>
      </View>

      <View className="px-5 pb-4 pt-2">
        <Text variant="title">{resolved ? t(`categories.${resolved}`) : t('collection.fallbackTitle')}</Text>
        {records.length ? (
          <Text variant="footnote" tone="tertiary" className="mt-2">
            {t('collection.count', { count: records.length })}
          </Text>
        ) : null}
      </View>

      {records.length ? (
        records.map((record) => (
          <ScreenshotRow
            key={record.id}
            record={record}
            onPress={() => router.push(`/screenshot/${record.id}`)}
          />
        ))
      ) : (
        <EmptyState title={t('collection.emptyTitle')} body={t('collection.emptyBody')} />
      )}
    </Screen>
  );
}
