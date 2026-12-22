import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { Platform, type ColorValue } from 'react-native';

import { useTranslation } from '@/hooks/use-i18n';
import { useTheme } from '@/hooks/use-theme';
import { useLibraryStore } from '@/store/libraryStore';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * Recall's bottom navigation.
 *
 * There is deliberately no "Add" tab: adding a screenshot is not something the
 * user does in this app.
 */
export default function TabsLayout() {
  const theme = useTheme();
  const { t } = useTranslation();
  const attentionCount = useLibraryStore((state) => state.attention.length);

  const icon =
    (name: IconName, filled: IconName) =>
    ({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) => (
      <Ionicons name={focused ? filled : name} size={size} color={color} />
    );

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.textTertiary,
        tabBarStyle: {
          backgroundColor: theme.background,
          borderTopColor: theme.hairline,
          borderTopWidth: Platform.OS === 'ios' ? 0.5 : 1,
          elevation: 0,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '500' },
        tabBarBadgeStyle: { backgroundColor: theme.accent, fontSize: 11 },
      }}>
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.home'), tabBarIcon: icon('home-outline', 'home') }}
      />
      <Tabs.Screen
        name="library"
        // Reached from "See all" on Home, so it has no tab of its own.
        options={{ href: null }}
      />
      <Tabs.Screen
        name="calendar"
        options={{ title: t('tabs.calendar'), tabBarIcon: icon('calendar-outline', 'calendar') }}
      />
      <Tabs.Screen
        name="inbox"
        options={{
          title: t('tabs.inbox'),
          tabBarIcon: icon('file-tray-outline', 'file-tray'),
          tabBarBadge: attentionCount > 0 ? attentionCount : undefined,
        }}
      />
      <Tabs.Screen
        name="search"
        // Reached from the search button on Home.
        options={{ href: null }}
      />
      <Tabs.Screen
        name="plans"
        options={{ title: t('tabs.plans'), tabBarIcon: icon('pricetag-outline', 'pricetag') }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: t('tabs.settings'), tabBarIcon: icon('options-outline', 'options') }}
      />
    </Tabs>
  );
}
