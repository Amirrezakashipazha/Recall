import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export interface PreparedImage {
  /** Local `file://` URI of the compressed copy. */
  uri: string;
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  /** SHA-256 of the compressed bytes — the duplicate-protection fingerprint. */
  contentHash: string;
}

const MAX_EDGE = 1568;
const JPEG_QUALITY = 0.8;

/**
 * `ph://` and `content://` asset ids only exist on iOS/Android — screenshots
 * are never detected on web in the first place, so there is nothing here that
 * needs resolving through `expo-media-library` (which has no web build for
 * this app's API surface — see mediaPermissions.web.ts).
 */
export async function resolveLocalUri(_assetId: string, fallbackUri: string): Promise<string> {
  return fallbackUri;
}

/**
 * Downscales, compresses and fingerprints a screenshot ready for analysis.
 *
 * The compressed copy — not the original — is what leaves the device, which
 * keeps uploads small and gives a stable hash for duplicate detection.
 */
export async function prepareForAnalysis(sourceUri: string): Promise<PreparedImage> {
  const context = ImageManipulator.manipulate(sourceUri);
  const rendered = await context.renderAsync();

  const longestEdge = Math.max(rendered.width, rendered.height);
  if (longestEdge > MAX_EDGE) {
    const scale = MAX_EDGE / longestEdge;
    context.resize({
      width: Math.round(rendered.width * scale),
      height: Math.round(rendered.height * scale),
    });
  }

  const resized = longestEdge > MAX_EDGE ? await context.renderAsync() : rendered;
  const saved = await resized.saveAsync({
    format: SaveFormat.JPEG,
    compress: JPEG_QUALITY,
    base64: true,
  });

  if (!saved.base64) {
    throw new Error('Image manipulation returned no base64 payload');
  }

  const contentHash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    saved.base64
  );

  return {
    uri: saved.uri,
    base64: saved.base64,
    mimeType: 'image/jpeg',
    width: saved.width,
    height: saved.height,
    contentHash,
  };
}
