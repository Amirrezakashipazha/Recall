import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { AttentionCard } from '@/components/attention-card';
import { CollectionTile } from '@/components/collection-tile';
import { ScreenshotRow } from '@/components/screenshot-row';
import { StatusPill } from '@/components/status-pill';
import { Button, Card, EmptyState, Screen, SectionHeader } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { CategoryLabels, CollectionOrder } from '@/constants/theme';
import { useMonitorStatus } from '@/hooks/use-monitor-status';
import { runSuggestedAction } from '@/services/actions';
import { screenshotMonitorService, screenshotQueue } from '@/services/screenshots';
import { useLibraryStore } from '@/store/libraryStore';
import { describePause, useSettingsStore } from '@/store/settingsStore';
import type { ScreenshotCategory } from '@/types';

export default function HomeScreen() {
  const router = useRouter();
  const status = useMonitorStatus();

  const recent = useLibraryStore((state) => state.recent);
  const attention = useLibraryStore((state) => state.attention);
  const counts = useLibraryStore((state) => state.countsByCategory);
  const organizedToday = useLibraryStore((state) => state.organizedToday);
  const refresh = useLibraryStore((state) => state.refresh);
  const resolveAttentionFor = useLibraryStore((state) => state.resolveAttention);

  const pause = useSettingsStore((state) => state.pause);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await screenshotMonitorService.catchUp();
    await screenshotQueue.drain();
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  const collections = CollectionOrder.filter((category) => (counts[category] ?? 0) > 0);
  const pauseLabel = describePause(pause);

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View className="px-5 pb-2 pt-4">
        <Text variant="display">Recall</Text>
        <View className="mt-3">
          <StatusPill status={pauseLabel ? 'paused' : status} />
        </View>

        <Text variant="body" tone="secondary" className="mt-5">
          {summarize(organizedToday, attention.length, pauseLabel)}
        </Text>
      </View>

      {status === 'permission_required' ? (
        <Card className="mx-5 mt-4 p-4">
          <Text variant="body" className="font-medium">
            Recall needs photo access
          </Text>
          <Text variant="footnote" tone="secondary" className="mt-1">
            Without it, new screenshots can’t be discovered automatically.
          </Text>
          <Button
            label="Open settings"
            variant="secondary"
            className="mt-4 self-start"
            onPress={() => router.push('/settings')}
          />
        </Card>
      ) : null}

      {status === 'background_restricted' && !screenshotMonitorService.isNativeAvailable ? (
        <Card className="mx-5 mt-4 p-4">
          <Text variant="body" className="font-medium">
            Development build required
          </Text>
          <Text variant="footnote" tone="secondary" className="mt-1">
            The screenshot detector is a native module. Run{' '}
            <Text variant="footnote" tone="accent">
              npx expo run:android
            </Text>{' '}
            or{' '}
            <Text variant="footnote" tone="accent">
              npx expo run:ios
            </Text>{' '}
            to build a client that includes it.
          </Text>
        </Card>
      ) : null}

      {attention.length ? (
        <>
          <SectionHeader title="Needs attention" />
          {attention.map((record) => (
            <AttentionCard
              key={record.id}
              record={record}
              onOpen={() => router.push(`/screenshot/${record.id}`)}
              onDismiss={() => void resolveAttentionFor(record.id)}
              onAct={async (action) => {
                await runSuggestedAction(record, action);
                await refresh();
              }}
            />
          ))}
        </>
      ) : null}

      <SectionHeader
        title="Recently organised"
        action={
          recent.length ? (
            <Touchable onPress={() => router.push('/library')} haptic={false}>
              <Text variant="footnote" tone="accent">
                See all
              </Text>
            </Touchable>
          ) : null
        }
      />

      {recent.length ? (
        recent
          .slice(0, 8)
          .map((record) => (
            <ScreenshotRow
              key={record.id}
              record={record}
              onPress={() => router.push(`/screenshot/${record.id}`)}
            />
          ))
      ) : (
        <EmptyState
          title="Nothing yet"
          body="Take a screenshot anywhere on your phone. Recall will find it and organise it on its own."
        />
      )}

      {collections.length ? (
        <>
          <SectionHeader title="Collections" />
          <View className="flex-row flex-wrap gap-2 px-5">
            {collections.map((category) => (
              <View key={category} className="w-[48%]">
                <CollectionTile
                  label={CategoryLabels[category]}
                  count={counts[category] ?? 0}
                  onPress={() => router.push(`/collection/${category as ScreenshotCategory}`)}
                />
              </View>
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

function summarize(organizedToday: number, needsAttention: number, pauseLabel: string | null): string {
  if (pauseLabel) return pauseLabel;

  const organised =
    organizedToday === 0
      ? 'Nothing organised today yet'
      : `${organizedToday} screenshot${organizedToday === 1 ? '' : 's'} organised today`;

  if (needsAttention === 0) return `${organised}. Nothing needs you.`;

  return `${organised}.\n${needsAttention} thing${needsAttention === 1 ? '' : 's'} need${
    needsAttention === 1 ? 's' : ''
  } your attention.`;
}
