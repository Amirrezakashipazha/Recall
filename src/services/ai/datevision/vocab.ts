/**
 * Port of datevision_v3/model.py — fixed portable character vocabulary and label set.
 *
 * Mirrors the Python training code exactly so the exported ONNX model produces
 * identical tag sequences on-device.
 */

export const MAX_LEN = 192;
export const PAD = 0;
export const UNKNOWN = 1;

// Fixed portable character vocabulary; 0 padding, 1 unknown.
const CHARS =
  ' ' +
  Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).join('') +
  Array.from({ length: 0x100 }, (_, i) => String.fromCharCode(0x600 + i)).join('');

export const VOCAB: Record<string, number> = {};
for (let i = 0; i < CHARS.length; i++) {
  VOCAB[CHARS[i]] = i + 2;
}

export const LABELS = ['O', 'B-DATE', 'I-DATE', 'B-TIME', 'I-TIME'] as const;

export type Label = (typeof LABELS)[number];

/**
 * Encode a normalized string into `MAX_LEN` token ids.
 *
 * `Array.from` keeps Python's code-point iteration, so an emoji in a chat
 * message cannot shift every tag after it.
 */
export function encode(text: string): number[] {
  const chars = Array.from(text).slice(0, MAX_LEN);
  const ids = new Array<number>(MAX_LEN).fill(PAD);
  for (let i = 0; i < chars.length; i++) {
    ids[i] = VOCAB[chars[i]] ?? UNKNOWN;
  }
  return ids;
}

export function labelName(id: number): Label {
  return LABELS[id];
}

/**
 * Extract contiguous entity spans from a tag id sequence.
 * Mirrors `datevision_v3/model.py` `spans()`: an `I-X` that does not continue
 * the open `X` span closes it and starts a new one.
 */
export function spans(text: string, tags: number[]): { type: Label; start: number; end: number; text: string }[] {
  const result: { type: Label; start: number; end: number; text: string }[] = [];
  const chars = Array.from(text);
  const tagged = [...tags, 0]; // sentinel O

  let start: number | null = null;
  let kind: Label | null = null;

  for (let i = 0; i < tagged.length; i++) {
    const label = LABELS[tagged[i]] ?? 'O';

    if (start !== null && (!label.startsWith('I-') || label.slice(2) !== kind)) {
      result.push({ type: kind as Label, start, end: i, text: chars.slice(start, i).join('') });
      start = null;
      kind = null;
    }

    if (label !== 'O' && start === null) {
      start = i;
      kind = label.slice(2) as Label;
    }
  }

  return result;
}
