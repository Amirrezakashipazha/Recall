/**
 * Combines two readings of one image: Persian and English together, and Persian
 * alone. Reading both at once turns some Persian words and digits into Latin
 * letters ("۲۵" became "YO") and drops digits. The Persian-only reading, which
 * `pnpm train` improves, decides on Persian lines; real Latin words are kept.
 */
export interface OcrWord {
  text: string;
  /** 0..100, Tesseract's native confidence. */
  confidence: number;
  /** Pixel box: left, top, right, bottom. */
  box: [number, number, number, number];
}

export interface OcrLine extends OcrWord {
  words: OcrWord[];
}

const PERSIAN = /[؀-ۿ]/;
const LATIN = /[a-z]/i;
/** Above this, a Latin word inside a Persian line is believed to be one. */
const SURE = 90;

const sharedWidth = (a: OcrWord, b: OcrWord) =>
  Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]);
const sameHeight = (a: OcrWord, b: OcrWord) =>
  Math.min(a.box[3], b.box[3]) > Math.max(a.box[1], b.box[1]);

/**
 * Words in Persian reading order. A stray symbol can make Tesseract order the
 * whole line left to right, so the positions decide. Latin phrases inside the
 * line keep their own order.
 */
function rightToLeft(words: OcrWord[]): string {
  const ordered: OcrWord[] = [];
  let phrase: OcrWord[] = [];
  for (const word of [...words].sort((a, b) => b.box[0] - a.box[0])) {
    if (LATIN.test(word.text)) {
      phrase.unshift(word);
      continue;
    }
    ordered.push(...phrase, word);
    phrase = [];
  }
  return [...ordered, ...phrase]
    .map((word) => word.text.replace(/[‎‏‪-‮]/g, ''))
    .join(' ');
}

export function mergePersian(mixed: OcrLine[], persian: OcrLine[]): OcrLine[] {
  const persianWords = persian.flatMap((line) => line.words);

  return mixed.map((line) => {
    const persianCount = line.words.filter((word) => PERSIAN.test(word.text)).length;
    const latinCount = line.words.filter((word) => LATIN.test(word.text)).length;
    if (!persianCount || persianCount < latinCount) return line;

    const used = new Set<OcrWord>();
    const words = line.words.flatMap((word) => {
      const latin = LATIN.test(word.text);
      if (latin && word.confidence >= SURE && word.text.length > 2) return [word];
      const replacements = persianWords.filter(
        (other) =>
          (latin ? PERSIAN.test(other.text) : /[\p{L}\p{N}]/u.test(other.text)) &&
          sameHeight(word, other) &&
          sharedWidth(word, other) > (other.box[2] - other.box[0]) / 2
      );
      if (!replacements.length) return [word];
      return replacements.filter((other) => !used.has(other) && used.add(other));
    });
    return { ...line, words, text: rightToLeft(words) };
  });
}
