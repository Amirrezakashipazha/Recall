import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTranslation } from '@/hooks/use-i18n';
import { useLibraryStore } from '@/store/libraryStore';

const DURATION_MS = 5000;

/** "Deleted — Undo", with the time left drawn as a ring around the close button. */
export function UndoToast() {
  const pending = useLibraryStore((state) => state.pendingDelete);
  // Keyed so that each delete starts its own five seconds.
  return pending ? <Toast key={pending} /> : null;
}

function Toast() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const undoDelete = useLibraryStore((state) => state.undoDelete);
  const commitDelete = useLibraryStore((state) => state.commitDelete);
  const [remaining, setRemaining] = useState(1);

  useEffect(() => {
    const end = Date.now() + DURATION_MS;
    const timer = setInterval(() => {
      const left = Math.max(0, (end - Date.now()) / DURATION_MS);
      setRemaining(left);
      if (left === 0) {
        clearInterval(timer);
        void commitDelete();
      }
    }, 50);
    return () => clearInterval(timer);
  }, [commitDelete]);

  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: insets.bottom + 72,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderRadius: 14,
        backgroundColor: '#27272F',
      }}>
      <Text style={{ flex: 1, color: '#FFFFFF', fontSize: 15 }}>{t('undoDelete.message')}</Text>
      <Pressable accessibilityRole="button" onPress={undoDelete} hitSlop={12}>
        <Text style={{ color: '#A996FF', fontSize: 15, fontWeight: '600' }}>{t('undoDelete.action')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => void commitDelete()} hitSlop={10}>
        <CountdownRing remaining={remaining} />
      </Pressable>
    </View>
  );
}

const SIZE = 32;
const DOT = 3;
const SEGMENTS = 48;

/** Built from short segments so it needs no SVG library. */
function CountdownRing({ remaining }: { remaining: number }) {
  return (
    <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}>
      {Array.from({ length: SEGMENTS }, (_, index) => (
        <View
          key={index}
          style={{
            position: 'absolute',
            width: DOT,
            height: DOT,
            borderRadius: DOT / 2,
            backgroundColor: index < remaining * SEGMENTS ? '#8974FF' : 'transparent',
            transform: [
              { rotate: `${(index * 360) / SEGMENTS}deg` },
              { translateY: -(SIZE - DOT) / 2 },
            ],
          }}
        />
      ))}
      <Ionicons name="close" size={16} color="#FFFFFF" />
    </View>
  );
}
