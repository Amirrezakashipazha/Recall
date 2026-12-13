/**
 * Development only: text recognition for Expo Go, served by Metro.
 *
 * Expo Go cannot load Recall's native Tesseract module, so it posts the picked
 * image here and this computer reads it with the same language files. Installed
 * builds never use this: they read the text on the phone.
 */
/* global __dirname, Buffer */
const path = require('path');

const { flatten } = require('./flatten-image');

const OCR_PATH = '/_recall/ocr';
const MAX_BODY_BYTES = 30 * 1024 * 1024;

let workersPromise = null;

async function startWorker(languages) {
  const { createWorker, OEM, PSM } = require('tesseract.js');
  const worker = await createWorker(languages, OEM.LSTM_ONLY, {
    langPath: path.join(__dirname, '..', 'assets', 'tessdata'),
    gzip: false,
    cacheMethod: 'none',
    // Without this, an unreadable image throws outside the request and stops Metro.
    errorHandler: (error) => console.error('[recall:dev-ocr]', error),
  });
  // Chat bubbles are scattered text, not paragraphs on a page.
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  return worker;
}

/** Started on first use. Each worker queues overlapping requests itself. */
function getWorkers() {
  workersPromise ??= Promise.all([startWorker(['fas', 'eng']), startWorker(['fas'])]).catch((error) => {
    workersPromise = null;
    throw error;
  });
  return workersPromise;
}

async function readImage(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('image is too large');
    chunks.push(chunk);
  }
  const { base64 } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (typeof base64 !== 'string' || !base64) throw new Error('no image in request');
  return Buffer.from(base64, 'base64');
}

const PERSIAN = /[\u0600-\u06ff]/;
const LATIN = /[a-z]/i;
/** Above this, a Latin word inside a Persian line is believed to be one. */
const SURE = 90;

const overlap = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);

/**
 * Words in Persian reading order. A stray symbol can make Tesseract order the
 * whole line left to right, so the positions decide. Latin phrases inside the
 * line keep their own order.
 */
function rightToLeft(words) {
  const sorted = [...words].sort((a, b) => b.bbox.x0 - a.bbox.x0);
  const ordered = [];
  let phrase = [];
  for (const word of sorted) {
    if (LATIN.test(word.text)) {
      phrase.unshift(word);
      continue;
    }
    ordered.push(...phrase, word);
    phrase = [];
  }
  return [...ordered, ...phrase].map((word) => word.text.replace(/[\u200e\u200f\u202a-\u202e]/g, ''));
}

/**
 * Reading two languages at once turns some Persian words and digits into Latin
 * letters ("۲۵" became "YO"). Where the Persian-only pass read Persian text in
 * the same place, its word is used instead.
 */
function mergePersian(lines, persianLines) {
  const persianWords = persianLines.flatMap((line) => line.words);

  return lines.map((line) => {
    const persian = line.words.filter((word) => PERSIAN.test(word.text)).length;
    const latin = line.words.filter((word) => LATIN.test(word.text)).length;
    if (!persian || persian < latin) return line;

    const used = new Set();
    const words = line.words.flatMap((word) => {
      const sure = word.confidence >= SURE && word.text.length > 2;
      if (!LATIN.test(word.text) || sure) return [word];
      const replacements = persianWords.filter(
        (other) =>
          PERSIAN.test(other.text) &&
          !LATIN.test(other.text) &&
          Math.min(word.bbox.y1, other.bbox.y1) > Math.max(word.bbox.y0, other.bbox.y0) &&
          overlap(word.bbox, other.bbox) > (other.bbox.x1 - other.bbox.x0) / 2
      );
      if (!replacements.length) return [word];
      return replacements.filter((other) => !used.has(other) && used.add(other));
    });
    return { ...line, text: rightToLeft(words).join(' ') };
  });
}

const linesOf = ({ data }) =>
  (data.blocks ?? []).flatMap((block) => block.paragraphs).flatMap((paragraph) => paragraph.lines);

/** Binary PGM: the simplest image format Tesseract reads. */
async function prepare(image) {
  const { bitmap } = await require('jimp-compact').read(image);
  const { width, height } = bitmap;
  const pixels = flatten(bitmap.data, width, height);
  return Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`), Buffer.from(pixels)]);
}

/** Same line shape as the native module's `recognize`. */
async function recognize(image) {
  const prepared = await prepare(image);
  const [mixed, persian] = await Promise.all(
    (await getWorkers()).map((worker) => worker.recognize(prepared, {}, { text: false, blocks: true }))
  );
  return mergePersian(linesOf(mixed), linesOf(persian))
    .map((line) => ({
      text: line.text.trim(),
      confidence: line.confidence,
      box: [line.bbox.x0, line.bbox.y0, line.bbox.x1, line.bbox.y1],
    }))
    .filter((line) => line.text);
}

/** Answers OCR requests. Returns `false` for anything else. */
function handleDevOcr(req, res) {
  if (req.method !== 'POST' || req.url?.split('?')[0] !== OCR_PATH) return false;

  const reply = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
  };

  readImage(req)
    .then(recognize)
    .then((lines) => reply(200, { lines }))
    .catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[recall:dev-ocr] ${message}`);
      reply(500, { error: message });
    });
  return true;
}

module.exports = { handleDevOcr, recognize };
