import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, View, useWindowDimensions } from 'react-native';

import { ProcessingLog } from '@/components/processing-log';
import { Button, Card, Screen, SectionHeader, Separator } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { useTheme } from '@/hooks/use-theme';
import { formatFullDateTime, localizeNumber, localizeTitle } from '@/localization/datetime';
import { runSuggestedAction } from '@/services/actions';
import { screenshotRepository } from '@/services/database';
import { describeDay, resolveAttention } from '@/services/intent';
import { useLibraryStore } from '@/store/libraryStore';
import type { DegradedReason, Language, ScreenshotRecord } from '@/types';

export default function ScreenshotDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { t, language, isRTL } = useTranslation();
  const { width } = useWindowDimensions();

  const refresh = useLibraryStore((state) => state.refresh);
  const [record, setRecord] = useState<ScreenshotRecord | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setRecord(await screenshotRepository.findById(id));
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!record) {
    return (
      <Screen>
        <Header onBack={() => router.back()} t={t} isRTL={isRTL} />
        <View className="px-5 pt-8">
          <Text tone="secondary">{t('common.loading')}</Text>
        </View>
      </Screen>
    );
  }

  const analysis = record.analysis;
  const verdict = analysis ? resolveAttention(analysis, record.createdAt, language) : null;
  const previewHeight = Math.min(width * 1.1, 420);

  return (
    <Screen>
      <Header onBack={() => router.back()} t={t} isRTL={isRTL} />

      <View className="px-5 pt-2">
        <Text variant="title">{record.title ? localizeTitle(record.title, language) : t('screenshotDetail.fallbackTitle')}</Text>
        <Text variant="footnote" tone="tertiary" className="mt-2">
          {[
            record.category ? t(`categories.${record.category}`) : null,
            formatFullDateTime(new Date(record.createdAt), language),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>

      {record.status === 'withheld' ? (
        <Card className="mx-5 mt-5 p-4">
          <Text variant="body" className="font-medium">
            {t('screenshotDetail.keptPrivate')}
          </Text>
          <Text variant="footnote" tone="secondary" className="mt-1">
            {t('screenshotDetail.keptPrivateReason')}
          </Text>
        </Card>
      ) : (
        <View className="mt-5 px-5">
          <Image
            source={{ uri: record.localUri ?? record.uri }}
            contentFit="contain"
            transition={200}
            style={{
              width: '100%',
              height: previewHeight,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: theme.hairline,
              backgroundColor: theme.sunken,
            }}
          />
        </View>
      )}

      {analysis?.degradedReason ? (
        <AccuracyNotice reason={analysis.degradedReason} t={t} />
      ) : null}

      {record.summary ? (
        <View className="px-5 pt-6">
          <Text variant="body" tone="secondary">
            {record.summary}
          </Text>
        </View>
      ) : null}

      {verdict?.detail ? (
        <View className="px-5 pt-4">
          <Text variant="callout" tone="accent">
            {verdict.detail}
          </Text>
        </View>
      ) : null}

      {analysis?.suggestedActions.length ? (
        <View className="flex-row flex-wrap gap-2 px-5 pt-6">
          {analysis.suggestedActions.map((action, index) => (
            <Button
              key={`${action.type}-${index}`}
              label={action.label}
              variant={index === 0 ? 'primary' : 'secondary'}
              onPress={async () => {
                const result = await runSuggestedAction(record, action, language);
                if (result.message) Alert.alert(result.message);
                await load();
                await refresh();
              }}
            />
          ))}
        </View>
      ) : null}

      {analysis ? <Details analysis={analysis} t={t} language={language} /> : null}

      <ProcessingLog record={record} onChange={load} />

      <SectionHeader title={t('screenshotDetail.manage')} />
      <View className="mx-5 overflow-hidden rounded-card border border-hairline dark:border-hairline-dark">
        {record.needsAttention ? (
          <>
            <Touchable
              className="px-5 py-4"
              onPress={async () => {
                await screenshotRepository.update(record.id, {
                  needsAttention: false,
                  attentionResolvedAt: Date.now(),
                });
                await load();
                await refresh();
              }}>
              <Text tone="accent">{t('screenshotDetail.markHandled')}</Text>
            </Touchable>
            <Separator className="ms-5" />
          </>
        ) : null}

        <Touchable
          className="px-5 py-4"
          onPress={async () => {
            await screenshotRepository.update(record.id, { archivedAt: Date.now() });
            await refresh();
            router.back();
          }}>
          <Text tone="accent">{t('screenshotDetail.archive')}</Text>
        </Touchable>
        <Separator className="ms-5" />
        <Touchable
          haptic={false}
          className="px-5 py-4"
          onPress={() =>
            Alert.alert(t('screenshotDetail.removePromptTitle'), t('screenshotDetail.removePromptBody'), [
              { text: t('common.cancel'), style: 'cancel' },
              {
                text: t('screenshotDetail.remove'),
                style: 'destructive',
                onPress: async () => {
                  await useLibraryStore.getState().remove(record.id);
                  router.back();
                },
              },
            ])
          }>
          <Text tone="warn">{t('screenshotDetail.removeFromRecall')}</Text>
        </Touchable>
      </View>

      <View className="px-5 pb-4 pt-8">
        <Text variant="caption" tone="tertiary">
          {[
            t('screenshotDetail.analysedBy', { source: analysis?.source ?? '—' }),
            record.confidence != null
              ? t('screenshotDetail.confidence', {
                  pct: localizeNumber(Math.round(record.confidence * 100), language),
                })
              : null,
            record.privacy === 'sensitive' ? t('screenshotDetail.sensitive') : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
    </Screen>
  );
}

const DEGRADED_BODY: Record<DegradedReason, string> = {
  offline: 'screenshotDetail.localOffline',
  free_plan: 'screenshotDetail.localFreePlan',
  quota: 'screenshotDetail.localQuota',
  cloud_failed: 'screenshotDetail.localFailed',
  cloud_off: 'screenshotDetail.localOff',
  cloud_unconfigured: 'screenshotDetail.localUnconfigured',
};

/**
 * Says plainly that this screenshot got the weaker reading.
 *
 * Shown above the summary rather than tucked away at the bottom: a date read on
 * the phone is the one the user is most likely to act on and most likely to
 * find wrong, so the warning has to arrive before the date does.
 */
function AccuracyNotice({
  reason,
  t,
}: {
  reason: DegradedReason;
  t: ReturnType<typeof useTranslation>['t'];
}) {
  // Running it again only helps where the online route could actually answer:
  // a free user would get the same reading back, and should be told why.
  const hint =
    reason === 'free_plan'
      ? 'screenshotDetail.localUpgradeHint'
      : reason === 'offline' || reason === 'quota' || reason === 'cloud_failed'
        ? 'screenshotDetail.localRetryHint'
        : null;

  return (
    <Card className="mx-5 mt-5 p-4">
      <Text variant="body" className="font-medium">
        {t('screenshotDetail.localTitle')}
      </Text>
      <Text variant="footnote" tone="secondary" className="mt-1">
        {t(DEGRADED_BODY[reason])}
      </Text>
      <Text variant="footnote" tone="secondary" className="mt-2">
        {t('screenshotDetail.checkDetails')}
        {hint ? ` ${t(hint)}` : ''}
      </Text>
    </Card>
  );
}

function Header({
  onBack,
  t,
  isRTL,
}: {
  onBack: () => void;
  t: ReturnType<typeof useTranslation>['t'];
  isRTL: boolean;
}) {
  return (
    <View className="px-5 pb-2">
      <Touchable onPress={onBack} haptic={false} className="self-start py-2 pe-4">
        <Text variant="callout" tone="accent">
          {isRTL ? '›' : '‹'} {t('common.back')}
        </Text>
      </Touchable>
    </View>
  );
}

function Details({
  analysis,
  t,
  language,
}: {
  analysis: NonNullable<ScreenshotRecord['analysis']>;
  t: ReturnType<typeof useTranslation>['t'];
  language: Language;
}) {
  const rows: { label: string; value: string }[] = [];

  const push = (label: string, values?: (string | undefined)[]) => {
    const cleaned = (values ?? []).filter(Boolean) as string[];
    if (cleaned.length) rows.push({ label, value: cleaned.join(', ') });
  };

  // When and where lead: that is what the screenshot was kept for, and the
  // times row is the only place a time shows up when there is no date to pair
  // it with into a calendar action.
  push(
    t('screenshotDetail.dates'),
    analysis.entities.dates?.map((date) => describeDay(date, language))
  );
  push(
    t('screenshotDetail.times'),
    analysis.entities.times?.map((time) => localizeNumber(time, language))
  );
  push(t('screenshotDetail.places'), analysis.entities.locations);
  if (analysis.likelyIntent) {
    rows.push({ label: t('screenshotDetail.probableIntent'), value: analysis.likelyIntent.replace(/_/g, ' ') });
  }
  push(t('screenshotDetail.people'), analysis.entities.people);
  push(t('screenshotDetail.products'), analysis.entities.products);
  push(t('screenshotDetail.brands'), analysis.entities.brands);
  push(
    t('screenshotDetail.prices'),
    analysis.entities.prices?.map((price) =>
      [price.currency, localizeNumber(price.amount.toFixed(2), language)].filter(Boolean).join(' ')
    )
  );
  push(t('screenshotDetail.links'), analysis.entities.urls);

  if (!rows.length && !analysis.tags.length) return null;

  return (
    <>
      <SectionHeader title={t('screenshotDetail.detailsTitle')} />
      <View className="px-5">
        {rows.map((row) => (
          <View key={row.label} className="flex-row gap-4 py-2">
            <Text variant="footnote" tone="tertiary" className="w-28">
              {row.label}
            </Text>
            <Text variant="footnote" className="flex-1">
              {row.value}
            </Text>
          </View>
        ))}
      </View>

      {analysis.tags.length ? (
        <View className="flex-row flex-wrap gap-2 px-5 pt-4">
          {analysis.tags.map((tag) => (
            <View
              key={tag}
              className="rounded-pill border border-hairline px-3 py-1.5 dark:border-hairline-dark">
              <Text variant="footnote" tone="secondary">
                {tag}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}
