/**
 * Port of datevision_v3/model.py's tokenizer and span decoder. The network
 * itself runs through ONNX Runtime (see nerRuntime.ts); this module turns
 * text into model input and per-character tags back into entity spans.
 */

/** Fixed character vocabulary: 0 = padding, 1 = unknown, characters start at 2. */
export const CHARS =
  ' ' +
  Array.from({ length: 126 - 33 + 1 }, (_, i) => String.fromCharCode(33 + i)).join('') +
  Array.from({ length: 0x700 - 0x600 }, (_, i) => String.fromCharCode(0x600 + i)).join('');

export const VOCAB: ReadonlyMap<string, number> = new Map(
  Array.from(CHARS).map((c, i) => [c, i + 2] as const)
);

export const VOCAB_SIZE = VOCAB.size + 2;
export const LABELS = ['O', 'B-DATE', 'I-DATE', 'B-TIME', 'I-TIME'] as const;
export const MAX_LEN = 192;
export const PAD = 0;
export const UNKNOWN = 1;

/** Python encode(): code points, truncated to MAX_LEN, unknown → 1. */
export function encode(text: string): number[] {
  return Array.from(text)
    .slice(0, MAX_LEN)
    .map((c) => VOCAB.get(c) ?? UNKNOWN);
}

export interface EntitySpan {
  type: string;
  start: number;
  end: number;
  text: string;
}

/** Python spans(): groups BIO tags into entities, indices in code points. */
export function spans(text: string, tags: ArrayLike<number>): EntitySpan[] {
  const chars = Array.from(text);
  const result: EntitySpan[] = [];
  let start: number | null = null;
  let kind = '';
  const all = [...Array.from(tags), 0];
  for (let i = 0; i < all.length; i++) {
    const label = LABELS[all[i]];
    if (start !== null && (!label.startsWith('I-') || label.slice(2) !== kind)) {
      result.push({ type: kind, start, end: i, text: chars.slice(start, i).join('') });
      start = null;
    }
    if (label !== 'O' && start === null) {
      start = i;
      kind = label.slice(2);
    }
  }
  return result;
}

/** Index of the largest logit per position, for the first `length` positions. */
export function argmaxTags(logits: Float32Array, length: number): number[] {
  const numLabels = LABELS.length;
  const tags: number[] = [];
  for (let pos = 0; pos < length; pos++) {
    let best = 0;
    for (let k = 1; k < numLabels; k++) {
      if (logits[pos * numLabels + k] > logits[pos * numLabels + best]) best = k;
    }
    tags.push(best);
  }
  return tags;
}
