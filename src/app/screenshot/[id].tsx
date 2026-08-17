import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, View, useWindowDimensions } from 'react-native';

import { Button, Card, Screen, SectionHeader, Separator } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { CategoryLabels } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { runSuggestedAction } from '@/services/actions';
import { screenshotRepository } from '@/services/database';
import { describeMoment, resolveAttention } from '@/services/intent';
import { useLibraryStore } from '@/store/libraryStore';
import type { ScreenshotRecord } from '@/types';

export default function ScreenshotDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const theme = useTheme();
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
        <Header onBack={() => router.back()} />
        <View className="px-5 pt-8">
          <Text tone="secondary">Loading…</Text>
        </View>
      </Screen>
    );
  }

  const analysis = record.analysis;
  const verdict = analysis ? resolveAttention(analysis, record.createdAt) : null;
  const previewHeight = Math.min(width * 1.1, 420);

  return (
    <Screen>
      <Header onBack={() => router.back()} />

      <View className="px-5 pt-2">
        <Text variant="title">{record.title ?? 'Screenshot'}</Text>
        <Text variant="footnote" tone="tertiary" className="mt-2">
          {[
            record.category ? CategoryLabels[record.category] : null,
            new Date(record.createdAt).toLocaleString(),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>

      {record.status === 'withheld' ? (
        <Card className="mx-5 mt-5 p-4">
          <Text variant="body" className="font-medium">
            Kept private
          </Text>
          <Text variant="footnote" tone="secondary" className="mt-1">
            {record.privacyReason ??
              'This screenshot looked sensitive, so it was never sent for analysis.'}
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
                const result = await runSuggestedAction(record, action);
                if (result.message) Alert.alert(result.message);
                await load();
                await refresh();
              }}
            />
          ))}
        </View>
      ) : null}

      {analysis ? <Details analysis={analysis} /> : null}

      <SectionHeader title="Manage" />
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
              <Text tone="accent">Mark as handled</Text>
            </Touchable>
            <Separator className="ml-5" />
          </>
        ) : null}

        <Touchable
          className="px-5 py-4"
          onPress={async () => {
            await screenshotRepository.update(record.id, { archivedAt: Date.now() });
            await refresh();
            router.back();
          }}>
          <Text tone="accent">Archive</Text>
        </Touchable>
        <Separator className="ml-5" />
        <Touchable
          haptic={false}
          className="px-5 py-4"
          onPress={() =>
            Alert.alert('Remove from Recall?', 'The screenshot itself stays in your photo library.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Remove',
                style: 'destructive',
                onPress: async () => {
                  await screenshotRepository.remove(record.id);
                  await refresh();
                  router.back();
                },
              },
            ])
          }>
          <Text tone="warn">Remove from Recall</Text>
        </Touchable>
      </View>

      <View className="px-5 pb-4 pt-8">
        <Text variant="caption" tone="tertiary">
          {[
            `Analysed by ${analysis?.source ?? '—'}`,
            record.confidence != null ? `${Math.round(record.confidence * 100)}% confident` : null,
            record.privacy === 'sensitive' ? 'Sensitive' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
    </Screen>
  );
}

function Header({ onBack }: { onBack: () => void }) {
  return (
    <View className="px-5 pb-2">
      <Touchable onPress={onBack} haptic={false} className="self-start py-2 pr-4">
        <Text variant="callout" tone="accent">
          ‹ Back
        </Text>
      </Touchable>
    </View>
  );
}

function Details({ analysis }: { analysis: NonNullable<ScreenshotRecord['analysis']> }) {
  const rows: { label: string; value: string }[] = [];

  const push = (label: string, values?: (string | undefined)[]) => {
    const cleaned = (values ?? []).filter(Boolean) as string[];
    if (cleaned.length) rows.push({ label, value: cleaned.join(', ') });
  };

  if (analysis.likelyIntent) {
    rows.push({ label: 'Probable intent', value: analysis.likelyIntent.replace(/_/g, ' ') });
  }
  push('People', analysis.entities.people);
  push('Products', analysis.entities.products);
  push('Brands', analysis.entities.brands);
  push('Places', analysis.entities.locations);
  push(
    'Prices',
    analysis.entities.prices?.map((price) =>
      [price.currency, price.amount.toFixed(2)].filter(Boolean).join(' ')
    )
  );
  push(
    'Dates',
    analysis.entities.dates?.map((date) => {
      const parsed = Date.parse(date);
      return Number.isFinite(parsed) ? describeMoment(parsed) : date;
    })
  );
  push('Links', analysis.entities.urls);

  if (!rows.length && !analysis.tags.length) return null;

  return (
    <>
      <SectionHeader title="Details" />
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
