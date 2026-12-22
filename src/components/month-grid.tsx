import { View } from 'react-native';

import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import type { CalendarEvent } from '@/services/calendar/events';
import { dayNumber, weekdayLabels, type MonthCell, type MonthModel } from '@/services/calendar/month';

/** Beyond this a cell says how many are left rather than showing them. */
const MAX_CHIPS = 3;

/**
 * A month at a glance.
 *
 * Every saved moment is written into the day it falls on, so the shape of a
 * busy week is visible before a single word is read. Colour still carries no
 * meaning — a filled chip is an appointment with a time, an outlined one a day
 * with nothing more precise than itself.
 */
export function MonthGrid({
  month,
  byDay,
  selected,
  today,
  onSelect,
}: {
  month: MonthModel;
  byDay: Map<string, CalendarEvent[]>;
  selected: string;
  /** ISO day of today, so it keeps its mark in every month. */
  today: string;
  onSelect: (iso: string) => void;
}) {
  const { language } = useTranslation();
  const headings = weekdayLabels(language);

  return (
    <View className="px-2">
      <View className="flex-row pb-1">
        {headings.map((heading, index) => (
          <View key={index} className="flex-1 items-center py-1">
            <Text variant="caption" tone="tertiary">
              {heading}
            </Text>
          </View>
        ))}
      </View>

      {month.weeks.map((week) => (
        <View
          key={week[0].iso}
          className="flex-row border-t border-hairline dark:border-hairline-dark">
          {week.map((cell) => (
            <Day
              key={cell.iso}
              cell={cell}
              events={byDay.get(cell.iso) ?? []}
              selected={cell.iso === selected}
              today={cell.iso === today}
              onSelect={onSelect}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function Day({
  cell,
  events,
  selected,
  today,
  onSelect,
}: {
  cell: MonthCell;
  events: CalendarEvent[];
  selected: boolean;
  today: boolean;
  onSelect: (iso: string) => void;
}) {
  const { t, language } = useTranslation();
  const shown = events.slice(0, MAX_CHIPS);
  const hidden = events.length - shown.length;

  return (
    <Touchable
      onPress={() => onSelect(cell.iso)}
      haptic={false}
      accessibilityRole="button"
      className={`min-h-[88px] flex-1 rounded-lg px-[2px] pb-1 pt-1 ${
        selected ? 'bg-accent-soft dark:bg-accent-dark' : ''
      }`}>
      <View className="items-center">
        <View
          className={`h-[22px] w-[22px] items-center justify-center rounded-full ${
            today ? 'bg-accent' : ''
          }`}>
          <Text
            variant="footnote"
            tone={today ? 'primary' : cell.inMonth ? 'primary' : 'tertiary'}
            className={today ? 'font-semibold text-white dark:text-white' : ''}>
            {dayNumber(cell, language)}
          </Text>
        </View>
      </View>

      {shown.map((event) => (
        <Chip key={event.id} text={chipText(event, t)} timed={event.at !== undefined} />
      ))}

      {hidden > 0 ? (
        <Text variant="caption" tone="tertiary" className="mt-[2px] px-1">
          {t('calendar.more', { count: hidden })}
        </Text>
      ) : null}
    </Touchable>
  );
}

/**
 * The grid is the one place type goes below `caption`: a chip has a seventh of
 * the screen to work with, and a readable fragment beats a truncated word.
 */
const CHIP_TEXT = { fontSize: 10, lineHeight: 12 };

function Chip({ text, timed }: { text: string; timed: boolean }) {
  return (
    <View
      className={`mt-[2px] h-[15px] justify-center rounded-[4px] px-1 ${
        timed ? 'bg-accent' : 'bg-accent-soft dark:bg-accent-dark'
      }`}>
      <Text
        variant="footnote"
        numberOfLines={1}
        style={CHIP_TEXT}
        className={timed ? 'text-white dark:text-white' : 'text-accent dark:text-accent-light'}>
        {text}
      </Text>
    </View>
  );
}

/** A chip is three words wide at most, so it falls back to the collection name. */
export function chipText(event: CalendarEvent, t: ReturnType<typeof useTranslation>['t']): string {
  if (event.label) return event.label;
  return event.category ? t(`categories.${event.category}`) : t('calendar.untitled');
}
