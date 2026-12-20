import Ionicons from '@expo/vector-icons/Ionicons';
import { isRunningInExpoGo } from 'expo';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, RefreshControl, View } from 'react-native';

import { AnalyseQuestions } from '@/components/analyse-questions';
import { AttentionCard } from '@/components/attention-card';
import { CollectionTile } from '@/components/collection-tile';
import { DeleteAllButton } from '@/components/delete-all-button';
import { ScreenshotRow } from '@/components/screenshot-row';
import { StatusPill } from '@/components/status-pill';
import { Button, Card, EmptyState, Screen, SectionHeader } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { CollectionOrder } from '@/constants/theme';
import { useTranslation } from '@/hooks/use-i18n';
import { useMonitorStatus } from '@/hooks/use-monitor-status';
import { useTheme } from '@/hooks/use-theme';
import { runSuggestedAction } from '@/services/actions';
import { analyzeManualUpload, screenshotMonitorService, screenshotQueue } from '@/services/screenshots';
import { useLibraryStore } from '@/store/libraryStore';
import { describePause, useSettingsStore } from '@/store/settingsStore';
import type { ScreenshotCategory } from '@/types';

export default function HomeScreen() {
  const router = useRouter();
  const theme = useTheme();
  const status = useMonitorStatus();
  const { t, language } = useTranslation();

  const recent = useLibraryStore((state) => state.recent);
  const attention = useLibraryStore((state) => state.attention);
  const counts = useLibraryStore((state) => state.countsByCategory);
  const organizedToday = useLibraryStore((state) => state.organizedToday);
  const refresh = useLibraryStore((state) => state.refresh);
  const resolveAttentionFor = useLibraryStore((state) => state.resolveAttention);
  const allIds = useLibraryStore((state) => state.allIds);

  const pause = useSettingsStore((state) => state.pause);
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await screenshotMonitorService.catchUp();
    await screenshotQueue.drain();
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  const onManualUpload = useCallback(async () => {
    if (uploading) return;

    // The system picker works without a permission, so Expo Go skips the ask.
    if (!isRunningInExpoGo()) {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t('home.uploadPermissionTitle'), t('home.uploadPermissionBody'));
        return;
      }
    }

    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], exif: true });
    if (picked.canceled || !picked.assets.length) return;

    setUploading(true);
    try {
      const asset = picked.assets[0];
      const outcome = await analyzeManualUpload(asset.uri, asset.fileName ?? null, asset.exif);
      await refresh();

      if (outcome.kind === 'analyzed' || outcome.kind === 'duplicate') {
        router.push(`/screenshot/${outcome.record.id}`);
      } else if (outcome.kind === 'withheld') {
        Alert.alert(t('home.uploadWithheldTitle'), t('home.uploadWithheldBody'));
      } else {
        Alert.alert(t('home.uploadFailedTitle'), t('home.uploadFailedBody'));
      }
    } finally {
      setUploading(false);
    }
  }, [refresh, router, t, uploading]);

  const collections = CollectionOrder.filter((category) => (counts[category] ?? 0) > 0);
  // The ones still waiting for an answer are already shown above the list.
  const organised = recent.filter((record) => record.status !== 'awaiting');
  const pauseLabel = describePause(pause, language);

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View className="px-5 pb-2 pt-4">
        <View className="flex-row items-start justify-between">
          <Text variant="display">{t('app.name')}</Text>
          <View className="flex-row gap-2">
            <Touchable
              onPress={() => router.push('/search')}
              accessibilityLabel={t('tabs.search')}
              className="h-10 w-10 items-center justify-center rounded-full bg-accent-soft dark:bg-accent-dark">
              <Ionicons name="search" size={20} color={theme.accent} />
            </Touchable>
            <Touchable
              onPress={() => void onManualUpload()}
              disabled={uploading}
              className="h-10 w-10 items-center justify-center rounded-full bg-accent">
              <Ionicons
                name={uploading ? 'hourglass-outline' : 'add'}
                size={20}
                color="#FFFFFF"
              />
            </Touchable>
          </View>
        </View>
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

      <AnalyseQuestions />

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
            <View className="flex-row items-center gap-5">
              <DeleteAllButton getIds={allIds} />
              <Touchable onPress={() => router.push('/library')} haptic={false}>
                <Text variant="footnote" tone="accent">
                  {t('common.seeAll')}
                </Text>
              </Touchable>
            </View>
          ) : null
        }
      />

      {organised.length ? (
        organised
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
          title={t('home.emptyTitle')}
          body={t('home.emptyBody')}
          action={
            <Button
              label={uploading ? t('home.uploadInProgress') : t('home.uploadAction')}
              variant="secondary"
              onPress={() => void onManualUpload()}
            />
          }
        />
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
