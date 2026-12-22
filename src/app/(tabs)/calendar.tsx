import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { MonthGrid, chipText } from '@/components/month-grid';
import { ScreenshotThumb } from '@/components/screenshot-thumb';
import { EmptyState, Screen, SectionHeader } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { useTheme } from '@/hooks/use-theme';
import { formatClock, localizeNumber } from '@/localization/datetime';
import { eventsFrom, groupByDay, type CalendarEvent } from '@/services/calendar/events';
import {
  buildMonth,
  dayLabel,
  monthLabel,
  shiftMonth,
  todayEpochDay,
} from '@/services/calendar/month';
import { daysToIso } from '@/services/datevision/calendar';
import { screenshotQueue } from '@/services/screenshots';
import { useLibraryStore } from '@/store/libraryStore';
import type { ScreenshotRecord } from '@/types';

/**
 * Everything Recall has saved a date for, laid out as a month.
 *
 * The library answers "what did I screenshot?"; this answers "what is coming?".
 * It reads the same records — a date only exists here because a screenshot was
 * found to contain one — so there is nothing to keep in step.
 */
export default function CalendarScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { t, language, isRTL } = useTranslation();

  const listAll = useLibraryStore((state) => state.listAll);
  const refresh = useLibraryStore((state) => state.refresh);

  const today = useMemo(() => daysToIso(todayEpochDay()), []);
  const [records, setRecords] = useState<ScreenshotRecord[]>([]);
  const [anchor, setAnchor] = useState(todayEpochDay);
  const [selected, setSelected] = useState(today);
  const [refreshing, setRefreshing] = useState(false);

  // Re-read on every visit, and again whenever the queue reports progress: a
  // screenshot analysed while the month is open lands on its day without the
  // user having to leave and come back.
  useFocusEffect(
    useCallback(() => {
      const load = () => void listAll().then(setRecords);
      load();
      return screenshotQueue.subscribe(load);
    }, [listAll])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRecords(await listAll());
    setRefreshing(false);
  }, [listAll, refresh]);

  const byDay = useMemo(() => groupByDay(eventsFrom(records)), [records]);
  const month = useMemo(() => buildMonth(anchor, language), [anchor, language]);
  const byId = useMemo(() => new Map(records.map((record) => [record.id, record])), [records]);

  const inMonth = month.weeks
    .flat()
    .filter((cell) => cell.inMonth)
    .reduce((total, cell) => total + (byDay.get(cell.iso)?.length ?? 0), 0);

  const dayEvents = byDay.get(selected) ?? [];
  const showingToday = month.weeks.flat().some((cell) => cell.iso === today && cell.inMonth);

  const go = (delta: number) => setAnchor(shiftMonth(anchor, delta, language));

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View className="flex-row items-center justify-between px-5 pb-3 pt-4">
        <View className="flex-1">
          <Text variant="title">{monthLabel(anchor, language)}</Text>
          <Text variant="footnote" tone="secondary" className="mt-0.5">
            {inMonth
              ? t('calendar.savedThisMonth', { count: inMonth })
              : t('calendar.noneThisMonth')}
          </Text>
        </View>

        <View className="flex-row items-center gap-1">
          {showingToday ? null : (
            <Touchable
              onPress={() => {
                setAnchor(todayEpochDay());
                setSelected(today);
              }}
              haptic={false}
              className="h-9 justify-center rounded-pill bg-accent-soft px-3 dark:bg-accent-dark">
              <Text variant="footnote" tone="accent" className="font-medium">
                {t('calendar.today')}
              </Text>
            </Touchable>
          )}
          <Arrow
            name={isRTL ? 'chevron-forward' : 'chevron-back'}
            label={t('calendar.previousMonth')}
            color={theme.textSecondary}
            onPress={() => go(-1)}
          />
          <Arrow
            name={isRTL ? 'chevron-back' : 'chevron-forward'}
            label={t('calendar.nextMonth')}
            color={theme.textSecondary}
            onPress={() => go(1)}
          />
        </View>
      </View>

      <MonthGrid
        month={month}
        byDay={byDay}
        selected={selected}
        today={today}
        onSelect={setSelected}
      />

      {byDay.size === 0 ? (
        <EmptyState title={t('calendar.emptyTitle')} body={t('calendar.emptyBody')} />
      ) : (
        <>
          <SectionHeader
            title={dayLabel(selected, language)}
            action={
              dayEvents.length ? (
                <Text variant="footnote" tone="tertiary">
                  {localizeNumber(dayEvents.length, language)}
                </Text>
              ) : null
            }
          />
          {dayEvents.length ? (
            dayEvents.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                record={byId.get(event.recordId)}
                onPress={() => router.push(`/screenshot/${event.recordId}`)}
              />
            ))
          ) : (
            <Text variant="callout" tone="tertiary" className="px-5">
              {t('calendar.nothingOnDay')}
            </Text>
          )}
        </>
      )}
    </Screen>
  );
}

function Arrow({
  name,
  label,
  color,
  onPress,
}: {
  name: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  color: string;
  onPress: () => void;
}) {
  return (
    <Touchable
      onPress={onPress}
      haptic={false}
      accessibilityLabel={label}
      className="h-9 w-9 items-center justify-center rounded-full">
      <Ionicons name={name} size={20} color={color} />
    </Touchable>
  );
}

/** One saved moment, under the day it belongs to. */
function EventRow({
  event,
  record,
  onPress,
}: {
  event: CalendarEvent;
  record?: ScreenshotRecord;
  onPress: () => void;
}) {
  const { t, language } = useTranslation();

  const detail = [
    record?.category ? t(`categories.${record.category}`) : null,
    record?.summary,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Touchable onPress={onPress} className="flex-row items-center gap-4 px-5 py-3">
      {record ? <ScreenshotThumb record={record} /> : null}
      <View className="flex-1">
        <Text variant="body" numberOfLines={1} className="font-medium">
          {chipText(event, t)}
        </Text>
        {detail ? (
          <Text variant="footnote" tone="secondary" numberOfLines={1} className="mt-0.5">
            {detail}
          </Text>
        ) : null}
      </View>
      <Text variant="footnote" tone={event.at === undefined ? 'tertiary' : 'accent'}>
        {event.at === undefined
          ? t('calendar.allDay')
          : formatClock(new Date(event.at), language)}
      </Text>
    </Touchable>
  );
}
