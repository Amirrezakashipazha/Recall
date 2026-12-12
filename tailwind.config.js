/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Neutral, near-monochrome surface system. Light values are the base
        // token; the matching dark value is applied with `dark:` variants.
        ink: {
          DEFAULT: '#0B0B0F',
          soft: '#3F3F46',
          muted: '#71717A',
          faint: '#A1A1AA',
        },
        paper: {
          DEFAULT: '#FFFFFF',
          sunken: '#F6F6F7',
          raised: '#FFFFFF',
        },
        night: {
          DEFAULT: '#09090B',
          sunken: '#0D0D10',
          raised: '#141418',
        },
        hairline: {
          DEFAULT: '#E7E7EA',
          dark: '#212126',
        },
        accent: {
          DEFAULT: '#6950E5',
          light: '#8974FF',
          soft: '#EFECFD',
          dark: '#1C1736',
        },
        live: '#22C55E',
        warn: '#F59E0B',
      },
      fontSize: {
        display: ['34px', { lineHeight: '40px', letterSpacing: '-0.8px' }],
        title: ['26px', { lineHeight: '32px', letterSpacing: '-0.5px' }],
        headline: ['19px', { lineHeight: '25px', letterSpacing: '-0.3px' }],
        body: ['16px', { lineHeight: '22px', letterSpacing: '-0.1px' }],
        callout: ['15px', { lineHeight: '20px' }],
        footnote: ['13px', { lineHeight: '18px' }],
        caption: ['11px', { lineHeight: '15px', letterSpacing: '0.3px' }],
      },
      borderRadius: {
        card: '18px',
        tile: '14px',
        pill: '999px',
      },
    },
  },
  plugins: [],
};
