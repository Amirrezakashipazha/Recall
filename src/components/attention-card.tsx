import { View } from 'react-native';

import { ScreenshotThumb } from '@/components/screenshot-thumb';
import { SwipeActions } from '@/components/swipe-actions';
import { Card } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { localizeTitle } from '@/localization/datetime';
import { resolveAttention } from '@/services/intent';
import type { ScreenshotRecord, SuggestedAction } from '@/types';

/**
 * "Needs attention" card.
 *
 * One screenshot, one reason it matters, one thing to do about it. Anything more
 * turns Home into a dashboard.
 */
export function AttentionCard({
  record,
  onOpen,
  onAct,
  onDismiss,
}: {
  record: ScreenshotRecord;
  onOpen: () => void;
  onAct: (action: SuggestedAction) => void;
  onDismiss: () => void;
}) {
  const { t, language } = useTranslation();
  const analysis = record.analysis;
  const verdict = analysis ? resolveAttention(analysis, record.createdAt, language) : null;
  const action = analysis?.suggestedActions[0];

  return (
    <SwipeActions
      recordId={record.id}
      opaque={false}
      containerStyle={{ marginHorizontal: 20, marginBottom: 12, borderRadius: 18 }}>
      <Card className="overflow-hidden">
        <Touchable onPress={onOpen} className="flex-row items-center gap-4 p-4">
          <ScreenshotThumb record={record} />
          <View className="flex-1">
            <Text variant="headline" numberOfLines={1}>
              {record.title ? localizeTitle(record.title, language) : 'Screenshot'}
            </Text>
            <Text variant="footnote" tone="secondary" numberOfLines={1} className="mt-1">
              {verdict?.detail ?? record.summary ?? ''}
            </Text>
          </View>
        </Touchable>

        {action ? (
          <View className="flex-row border-t border-hairline dark:border-hairline-dark">
            <Touchable onPress={() => onAct(action)} className="flex-1 items-center py-3.5">
              <Text variant="callout" tone="accent" className="font-medium">
                {action.label}
              </Text>
            </Touchable>
            <View className="w-px bg-hairline dark:bg-hairline-dark" />
            <Touchable onPress={onDismiss} haptic={false} className="w-28 items-center py-3.5">
              <Text variant="callout" tone="tertiary">
                {t('attentionCard.ignore')}
              </Text>
            </Touchable>
          </View>
        ) : null}
      </Card>
    </SwipeActions>
  );
}
