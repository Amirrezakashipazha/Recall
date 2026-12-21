import { View } from 'react-native';

import { Card, Screen } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { localizeNumber } from '@/localization/datetime';

// Proposed prices in Toman, from PRICING.md. Nothing can be bought or is locked yet.
const MONTHLY = 69_000;
const SIX_MONTHS = 349_000;

const FREE_FEATURES = [
  'detection',
  'dates',
  'fiveReminders',
  'library',
  'jalali',
  'privacy',
] as const;

const PLUS_FEATURES = ['unlimitedReminders', 'customTime', 'calendar', 'backup'] as const;

export default function PlansScreen() {
  const { t, language } = useTranslation();

  const price = (toman: number) =>
    localizeNumber(toman.toLocaleString('en-US'), language).replace(
      /,/g,
      language === 'fa' ? '٬' : ','
    );
  const saving = Math.round((1 - SIX_MONTHS / (MONTHLY * 6)) * 100);

  return (
    <Screen>
      <View className="px-5 pb-3 pt-2">
        <Text variant="title">{t('pricing.title')}</Text>
        <Text variant="footnote" tone="secondary" className="mt-1">
          {t('pricing.subtitle')}
        </Text>
      </View>

      <Card className="mx-5 p-3">
        <View className="flex-row items-center justify-between">
          <Text variant="callout" className="font-semibold">
            {t('pricing.free')}
          </Text>
          <Text variant="headline">{price(0)}</Text>
        </View>
        <Features keys={FREE_FEATURES} />
      </Card>

      <View className="mx-5 mt-3 flex-row gap-3">
        <PaidPlan
          title={t('pricing.monthly')}
          price={price(MONTHLY)}
          period={t('pricing.perMonth')}
        />
        <PaidPlan
          title={t('pricing.sixMonths')}
          price={price(SIX_MONTHS)}
          period={t('pricing.perSixMonths', { percent: localizeNumber(saving, language) })}
          highlighted
        />
      </View>

      <View className="mx-5 mt-3">
        <Text variant="footnote" tone="secondary">
          {t('pricing.everythingFree')}
        </Text>
        <Features keys={PLUS_FEATURES} />
      </View>

      <Text variant="footnote" tone="tertiary" className="px-5 pt-3">
        {t('pricing.note')}
      </Text>
    </Screen>
  );
}

/** Both paid plans unlock the same features; only the period and price differ. */
function PaidPlan({
  title,
  price,
  period,
  highlighted,
}: {
  title: string;
  price: string;
  period: string;
  highlighted?: boolean;
}) {
  const { t } = useTranslation();

  return (
    <Card
      className={`flex-1 p-3 ${highlighted ? 'border-accent dark:border-accent-light' : ''}`}>
      <Text variant="callout" tone="accent" className="font-semibold">
        {title}
      </Text>
      <Text variant="title" className="mt-1">
        {price}
      </Text>
      <Text variant="footnote" tone="tertiary">
        {period}
      </Text>
      <Text variant="caption" tone="accent" className="mt-2">
        {t('pricing.comingSoon')}
      </Text>
    </Card>
  );
}

function Features({ keys }: { keys: readonly string[] }) {
  const { t } = useTranslation();

  return (
    <View className="mt-2 gap-1">
      {keys.map((key) => (
        <View key={key} className="flex-row gap-2">
          <Text variant="footnote" tone="accent">
            ✓
          </Text>
          <Text variant="footnote" className="flex-1">
            {t(`pricing.features.${key}`)}
          </Text>
        </View>
      ))}
    </View>
  );
}
