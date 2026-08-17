import { View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useEffect } from 'react';

import { Text } from '@/components/ui/text';
import type { ScreenshotMonitorStatus } from '@/types';

const COPY: Record<ScreenshotMonitorStatus, { label: string; tone: 'live' | 'warn' | 'tertiary' }> =
  {
    active: { label: 'Active', tone: 'live' },
    paused: { label: 'Paused', tone: 'tertiary' },
    permission_required: { label: 'Needs photo access', tone: 'warn' },
    background_restricted: { label: 'Limited in background', tone: 'warn' },
  };

const DOT_COLOR: Record<ScreenshotMonitorStatus, string> = {
  active: 'bg-live',
  paused: 'bg-ink-faint',
  permission_required: 'bg-warn',
  background_restricted: 'bg-warn',
};

/** The "● Active" line on Home — Recall's only status indicator. */
export function StatusPill({ status }: { status: ScreenshotMonitorStatus }) {
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (status !== 'active') {
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(
      withSequence(withTiming(0.45, { duration: 1100 }), withTiming(1, { duration: 1100 })),
      -1,
      false
    );
  }, [pulse, status]);

  const dotStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const { label, tone } = COPY[status];

  return (
    <View className="flex-row items-center gap-2">
      <Animated.View style={dotStyle} className={`h-2 w-2 rounded-full ${DOT_COLOR[status]}`} />
      <Text variant="callout" tone={tone}>
        {label}
      </Text>
    </View>
  );
}
