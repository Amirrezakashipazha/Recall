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
import { CollectionOrder } from '@/constants/theme';
import { useTranslation } from '@/hooks/use-i18n';
import { useMonitorStatus } from '@/hooks/use-monitor-status';
import { runSuggestedAction } from '@/services/actions';
import { screenshotMonitorService, screenshotQueue } from '@/services/screenshots';
import { useLibraryStore } from '@/store/libraryStore';
import { describePause, useSettingsStore } from '@/store/settingsStore';
import type { ScreenshotCategory } from '@/types';

export default function HomeScreen() {
  const router = useRouter();
  const status = useMonitorStatus();
  const { t, language } = useTranslation();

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
  const pauseLabel = describePause(pause, language);

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View className="px-5 pb-2 pt-4">
        <Text variant="display">{t('app.name')}</Text>
        <View className="mt-3">
          <StatusPill status={pauseLabel ? 'paused' : status} />
        </View>

        <Text variant="body" tone="secondary" className="mt-5">
          {summarize(t, organizedToday, attention.length, pauseLabel)}
        </Text>
      </View>

      {status === 'permission_required' ? (
        <Card className="mx-5 mt-4 p-4">
          <Text variant="body" className="font-medium">
            {t('home.permissionTitle')}
          </Text>
          <Text variant="footnote" tone="secondary" className="mt-1">
            {t('home.permissionBody')}
          </Text>
          <Button
            label={t('home.openSettings')}
            variant="secondary"
            className="mt-4 self-start"
            onPress={() => router.push('/settings')}
          />
        </Card>
      ) : null}

      {status === 'background_restricted' && !screenshotMonitorService.isNativeAvailable ? (
        <Card className="mx-5 mt-4 p-4">
          <Text variant="body" className="font-medium">
            {t('home.devBuildTitle')}
          </Text>
          <Text variant="footnote" tone="secondary" className="mt-1">
            {t('home.devBuildBody')}
          </Text>
        </Card>
      ) : null}

      {attention.length ? (
        <>
          <SectionHeader title={t('home.needsAttention')} />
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

      <SectionHeader
        title={t('home.recentlyOrganised')}
        action={
          recent.length ? (
            <Touchable onPress={() => router.push('/library')} haptic={false}>
              <Text variant="footnote" tone="accent">
                {t('common.seeAll')}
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
        <EmptyState title={t('home.emptyTitle')} body={t('home.emptyBody')} />
      )}

      {collections.length ? (
        <>
          <SectionHeader title={t('home.collections')} />
          <View className="flex-row flex-wrap gap-2 px-5">
            {collections.map((category) => (
              <View key={category} className="w-[48%]">
                <CollectionTile
                  label={t(`categories.${category}`)}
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

function summarize(
  t: ReturnType<typeof useTranslation>['t'],
  organizedToday: number,
  needsAttention: number,
  pauseLabel: string | null
): string {
  if (pauseLabel) return pauseLabel;

  const organised =
    organizedToday === 0 ? t('home.organisedNone') : t('home.organisedCount', { count: organizedToday });

  if (needsAttention === 0) return t('home.summaryNoAttention', { organised });

  const attention = t('home.attentionCount', { count: needsAttention });
  return t('home.summaryWithAttention', { organised, attention });
}
