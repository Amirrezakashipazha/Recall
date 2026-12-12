import { Text as RNText, type TextProps as RNTextProps } from 'react-native';

export type TextVariant =
  | 'display'
  | 'title'
  | 'headline'
  | 'body'
  | 'callout'
  | 'footnote'
  | 'caption';

export type TextTone = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'live' | 'warn';

const VARIANTS: Record<TextVariant, string> = {
  display: 'text-display font-semibold',
  title: 'text-title font-semibold',
  headline: 'text-headline font-semibold',
  body: 'text-body',
  callout: 'text-callout',
  footnote: 'text-footnote',
  caption: 'text-caption font-medium uppercase',
};

const TONES: Record<TextTone, string> = {
  primary: 'text-ink dark:text-[#FAFAFA]',
  secondary: 'text-ink-muted dark:text-[#A1A1AA]',
  tertiary: 'text-ink-faint dark:text-[#71717A]',
  accent: 'text-accent dark:text-accent-light',
  live: 'text-live',
  warn: 'text-warn',
};

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  tone?: TextTone;
  className?: string;
}

/**
 * The only text component in the app.
 *
 * Restricting type to seven sizes and six tones is what keeps the interface
 * looking like one product rather than a dashboard.
 */
export function Text({
  variant = 'body',
  tone = 'primary',
  className = '',
  ...rest
}: TextProps) {
  return <RNText className={`${VARIANTS[variant]} ${TONES[tone]} ${className}`} {...rest} />;
}
