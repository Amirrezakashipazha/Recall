import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { AnalyseQuestions } from '@/components/analyse-questions';
import { AttentionCard } from '@/components/attention-card';
import { DeleteAllButton } from '@/components/delete-all-button';
import { ScreenshotRow } from '@/components/screenshot-row';
import { Button, Card, EmptyState, Screen, SectionHeader } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { runSuggestedAction } from '@/services/actions';
import { jobRepository } from '@/services/database';
import { screenshotQueue } from '@/services/screenshots';
import { useLibraryStore } from '@/store/libraryStore';
import type { ScreenshotJobStatus } from '@/types';

/**
 * Inbox is everything Recall could not finish on its own: things that need a
 * decision, and things whose analysis failed and is waiting to be retried.
 */
export default function InboxScreen() {
  const router = useRouter();
  const { t, language } = useTranslation();

  const attention = useLibraryStore((state) => state.attention);
  const awaiting = useLibraryStore((state) => state.awaiting);
  const recent = useLibraryStore((state) => state.recent);
  const refresh = useLibraryStore((state) => state.refresh);
  const resolveAttentionFor = useLibraryStore((state) => state.resolveAttention);

  const lastRefreshedAt = useLibraryStore((state) => state.lastRefreshedAt);

  const [counts, setCounts] = useState<Record<ScreenshotJobStatus, number> | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadCounts = useCallback(async () => {
    setCounts(await screenshotQueue.counts());
  }, []);

  useEffect(() => {
    void loadCounts();
    return screenshotQueue.subscribe(() => void loadCounts());
  }, [lastRefreshedAt, loadCounts]);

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
        <View className="flex-row items-center justify-between">
          <Text variant="title">{t('inbox.title')}</Text>
          {attention.length || stalled.length ? (
            <DeleteAllButton
              getIds={() => [...new Set([...attention, ...stalled].map((record) => record.id))]}
              onDeleted={async () => {
                // Failures left behind by earlier removals have no screenshot to delete.
                await jobRepository.removeFailed();
                await loadCounts();
              }}
            />
          ) : null}
        </View>
        {inFlight > 0 ? (
          <Text variant="callout" tone="secondary" className="mt-2">
            {t('inbox.inFlight', { count: inFlight })}
          </Text>
        ) : null}
      </View>

      <AnalyseQuestions />

      {attention.length ? (
        <>
          <SectionHeader title={t('inbox.needsDecision')} />
          {attention.map((record) => (
            <AttentionCard
              key={record.id}
              record={record}
              onOpen={() => router.push(`/screenshot/${record.id}`)}
              onDismiss={() => void resolveAttentionFor(record.id)}
              onAct={async (action) => {
                await runSuggestedAction(record, action, language);
                await refresh();
              }}
            />
          ))}
        </>
      ) : null}

      {failed > 0 ? (
        <>
          <SectionHeader title={t('inbox.couldNotAnalyse')} />
          <Card className="mx-5 mb-3 p-4">
            <Text variant="footnote" tone="secondary">
              {t('inbox.failedBody', { count: failed })}
            </Text>
            <Button
              label={t('inbox.tryAgain')}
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

      {!awaiting.length && !attention.length && failed === 0 ? (
        <EmptyState title={t('inbox.emptyTitle')} body={t('inbox.emptyBody')} />
      ) : null}
    </Screen>
  );
}
