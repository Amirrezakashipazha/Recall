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

const boxOf = ({ x0, y0, x1, y1 }) => [x0, y0, x1, y1];

const linesOf = ({ data }) =>
  (data.blocks ?? [])
    .flatMap((block) => block.paragraphs)
    .flatMap((paragraph) => paragraph.lines)
    .map((line) => ({
      text: line.text.trim(),
      confidence: line.confidence,
      box: boxOf(line.bbox),
      words: line.words.map((word) => ({ text: word.text, confidence: word.confidence, box: boxOf(word.bbox) })),
    }))
    .filter((line) => line.text);

/** Binary PGM: the simplest image format Tesseract reads. */
async function prepare(image) {
  const { bitmap } = await require('jimp-compact').read(image);
  const { width, height } = bitmap;
  const pixels = flatten(bitmap.data, width, height);
  return Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`), Buffer.from(pixels)]);
}

/** One list of lines per language set, like the native module's `recognize`. */
async function recognize(image) {
  const prepared = await prepare(image);
  const results = await Promise.all(
    (await getWorkers()).map((worker) => worker.recognize(prepared, {}, { text: false, blocks: true }))
  );
  return results.map(linesOf);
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
    .then((readings) => reply(200, { readings }))
    .catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[recall:dev-ocr] ${message}`);
      reply(500, { error: message });
    });
  return true;
}

module.exports = { handleDevOcr, recognize };
