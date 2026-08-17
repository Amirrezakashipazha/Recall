import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { CollectionTile } from '@/components/collection-tile';
import { ScreenshotRow } from '@/components/screenshot-row';
import { EmptyState, Screen, SectionHeader } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { CategoryLabels, CollectionOrder } from '@/constants/theme';
import { useLibraryStore } from '@/store/libraryStore';
import type { ScreenshotRecord } from '@/types';

export default function LibraryScreen() {
  const router = useRouter();
  const recent = useLibraryStore((state) => state.recent);
  const counts = useLibraryStore((state) => state.countsByCategory);
  const refresh = useLibraryStore((state) => state.refresh);

  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  const groups = useMemo(() => groupByDay(recent), [recent]);
  const collections = CollectionOrder.filter((category) => (counts[category] ?? 0) > 0);

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View className="px-5 pb-1 pt-4">
        <Text variant="title">Library</Text>
      </View>

      {collections.length ? (
        <>
          <SectionHeader title="Collections" />
          <View className="flex-row flex-wrap gap-2 px-5">
            {collections.map((category) => (
              <View key={category} className="w-[48%]">
                <CollectionTile
                  label={CategoryLabels[category]}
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
        <EmptyState
          title="Your library is empty"
          body="Screenshots land here automatically, grouped by the day you took them."
        />
      )}
    </Screen>
  );
}

interface DayGroup {
  label: string;
  records: ScreenshotRecord[];
}

function groupByDay(records: ScreenshotRecord[]): DayGroup[] {
  const groups = new Map<string, ScreenshotRecord[]>();

  for (const record of records) {
    const label = dayLabel(record.createdAt);
    const existing = groups.get(label);
    if (existing) existing.push(record);
    else groups.set(label, [record]);
  }

  return Array.from(groups, ([label, grouped]) => ({ label, records: grouped }));
}

function dayLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayOffset = Math.floor((startOfToday - timestamp) / 86_400_000);

  if (dayOffset < 0) return 'Today';
  if (dayOffset === 0) return 'Today';
  if (dayOffset === 1) return 'Yesterday';
  if (dayOffset < 7) return date.toLocaleDateString(undefined, { weekday: 'long' });

  return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
}
