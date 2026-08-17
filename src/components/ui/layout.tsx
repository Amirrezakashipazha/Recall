import type { ReactNode } from 'react';
import { ScrollView, View, type ScrollViewProps, type ViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Touchable } from './pressable';
import { Text } from './text';

export function Screen({
  children,
  scroll = true,
  refreshControl,
  className = '',
}: {
  children: ReactNode;
  scroll?: boolean;
  refreshControl?: ScrollViewProps['refreshControl'];
  className?: string;
}) {
  const insets = useSafeAreaInsets();

  if (!scroll) {
    return (
      <View
        className={`flex-1 bg-paper dark:bg-night ${className}`}
        style={{ paddingTop: insets.top }}>
        {children}
      </View>
    );
  }

  return (
    <ScrollView
      className={`flex-1 bg-paper dark:bg-night ${className}`}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 96 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={refreshControl}
      showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

export function Card({ className = '', ...rest }: ViewProps & { className?: string }) {
  return (
    <View
      className={`rounded-card border border-hairline bg-paper-raised dark:border-hairline-dark dark:bg-night-raised ${className}`}
      {...rest}
    />
  );
}

export function Separator({ className = '' }: { className?: string }) {
  return <View className={`h-px bg-hairline dark:bg-hairline-dark ${className}`} />;
}

export function SectionHeader({
  title,
  action,
  className = '',
}: {
  title: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <View className={`flex-row items-center justify-between px-5 pb-3 pt-7 ${className}`}>
      <Text variant="caption" tone="tertiary">
        {title}
      </Text>
      {action}
    </View>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <View className="items-center px-10 py-16">
      <Text variant="headline" className="text-center">
        {title}
      </Text>
      <Text variant="callout" tone="secondary" className="mt-2 text-center">
        {body}
      </Text>
      {action ? <View className="mt-6">{action}</View> : null}
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  className = '',
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'quiet';
  className?: string;
}) {
  const surface =
    variant === 'primary'
      ? 'bg-ink dark:bg-white'
      : variant === 'secondary'
        ? 'border border-hairline dark:border-hairline-dark'
        : '';

  const tone: 'primary' | 'accent' = variant === 'quiet' ? 'accent' : 'primary';

  return (
    <Touchable
      onPress={onPress}
      className={`h-12 items-center justify-center rounded-pill px-6 ${surface} ${className}`}>
      <Text
        variant="callout"
        tone={variant === 'primary' ? 'primary' : tone}
        className={variant === 'primary' ? 'font-semibold text-white dark:text-ink' : 'font-medium'}>
        {label}
      </Text>
    </Touchable>
  );
}
