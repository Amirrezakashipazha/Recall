import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';

import { useTheme } from '@/hooks/use-theme';
import { useLibraryStore } from '@/store/libraryStore';

const DELETE_COLOR = '#DC2626';

/** Swiping a screenshot to the right deletes it; the toast offers an undo. */
export function SwipeActions({
  recordId,
  children,
  containerStyle,
  opaque = true,
}: {
  recordId: string;
  children: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  /** `false` when the child already paints its own background. */
  opaque?: boolean;
}) {
  const theme = useTheme();
  const hidden = useLibraryStore((state) => state.hiddenIds.includes(recordId));
  const requestDelete = useLibraryStore((state) => state.requestDelete);

  if (hidden) return null;

  return (
    <ReanimatedSwipeable
      leftThreshold={80}
      overshootLeft={false}
      containerStyle={containerStyle}
      // The red panel sits behind the content, which has to hide it until swiped.
      childrenContainerStyle={opaque ? { backgroundColor: theme.background } : undefined}
      renderLeftActions={() => (
        <View
          style={{ width: 96, alignItems: 'center', justifyContent: 'center', backgroundColor: DELETE_COLOR }}>
          <Ionicons name="trash-outline" size={24} color="#FFFFFF" />
        </View>
      )}
      onSwipeableWillOpen={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        requestDelete(recordId);
      }}>
      {children}
    </ReanimatedSwipeable>
  );
}
