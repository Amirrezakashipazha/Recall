/**
 * Port of `datevision_v3/infer.py` — the ONNX NER pass.
 *
 * In the V4 pipeline the neural spans are diagnostics, not authority: the
 * deterministic resolver parses the whole message. This module reflects that
 * and returns spans only, leaving the decision to `analyser.ts`.
 */

import type { Entity } from './analyser';
import { loadDatevisionModel } from './onnxModel';
import { encode, LABELS, MAX_LEN, spans } from './vocab';

const LABEL_COUNT = LABELS.length;

/**
 * Tags DATE and TIME spans in one line of OCR text.
 *
 * The model is a character-level BiGRU with a fixed 192-token window; longer
 * lines are truncated exactly like `encode()` does for training.
 */
export async function extractEntities(text: string): Promise<Entity[]> {
  const chars = Array.from(text).slice(0, MAX_LEN);
  if (chars.length === 0) return [];

  const model = await loadDatevisionModel();
  const logits = await model.run(encode(text));

  const tags: number[] = [];
  for (let index = 0; index < chars.length; index++) {
    let bestTag = 0;
    let bestScore = -Infinity;

    for (let tag = 0; tag < LABEL_COUNT; tag++) {
      const value = logits[index * LABEL_COUNT + tag];
      if (value > bestScore) {
        bestScore = value;
        bestTag = tag;
      }
    }

    tags.push(bestTag);
  }

  return spans(chars.join(''), tags).map((span) => ({
    type: span.type,
    start: span.start,
    end: span.end,
    text: span.text,
  }));
}
