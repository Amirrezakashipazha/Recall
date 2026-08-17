import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as MediaLibrary from 'expo-media-library';

import { log } from '@/services/logger';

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

/**
 * Longest edge sent for analysis.
 *
 * 1568px keeps a full-screen phone screenshot legible while staying in the
 * cheaper image-token tier. Raising this to 2576 (the model's high-resolution
 * maximum) noticeably helps dense text at roughly 3x the image tokens.
 */
const MAX_EDGE = 1568;
const JPEG_QUALITY = 0.8;

/**
 * Turns a platform asset reference into something readable.
 *
 * `ph://` (iOS) and `content://` (Android) URIs are opaque handles, so ask
 * `expo-media-library` for the backing file before touching bytes.
 */
export async function resolveLocalUri(assetId: string, fallbackUri: string): Promise<string> {
  if (fallbackUri.startsWith('file://')) return fallbackUri;

  try {
    const info = await MediaLibrary.getAssetInfoAsync(assetId);
    if (info?.localUri) return info.localUri;
    if (info?.uri) return info.uri;
  } catch (error) {
    log.warn('image', `could not resolve asset ${assetId}`, error);
  }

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
