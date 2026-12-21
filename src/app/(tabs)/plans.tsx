import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Card, Screen } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { localizeNumber } from '@/localization/datetime';
import {
  PRODUCT_IDS,
  billingAvailable,
  buyPlan,
  currentPlan,
  refreshPlan,
  storePrices,
  type PlanId,
} from '@/services/billing';

// Prices in Toman, from PRICING.md, shown until Bazaar gives its own.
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

// Only what is built. Never sell a feature before it works.
const PLUS_FEATURES = ['unlimitedReminders'] as const;

export default function PlansScreen() {
  const { t, language } = useTranslation();

  const [plan, setPlan] = useState<PlanId | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!billingAvailable) return;
      void currentPlan().then(setPlan);
      // Without an answer the built-in prices stay.
      storePrices().then(setPrices, () => {});
    }, [])
  );

  /** One Bazaar request at a time, with any failure shown to the user. */
  async function ask(work: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } catch (error) {
      const unavailable = (error as { code?: string }).code === 'E_UNAVAILABLE';
      Alert.alert(
        t('pricing.errorTitle'),
        t(unavailable ? 'pricing.errorBazaar' : 'pricing.errorBody')
      );
    } finally {
      setBusy(false);
    }
  }

  const buy = (id: PlanId) =>
    ask(async () => {
      if (await buyPlan(id)) setPlan(await currentPlan());
    });

  const restore = () =>
    ask(async () => {
      const found = await refreshPlan();
      setPlan(found);
      if (!found) Alert.alert(t('pricing.noneFound'));
    });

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
          price={prices[PRODUCT_IDS.monthly] ?? price(MONTHLY)}
          period={t(prices[PRODUCT_IDS.monthly] ? 'pricing.monthly' : 'pricing.perMonth')}
          active={plan === 'monthly'}
          onBuy={billingAvailable && !plan ? () => void buy('monthly') : undefined}
        />
        <PaidPlan
          title={t('pricing.sixMonths')}
          price={prices[PRODUCT_IDS.sixMonths] ?? price(SIX_MONTHS)}
          period={
            prices[PRODUCT_IDS.sixMonths]
              ? t('pricing.sixMonths')
              : t('pricing.perSixMonths', { percent: localizeNumber(saving, language) })
          }
          active={plan === 'sixMonths'}
          onBuy={billingAvailable && !plan ? () => void buy('sixMonths') : undefined}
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
        {t(billingAvailable ? 'pricing.note' : 'pricing.noteUnavailable')}
      </Text>
      {billingAvailable ? (
        <Button
          label={t('pricing.restore')}
          variant="quiet"
          onPress={() => void restore()}
          className="mt-1"
        />
      ) : null}
    </Screen>
  );
}

/** Both paid plans unlock the same features; only the period and price differ. */
function PaidPlan({
  title,
  price,
  period,
  highlighted,
  active,
  onBuy,
}: {
  title: string;
  price: string;
  period: string;
  highlighted?: boolean;
  active: boolean;
  onBuy?: () => void;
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
      {onBuy ? (
        <Button label={t('pricing.buy')} onPress={onBuy} className="mt-2 h-10" />
      ) : (
        <Text variant="caption" tone="accent" className="mt-2">
          {active ? t('pricing.active') : billingAvailable ? '' : t('pricing.comingSoon')}
        </Text>
      )}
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
