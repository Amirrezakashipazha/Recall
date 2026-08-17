import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { AttentionCard } from '@/components/attention-card';
import { ScreenshotRow } from '@/components/screenshot-row';
import { Button, Card, EmptyState, Screen, SectionHeader } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { runSuggestedAction } from '@/services/actions';
import { screenshotQueue } from '@/services/screenshots';
import { useLibraryStore } from '@/store/libraryStore';
import type { ScreenshotJobStatus } from '@/types';

/**
 * Inbox is everything Recall could not finish on its own: things that need a
 * decision, and things whose analysis failed and is waiting to be retried.
 */
export default function InboxScreen() {
  const router = useRouter();

  const attention = useLibraryStore((state) => state.attention);
  const recent = useLibraryStore((state) => state.recent);
  const refresh = useLibraryStore((state) => state.refresh);
  const resolveAttentionFor = useLibraryStore((state) => state.resolveAttention);

  const [counts, setCounts] = useState<Record<ScreenshotJobStatus, number> | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadCounts = useCallback(async () => {
    setCounts(await screenshotQueue.counts());
  }, []);

  useEffect(() => {
    void loadCounts();
    return screenshotQueue.subscribe(() => void loadCounts());
  }, [loadCounts]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await screenshotQueue.drain();
    await refresh();
    await loadCounts();
    setRefreshing(false);
  }, [loadCounts, refresh]);

  const inFlight = (counts?.pending ?? 0) + (counts?.processing ?? 0);
  const failed = counts?.failed ?? 0;
  const stalled = recent.filter((record) => record.status === 'failed');

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View className="px-5 pb-1 pt-4">
        <Text variant="title">Inbox</Text>
        {inFlight > 0 ? (
          <Text variant="callout" tone="secondary" className="mt-2">
            {inFlight} screenshot{inFlight === 1 ? '' : 's'} still being organised
          </Text>
        ) : null}
      </View>

      {attention.length ? (
        <>
          <SectionHeader title="Needs a decision" />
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

      {failed > 0 ? (
        <>
          <SectionHeader title="Could not be analysed" />
          <Card className="mx-5 mb-3 p-4">
            <Text variant="footnote" tone="secondary">
              {failed} screenshot{failed === 1 ? '' : 's'} failed to analyse. The screenshots
              themselves are safe — only the analysis is missing.
            </Text>
            <Button
              label="Try again"
              variant="secondary"
              className="mt-4 self-start"
              onPress={async () => {
                await screenshotQueue.retryFailed();
                await loadCounts();
                await refresh();
              }}
            />
          </Card>
          {stalled.map((record) => (
            <ScreenshotRow
              key={record.id}
              record={record}
              onPress={() => router.push(`/screenshot/${record.id}`)}
            />
          ))}
        </>
      ) : null}

      {!attention.length && failed === 0 ? (
        <EmptyState
          title="Nothing needs you"
          body="When a screenshot has a date, a deadline or someone waiting on a reply, it shows up here."
        />
      ) : null}
    </Screen>
  );
}
