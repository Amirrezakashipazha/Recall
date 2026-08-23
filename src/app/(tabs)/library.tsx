import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { CollectionTile } from '@/components/collection-tile';
import { ScreenshotRow } from '@/components/screenshot-row';
import { EmptyState, Screen, SectionHeader } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { CollectionOrder } from '@/constants/theme';
import { useTranslation } from '@/hooks/use-i18n';
import { formatMonthDay, formatWeekday } from '@/localization/datetime';
import { useLibraryStore } from '@/store/libraryStore';
import type { Language, ScreenshotRecord } from '@/types';

export default function LibraryScreen() {
  const router = useRouter();
  const { t, language } = useTranslation();
  const recent = useLibraryStore((state) => state.recent);
  const counts = useLibraryStore((state) => state.countsByCategory);
  const refresh = useLibraryStore((state) => state.refresh);

  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  const groups = useMemo(() => groupByDay(recent, t, language), [recent, t, language]);
  const collections = CollectionOrder.filter((category) => (counts[category] ?? 0) > 0);

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View className="px-5 pb-1 pt-4">
        <Text variant="title">{t('library.title')}</Text>
      </View>

      {collections.length ? (
        <>
          <SectionHeader title={t('home.collections')} />
          <View className="flex-row flex-wrap gap-2 px-5">
            {collections.map((category) => (
              <View key={category} className="w-[48%]">
                <CollectionTile
                  label={t(`categories.${category}`)}
                  count={counts[category] ?? 0}
                  onPress={() => router.push(`/collection/${category}`)}
                />
              </View>
            ))}
          </View>
        </>
      ) : null}

      {groups.length ? (
        groups.map((group) => (
          <View key={group.label}>
            <SectionHeader title={group.label} />
            {group.records.map((record) => (
              <ScreenshotRow
                key={record.id}
                record={record}
                onPress={() => router.push(`/screenshot/${record.id}`)}
              />
            ))}
          </View>
        ))
      ) : (
        <EmptyState title={t('library.emptyTitle')} body={t('library.emptyBody')} />
      )}
    </Screen>
  );
}

interface DayGroup {
  label: string;
  records: ScreenshotRecord[];
}

function groupByDay(
  records: ScreenshotRecord[],
  t: ReturnType<typeof useTranslation>['t'],
  language: Language
): DayGroup[] {
  const groups = new Map<string, ScreenshotRecord[]>();

  for (const record of records) {
    const label = dayLabel(record.createdAt, t, language);
    const existing = groups.get(label);
    if (existing) existing.push(record);
    else groups.set(label, [record]);
  }

  return Array.from(groups, ([label, grouped]) => ({ label, records: grouped }));
}

function dayLabel(
  timestamp: number,
  t: ReturnType<typeof useTranslation>['t'],
  language: Language
): string {
  const date = new Date(timestamp);
  const now = new Date();

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayOffset = Math.floor((startOfToday - timestamp) / 86_400_000);

  if (dayOffset <= 0) return t('common.today');
  if (dayOffset === 1) return t('common.yesterday');
  if (dayOffset < 7) return formatWeekday(date, language);

  return formatMonthDay(date, language);
}
