import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';

import { ScreenshotRow } from '@/components/screenshot-row';
import { EmptyState, Screen, SectionHeader } from '@/components/ui/layout';
import { Touchable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { CollectionOrder } from '@/constants/theme';
import { useTranslation } from '@/hooks/use-i18n';
import { useTheme } from '@/hooks/use-theme';
import { useLibraryStore } from '@/store/libraryStore';
import type { ScreenshotRecord } from '@/types';

export default function SearchScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { t } = useTranslation();

  const search = useLibraryStore((state) => state.search);
  const counts = useLibraryStore((state) => state.countsByCategory);

  const lastRefreshedAt = useLibraryStore((state) => state.lastRefreshedAt);

  const [term, setTerm] = useState('');
  const [results, setResults] = useState<ScreenshotRecord[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const trimmed = term.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }

    setSearching(true);
    // Debounced so a fast typist does not run a query per keystroke.
    const handle = setTimeout(async () => {
      setResults(await search(trimmed));
      setSearching(false);
    }, 180);

    return () => clearTimeout(handle);
  }, [lastRefreshedAt, search, term]);

  const suggestions = CollectionOrder.filter((category) => (counts[category] ?? 0) > 0).slice(0, 6);

  return (
    <Screen>
      <View className="px-5 pb-2 pt-4">
        <Text variant="title">{t('search.title')}</Text>
        <View className="mt-4 rounded-tile border border-hairline bg-paper-sunken px-4 dark:border-hairline-dark dark:bg-night-sunken">
          <TextInput
            value={term}
            onChangeText={setTerm}
            placeholder={t('search.placeholder')}
            placeholderTextColor={theme.textTertiary}
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            style={{ height: 46, fontSize: 16, color: theme.text }}
          />
        </View>
      </View>

      {term.trim() ? (
        results.length ? (
          <>
            <SectionHeader title={t('search.resultCount', { count: results.length })} />
            {results.map((record) => (
              <ScreenshotRow
                key={record.id}
                record={record}
                onPress={() => router.push(`/screenshot/${record.id}`)}
              />
            ))}
          </>
        ) : (
          <EmptyState
            title={searching ? t('search.searching') : t('search.noMatches')}
            body={t('search.noMatchesBody')}
          />
        )
      ) : (
        <>
          <SectionHeader title={t('search.jumpTo')} />
          <View className="flex-row flex-wrap gap-2 px-5">
            {suggestions.map((category) => (
              <Touchable
                key={category}
                onPress={() => router.push(`/collection/${category}`)}
                className="rounded-pill bg-accent-soft px-4 py-2 dark:bg-accent-dark">
                <Text variant="footnote" tone="accent">{t(`categories.${category}`)}</Text>
              </Touchable>
            ))}
          </View>
        </>
      )}
    </Screen>
  );
}
