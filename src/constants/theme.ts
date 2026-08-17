import { Platform } from 'react-native';

/**
 * Recall's palette is deliberately narrow: two neutral surfaces, three text
 * weights, one hairline and a single accent. Categories are told apart by
 * typography and position, never by colour.
 *
 * These values mirror `tailwind.config.js` — the tokens here are for the places
 * React Native needs a real colour (navigation themes, status bar, native
 * pickers) rather than a class name.
 */
export const Colors = {
  light: {
    background: '#FFFFFF',
    sunken: '#F6F6F7',
    raised: '#FFFFFF',
    hairline: '#E7E7EA',
    text: '#0B0B0F',
    textSecondary: '#71717A',
    textTertiary: '#A1A1AA',
    accent: '#0A84FF',
    live: '#16A34A',
    warn: '#D97706',
  },
  dark: {
    background: '#09090B',
    sunken: '#0D0D10',
    raised: '#141418',
    hairline: '#212126',
    text: '#FAFAFA',
    textSecondary: '#A1A1AA',
    textTertiary: '#71717A',
    accent: '#409CFF',
    live: '#22C55E',
    warn: '#F59E0B',
  },
};

export type ThemeName = keyof typeof Colors;
export type ThemeColors = (typeof Colors)['light'];

export const Fonts = Platform.select({
  ios: { sans: 'system-ui', rounded: 'ui-rounded', mono: 'ui-monospace' },
  default: { sans: 'normal', rounded: 'normal', mono: 'monospace' },
  web: { sans: 'var(--font-display)', rounded: 'var(--font-rounded)', mono: 'var(--font-mono)' },
});

/** Human labels for the smart collections. */
export const CategoryLabels: Record<string, string> = {
  shopping: 'Shopping',
  places: 'Places',
  food: 'Food',
  events: 'Events',
  travel: 'Travel',
  messages: 'Messages',
  tasks: 'Tasks',
  ideas: 'Ideas',
  reading: 'Read Later',
  entertainment: 'Watch',
  receipts: 'Receipts',
  other: 'Everything else',
};

/** Order collections appear in on Home and Library. */
export const CollectionOrder = [
  'shopping',
  'places',
  'events',
  'reading',
  'messages',
  'ideas',
  'travel',
  'food',
  'tasks',
  'entertainment',
  'receipts',
  'other',
] as const;
