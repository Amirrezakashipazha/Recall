/**
 * ONNX Runtime wrapper for the DateNER model (assets/models/ner.onnx).
 * Diagnostic only: the resolver does not depend on its output, so any failure
 * here degrades to "no entities" instead of failing the analysis.
 */
import { Asset } from 'expo-asset';
import { InferenceSession, Tensor } from 'onnxruntime-react-native';

import { log } from '@/services/logger';

import { argmaxTags, encode, EntitySpan, MAX_LEN, spans } from './ner';

let session: Promise<InferenceSession | null> | null = null;

function load(): Promise<InferenceSession | null> {
  session ??= (async () => {
    try {
      const asset = Asset.fromModule(require('../../../assets/models/ner.onnx'));
      await asset.downloadAsync();
      const path = asset.localUri ?? asset.uri;
      return await InferenceSession.create(path.replace(/^file:\/\//, ''));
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
  const out = await model.run({ ids: new Tensor('int64', padded, [1, MAX_LEN]) });
  const logits = out.logits.data as Float32Array;
  return spans(text, argmaxTags(logits, ids.length));
}
