import type { PrivacyResult, SensitiveKind } from '@/types';

export interface PrivacyScanInput {
  assetId: string;
  fileName?: string | null;
  albumName?: string | null;
  localUri?: string | null;
  width?: number | null;
  height?: number | null;
  /**
   * Text read from the screenshot **on device**, when a local extractor is
   * available. This is the only signal that can catch a password or an OTP,
   * so everything else below is a weaker fallback.
   */
  extractedText?: string | null;
}

export interface PrivacyScanner {
  readonly name: string;
  scan(input: PrivacyScanInput): Promise<PrivacyResult>;
}

/**
 * Reads text out of an image without leaving the device.
 *
 * Deliberately left unimplemented: the real version is a native module wrapping
 * ML Kit Text Recognition (Android) and the Vision framework (iOS). Until one is
 * plugged in, {@link heuristicPrivacyScanner} works from metadata only — which
 * is why the scanner reports `unknown` rather than `safe` for anything it cannot
 * actually inspect.
 */
export interface LocalTextExtractor {
  readonly isAvailable: boolean;
  extract(localUri: string): Promise<string | null>;
}

export const nullTextExtractor: LocalTextExtractor = {
  isAvailable: false,
  async extract() {
    return null;
  },
};

interface Rule {
  kind: SensitiveKind;
  /** Matched against extracted text. */
  text?: RegExp;
  /** Matched against file name / album name. */
  metadata?: RegExp;
  weight: number;
}

const RULES: Rule[] = [
  {
    kind: 'seed_phrase',
    // 12/24-word recovery phrases, and the words that always surround them.
    text: /\b(seed phrase|recovery phrase|mnemonic|secret recovery)\b/i,
    metadata: /(seed|mnemonic|recovery[-_ ]?phrase)/i,
    weight: 1,
  },
  {
    kind: 'private_key',
    text: /(-----BEGIN [A-Z ]*PRIVATE KEY-----|\bprivate key\b|\bsecret key\b|\bapi[ _-]?key\b)/i,
    metadata: /(private[-_ ]?key|api[-_ ]?key|\.pem\b)/i,
    weight: 1,
  },
  {
    kind: 'otp',
    text: /\b(one[- ]?time (code|password)|verification code|otp|2fa|two[- ]factor|authenticator)\b/i,
    metadata: /(otp|2fa|authenticator|verification[-_ ]?code)/i,
    weight: 0.95,
  },
  {
    kind: 'recovery_codes',
    text: /\b(backup codes?|recovery codes?)\b/i,
    metadata: /(backup[-_ ]?codes?|recovery[-_ ]?codes?)/i,
    weight: 0.95,
  },
  {
    kind: 'password',
    text: /\b(password|passcode|passphrase)\b\s*[:=]|\bmaster password\b/i,
    metadata: /(password|passcode|keychain|1password|bitwarden|lastpass)/i,
    weight: 0.9,
  },
  {
    kind: 'card',
    // 13-19 digits in card-like grouping, or an explicit CVV/expiry label.
    text: /(\b(?:\d[ -]?){13,19}\b|\bcvv\b|\bcvc\b|\bsecurity code\b|\bexp(?:iry|iration)? date\b)/i,
    metadata: /(credit[-_ ]?card|debit[-_ ]?card|card[-_ ]?details)/i,
    weight: 0.85,
  },
  {
    kind: 'banking',
    text: /\b(iban|sort code|routing number|account number|swift|bic)\b/i,
    metadata: /(bank|iban|statement|payslip|routing)/i,
    weight: 0.8,
  },
  {
    kind: 'identity_document',
    text: /\b(passport (no|number)|driver'?s licen[cs]e|national id|social security|ssn)\b/i,
    metadata: /(passport|licen[cs]e|national[-_ ]?id|ssn)/i,
    weight: 0.85,
  },
  {
    kind: 'medical',
    text: /\b(diagnosis|prescription|lab results?|patient id|medical record)\b/i,
    metadata: /(medical|prescription|lab[-_ ]?result|health[-_ ]?record)/i,
    weight: 0.75,
  },
];

/**
 * Lightweight, entirely local pre-check that runs before a screenshot is
 * allowed anywhere near a cloud model.
 *
 * Its accuracy is bounded by what it can see. With a {@link LocalTextExtractor}
 * wired in it reads the screenshot's own text; without one it can only judge the
 * file name and album, so it returns `unknown` instead of claiming `safe`.
 */
class HeuristicPrivacyScanner implements PrivacyScanner {
  readonly name = 'heuristic-v1';

  constructor(private readonly extractor: LocalTextExtractor = nullTextExtractor) {}

  async scan(input: PrivacyScanInput): Promise<PrivacyResult> {
    const metadataBlob = [input.fileName, input.albumName].filter(Boolean).join(' ');

    let text = input.extractedText ?? null;
    if (!text && this.extractor.isAvailable && input.localUri) {
      text = await this.extractor.extract(input.localUri).catch(() => null);
    }

    const kinds: SensitiveKind[] = [];
    let score = 0;

    for (const rule of RULES) {
      const textHit = Boolean(text && rule.text?.test(text));
      const metadataHit = Boolean(metadataBlob && rule.metadata?.test(metadataBlob));
      if (!textHit && !metadataHit) continue;

      kinds.push(rule.kind);
      // A metadata-only hit is a much weaker signal than reading the words.
      score = Math.max(score, textHit ? rule.weight : rule.weight * 0.6);
    }

    if (kinds.length) {
      return {
        verdict: 'sensitive',
        score,
        kinds,
        reason: text
          ? `Recognised ${kinds.join(', ')} in this screenshot.`
          : `The file name suggests ${kinds.join(', ')}.`,
      };
    }

    if (!text) {
      return {
        verdict: 'unknown',
        score: 0,
        kinds: [],
        reason: 'No on-device text recognition available to inspect this screenshot.',
      };
    }

    return { verdict: 'safe', score: 0, kinds: [] };
  }
}

export function createPrivacyScanner(extractor?: LocalTextExtractor): PrivacyScanner {
  return new HeuristicPrivacyScanner(extractor);
}

export const heuristicPrivacyScanner = createPrivacyScanner();
