import { Alert } from 'react-native';

import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { useLibraryStore } from '@/store/libraryStore';

/**
 * Removes a whole list from Recall after a confirmation that states how many.
 * The photo library is never touched.
 */
export function DeleteAllButton({
  getIds,
  onDeleted,
}: {
  getIds: () => Promise<string[]> | string[];
  onDeleted?: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const removeMany = useLibraryStore((state) => state.removeMany);

  const onPress = async () => {
    const ids = await getIds();
    if (!ids.length) return;

    Alert.alert(t('deleteAll.title', { count: ids.length }), t('deleteAll.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('deleteAll.action'),
        style: 'destructive',
        onPress: async () => {
          await removeMany(ids);
          await onDeleted?.();
        },
      },
    ]);
  };

  return (
    <Touchable onPress={() => void onPress()} haptic={false}>
      <Text variant="footnote" className="font-medium text-red-600 dark:text-red-500">
        {t('deleteAll.action')}
      </Text>
    </Touchable>
  );
}
