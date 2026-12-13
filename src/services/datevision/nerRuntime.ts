/**
 * ONNX Runtime wrapper for the DateNER model (assets/models/ner.onnx).
 * Diagnostic only: the resolver does not depend on its output, so any failure
 * here degrades to "no entities" instead of failing the analysis.
 */
import { isRunningInExpoGo } from 'expo';
import { Asset } from 'expo-asset';
import type { InferenceSession } from 'onnxruntime-react-native';

import { log } from '@/services/logger';

import { argmaxTags, encode, EntitySpan, MAX_LEN, spans } from './ner';

/** Expo Go has no ONNX native code, and loading the package there crashes the app. */
function runtime(): typeof import('onnxruntime-react-native') {
  return require('onnxruntime-react-native');
}

let session: Promise<InferenceSession | null> | null = null;

function load(): Promise<InferenceSession | null> {
  session ??= (async () => {
    if (isRunningInExpoGo()) return null;
    try {
      const asset = Asset.fromModule(require('../../../assets/models/ner.onnx'));
      await asset.downloadAsync();
      const path = asset.localUri ?? asset.uri;
      return await runtime().InferenceSession.create(path.replace(/^file:\/\//, ''));
    } catch (error) {
      log.warn('ai', `datevision NER unavailable: ${String(error)}`);
      return null;
    }
  })();
  return session;
}

export async function nerEntities(text: string): Promise<EntitySpan[]> {
  const model = await load();
  if (!model) return [];
  const ids = encode(text);
  if (!ids.length) return [];
  const padded = new BigInt64Array(MAX_LEN);
  ids.forEach((id, i) => (padded[i] = BigInt(id)));
  const out = await model.run({ ids: new (runtime().Tensor)('int64', padded, [1, MAX_LEN]) });
  const logits = out.logits.data as Float32Array;
  return spans(text, argmaxTags(logits, ids.length));
}
