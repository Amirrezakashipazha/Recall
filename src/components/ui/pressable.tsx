import * as Haptics from 'expo-haptics';
import { Pressable, type PressableProps } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface TouchableProps extends Omit<PressableProps, 'style'> {
  className?: string;
  /** `false` for destructive or noisy rows where a tap should feel neutral. */
  haptic?: boolean;
}

/**
 * Every tappable surface in Recall.
 *
 * The press treatment is a 2% scale and a short fade — enough to feel native,
 * far short of a bounce.
 */
export function Touchable({
  className = '',
  haptic = true,
  onPressIn,
  onPressOut,
  onPress,
  ...rest
}: TouchableProps) {
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - pressed.value * 0.02 }],
    opacity: 1 - pressed.value * 0.25,
  }));

  return (
    <AnimatedPressable
      className={className}
      style={animatedStyle}
      onPressIn={(event) => {
        pressed.value = withTiming(1, { duration: 90 });
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        pressed.value = withTiming(0, { duration: 160 });
        onPressOut?.(event);
      }}
      onPress={(event) => {
        if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress?.(event);
      }}
      {...rest}
    />
  );
}
