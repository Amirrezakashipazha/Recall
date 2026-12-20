/* global __dirname, Buffer */
/**
 * Trains the Persian text reader (assets/tessdata/fas.traineddata).
 *
 *   pnpm train:ocr                       a full round
 *   pnpm train:ocr --quick               a short trial, to see that it works
 *   pnpm train:ocr --iterations 6000     train longer
 *
 * It draws lines of Persian dates, times and chat text the way phones show them,
 * continues training from Tesseract's official model, and replaces the app's
 * file only if the result reads unseen lines better. The old file is kept.
 *
 * Sentences to draw: patterns in train-ocr-lines.txt, and complete ones in
 * train-ocr-data.txt (written by make-train-data.js). Each line is learnt once
 * per step, so to use more of them raise --lines and --iterations together:
 *
 *   pnpm train:ocr --lines 60000 --iterations 100000      several hours
 *
 * Your own examples: put a picture of ONE line of text and its exact text in
 * training/ocr/real as name.png + name.txt. They are mixed in automatically.
 *
 * Needs Tesseract (https://github.com/UB-Mannheim/tesseract/wiki) and Edge or
 * Chrome. Other folders: set TESSERACT_DIR or CHROME_PATH.
 */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const { flatten } = require('./flatten-image');

const ROOT = path.join(__dirname, '..');
const WORK = path.join(ROOT, 'training', 'ocr');
const REAL = path.join(WORK, 'real');
const CACHE = path.join(WORK, 'cache');
const RUN = path.join(WORK, 'run');
const INSTALLED = path.join(ROOT, 'assets', 'tessdata', 'fas.traineddata');

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  if (at < 0) return fallback;
  const value = Number(args[at + 1]);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} needs a whole number`);
  return value;
};
const quick = args.includes('--quick');
const ITERATIONS = option('iterations', quick ? 200 : 9000);
const LINES = option('lines', quick ? 400 : 12000);
const TEST_LINES = quick ? 100 : 400;

const firstExisting = (paths) => paths.find((p) => p && fs.existsSync(p));
const TESSERACT = firstExisting([process.env.TESSERACT_DIR, 'C:/Program Files/Tesseract-OCR']);
const BROWSER = firstExisting([
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
]);
const tool = (name) => path.join(TESSERACT, `${name}.exe`);

const DOWNLOADS = {
  'fas.traineddata': 'https://github.com/tesseract-ocr/tessdata_best/raw/main/fas.traineddata',
  'Vazirmatn.ttf': 'https://github.com/google/fonts/raw/main/ofl/vazirmatn/Vazirmatn%5Bwght%5D.ttf',
  'NotoNaskh.ttf': 'https://github.com/google/fonts/raw/main/ofl/notonaskharabic/NotoNaskhArabic%5Bwght%5D.ttf',
  'NotoSans.ttf': 'https://github.com/google/fonts/raw/main/ofl/notosansarabic/NotoSansArabic%5Bwdth,wght%5D.ttf',
};
const FONTS = ['Vazirmatn', 'NotoNaskh', 'NotoSans', 'Segoe UI', 'Tahoma', 'Arial'];

// ---------------------------------------------------------------- text

let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const int = (min, max) => min + Math.floor(random() * (max - min + 1));
const pick = (list) => list[int(0, list.length - 1)];
const fa = (value) => String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const two = (n) => String(n).padStart(2, '0');

const MONTHS = 'فروردین اردیبهشت خرداد تیر مرداد شهریور مهر آبان آذر دی بهمن اسفند'.split(' ');
const DAYS = ['شنبه', 'یکشنبه', 'یک شنبه', 'دوشنبه', 'دو شنبه', 'سه شنبه', 'چهارشنبه', 'چهار شنبه', 'پنجشنبه', 'پنج شنبه', 'جمعه'];
const RELATIVE = ['امروز', 'فردا', 'پس فردا', 'پسفردا', 'فرداشب', 'دیشب', 'پریروز', 'آخر هفته', 'اول ماه', 'امشب', 'فردا شب', 'دیروز', 'هفته بعد', 'هفته دیگه', 'این هفته', 'ماه بعد'];
const PARTS = ['صبح', 'ظهر', 'عصر', 'شب', 'بعد از ظهر'];
const THINGS = ['جلسه', 'قرار', 'کلاس', 'نوبت دکتر', 'پرواز', 'مصاحبه', 'تولد', 'شام', 'ناهار', 'تمرین', 'امتحان', 'دندانپزشک', 'باشگاه', 'سینما', 'بلیط', 'تحویل پروژه', 'مراسم', 'پذیرش', 'سخنرانی', 'کارگاه'];
const VERBS = ['داریم', 'بیا', 'میام', 'بریم', 'هست', 'یادت نره', 'منتظرتم', 'می بینمت', 'شروع میشه', 'باشه؟', 'خوبه؟', 'ثبت شد', 'لغو شد'];
const CHAT = ['سلام', 'خوبی؟', 'ممنون', 'باشه', 'حتما', 'مرسی عزیزم', 'رسیدم', 'کجایی؟', 'زنگ بزن', 'عکس رو بفرست', 'برات فرستادم', 'خیلی خوب بود', 'دستت درد نکنه', 'آخرین بازدید', 'پیام', 'راهنمای خرید', 'تهران', 'خیابان ولیعصر', 'شماره پیگیری', 'مبلغ', 'تومان', 'ساعت کاری', 'علی', 'مریم', 'رضا', 'نگار'];

const clock = () => `${random() < 0.5 ? int(0, 23) : two(int(0, 23))}:${two(int(0, 59))}`;
const time = () => `ساعت ${fa(random() < 0.65 ? clock() : int(1, 12))}${random() < 0.3 ? ` ${pick(PARTS)}` : ''}`;
const date = () => {
  const day = int(1, 31);
  const month = int(1, 12);
  return fa(
    pick([
      `${day} ${MONTHS[month - 1]}`,
      `${day} ${MONTHS[month - 1]}`,
      `${day} ${MONTHS[month - 1]} ${int(1403, 1407)}`,
      `${int(1403, 1407)}/${two(month)}/${two(day)}`,
      `${month}/${day}`,
      `${pick(DAYS)} ${day} ${MONTHS[month - 1]}`,
    ])
  );
};
const day = () => (random() < 0.5 ? date() : pick([...DAYS, ...RELATIVE]));

/** Hand-written chat lines, with a fresh day and time each time one is drawn. */
const readLines = (name) =>
  fs
    .readFileSync(path.join(__dirname, name), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
const WRITTEN = readLines('train-ocr-lines.txt');
const COMPLETE = readLines('train-ocr-data.txt');
const SLOTS = { day: () => fa(day()), date, time, clock: () => fa(clock()), n: () => fa(int(2, 12)) };
const written = () => pick(WRITTEN).replace(/\{(\w+)\}/g, (_all, slot) => SLOTS[slot]());

const ORDINALS = 'اول دوم سوم چهارم پنجم ششم هفتم هشتم نهم دهم یازدهم دوازدهم سیزدهم چهاردهم پانزدهم شانزدهم هفدهم هجدهم نوزدهم بیستم'.split(' ');
ORDINALS.push(...ORDINALS.slice(0, 9).map((w) => `بیست و ${w === 'اول' ? 'یکم' : w}`), 'سی ام', 'سی و یکم');
const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'];
const GREGORIAN = 'ژانویه فوریه مارس آوریل مه ژوئن ژوئیه اوت سپتامبر اکتبر نوامبر دسامبر'.split(' ');
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Every way of naming a day or a time, so that training sees each at least once. */
function everyForm() {
  const forms = [
    ...MONTHS.flatMap((month, i) =>
      range(1, i < 6 ? 31 : 30).flatMap((day) => [`${day} ${month}`, `${int(1403, 1407)}/${two(i + 1)}/${two(day)}`])
    ),
    ...MONTHS.flatMap((month) => [`${month} ماه`, `${int(1, 29)} ${month} ماه`, `${pick(ORDINALS)} ${month}`]),
    ...ORDINALS.flatMap((word) => [`${word} ${pick(MONTHS)}`, `روز ${word}`, `${word} ماه`]),
    ...GREGORIAN.map((month) => `${int(1, 28)} ${month}`),
    ...WEEKDAYS.flatMap((day) =>
      ['', ' صبح', ' ظهر', ' عصر', ' شب', ' بعد', ' آینده', ' هفته بعد', ' این هفته', ' هفته دیگه', ' ساعت'].map(
        (tail) => `${day}${tail}${tail === ' ساعت' ? ` ${clock()}` : ''}`
      )
    ),
    ...['امروز', 'فردا', 'پس فردا', 'دیروز', 'پریروز'].flatMap((day) =>
      ['', ' صبح', ' ظهر', ' عصر', ' شب', ' بعد از ظهر', ` ساعت ${int(1, 12)}`].map((tail) => `${day}${tail}`)
    ),
    ...range(1, 30).flatMap((n) => [`${n} روز دیگه`, `روز ${n}`, `${n}ام`]),
    ...range(1, 8).flatMap((n) => [`${n} هفته دیگه`, `${n} ماه بعد`]),
    ...range(1, 12).flatMap((n) => [`ساعت ${n} و نیم`, `ساعت ${n} و ربع`, `ساعت یه ربع به ${n}`]),
    ...range(0, 23).flatMap((hour) => range(0, 11).map((m) => `ساعت ${two(hour)}:${two(m * 5)}`)),
  ];
  return forms.map((form) => `${fa(form)}${random() < 0.4 ? ` ${pick(VERBS)}` : ''}`);
}

function sentence() {
  const source = random();
  if (source < 0.3) return written();
  if (source < 0.6) return pick(COMPLETE);
  return pick([
    () => `${day()} ${time()} ${pick(THINGS)} ${pick(VERBS)}`,
    () => `${pick(THINGS)} ${day()} ${time()}`,
    () => `${day()} ${time()} ${pick(VERBS)}`,
    () => `${pick(THINGS)} ${pick(VERBS)} ${day()}`,
    () => `تاریخ ${date()} ${time()}`,
    () => `${fa(clock())} ${pick(THINGS)}`,
    () => `${day()} ${time()}`,
    () => `${pick(CHAT)} ${pick(CHAT)}`,
    () => `${pick(CHAT)} ${fa(int(1, 99999))}`,
    () => `${fa(`${int(1, 999)}`)} ${pick(THINGS)} ${pick(CHAT)}`,
    () => fa(clock()),
    // Sent times are often plain digits next to Persian text.
    () => `${clock()} ${pick(CHAT)} ${pick(VERBS)}`,
  ])();
}

/** Tesseract learns text as it is drawn: left to right, numbers unreversed. */
function drawnOrder(text) {
  const runs = text.match(/[0-9۰-۹]+(?:[:/.][0-9۰-۹]+)*|[\s\S]/gu) ?? [];
  return runs.reverse().join('');
}

// ---------------------------------------------------------------- pictures

const SLOT = 100; // height of one line on the page, in screenshot pixels
const PER_PAGE = 60;
const WIDTH = 1300;

function pageHtml(lines) {
  const faces = Object.keys(DOWNLOADS)
    .filter((name) => name.endsWith('.ttf'))
    .map((name) => `@font-face{font-family:${name.slice(0, -4)};src:url("${fileUrl(path.join(CACHE, name))}");font-weight:100 900}`)
    .join('');
  const rows = lines.map(({ text, font, size, weight, grey }) => {
    const color = `rgb(${grey},${grey},${grey})`;
    return `<div style="height:${SLOT / 2}px;line-height:${SLOT / 2}px;padding:0 20px;white-space:nowrap;font:${weight} ${size}px/${SLOT / 2}px '${font}',Tahoma;color:${color}">${text}</div>`;
  });
  return `<!doctype html><meta charset="utf8"><style>${faces}body{margin:0;background:#fff}</style><body dir="rtl">${rows.join('')}`;
}

const fileUrl = (p) => `file:///${p.replace(/\\/g, '/').replace(/ /g, '%20')}`;

const pgm = (pixels, width, height) =>
  Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`), Buffer.from(pixels)]);

/** Cuts [top, top + height) out of a grey page, trimmed to the ink plus a margin. */
function cutLine(grey, width, top, height) {
  let [x0, x1, y0, y1] = [width, -1, height, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grey[(top + y) * width + x] > 200) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return null;
  const margin = 8;
  [x0, y0] = [Math.max(0, x0 - margin), Math.max(0, y0 - margin)];
  [x1, y1] = [Math.min(width - 1, x1 + margin), Math.min(height - 1, y1 + margin)];
  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
  const pixels = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const from = (top + y0 + y) * width + x0;
    pixels.set(grey.subarray(from, from + w), y * w);
  }
  return { pixels, width: w, height: h };
}

/** Draws `count` lines: the `first` texts, then random sentences. */
async function drawLines(count, folder, first = []) {
  const jimp = require('jimp-compact');
  fs.mkdirSync(folder, { recursive: true });
  const samples = [];
  const page = path.join(RUN, 'page.html');
  const shot = path.join(RUN, 'page.png');

  for (let start = 0; start < count; start += PER_PAGE) {
    const lines = Array.from({ length: Math.min(PER_PAGE, count - start) }, () => ({
      text: first.shift() ?? sentence(),
      font: pick(FONTS),
      size: int(12, 21),
      weight: pick([400, 400, 400, 500, 700]),
      grey: int(0, 110),
    }));
    fs.writeFileSync(page, pageHtml(lines));
    fs.rmSync(shot, { force: true });
    execFileSync(
      BROWSER,
      [
        '--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2',
        `--user-data-dir=${path.join(RUN, 'browser')}`,
        `--window-size=${WIDTH / 2},${(lines.length * SLOT) / 2}`,
        `--screenshot=${shot}`, fileUrl(page),
      ],
      { stdio: 'ignore' }
    );
    const { bitmap } = await jimp.read(shot);
    const grey = new Uint8Array(bitmap.width * bitmap.height);
    for (let i = 0; i < grey.length; i++) grey[i] = bitmap.data[i * 4];

    lines.forEach(({ text }, i) => {
      const cut = cutLine(grey, bitmap.width, i * SLOT, SLOT);
      if (!cut || cut.width > WIDTH - 30) return;
      const base = path.join(folder, `line-${start + i}`);
      fs.writeFileSync(`${base}.pgm`, pgm(cut.pixels, cut.width, cut.height));
      samples.push({ base, text, width: cut.width, height: cut.height });
    });
    process.stdout.write(`\r  ${Math.min(start + PER_PAGE, count)}/${count}`);
  }
  process.stdout.write('\n');
  return samples;
}

async function readRealLines() {
  const jimp = require('jimp-compact');
  const samples = [];
  for (const file of fs.readdirSync(REAL)) {
    if (!/\.(png|jpe?g)$/i.test(file)) continue;
    const name = file.replace(/\.\w+$/, '');
    const label = path.join(REAL, `${name}.txt`);
    if (!fs.existsSync(label)) {
      console.warn(`  skipped ${file}: there is no ${name}.txt`);
      continue;
    }
    const { bitmap } = await jimp.read(path.join(REAL, file));
    const { width, height } = bitmap;
    const base = path.join(RUN, 'real', name);
    fs.mkdirSync(path.dirname(base), { recursive: true });
    fs.writeFileSync(`${base}.pgm`, pgm(flatten(bitmap.data, width, height), width, height));
    samples.push({ base, text: fs.readFileSync(label, 'utf8').trim(), width, height });
  }
  return samples;
}

// ---------------------------------------------------------------- training

const run = (name, params) => execFileSync(tool(name), params, { stdio: ['ignore', 'ignore', 'pipe'] });

/** Turns a picture and its text into the format lstmtraining reads. */
function toTrainingFile({ base, text, width, height }) {
  fs.writeFileSync(
    `${base}.box`,
    `WordStr 0 0 ${width} ${height} 0 #${drawnOrder(text)}\n\t ${width} ${height} ${width + 1} ${height + 1} 0\n`
  );
  return new Promise((resolve) => {
    const child = spawn(
      tool('tesseract'),
      [`${base}.pgm`, base, '-l', 'fas', '--tessdata-dir', CACHE, '--psm', '13', path.join(TESSERACT, 'tessdata', 'configs', 'lstm.train')],
      { stdio: 'ignore' }
    );
    child.on('error', () => resolve(null));
    child.on('close', () => resolve(fs.existsSync(`${base}.lstmf`) ? `${base}.lstmf` : null));
  });
}

async function toTrainingFiles(samples) {
  const files = [];
  const queue = [...samples];
  const worker = async () => {
    for (let sample = queue.pop(); sample; sample = queue.pop()) {
      const file = await toTrainingFile(sample);
      if (file) files.push(file.replace(/\\/g, '/'));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, require('os').cpus().length - 1) }, worker));
  if (files.length < samples.length * 0.9) {
    throw new Error(`Tesseract accepted only ${files.length} of ${samples.length} lines`);
  }
  return files;
}

function train(list) {
  const model = path.join(RUN, 'base.lstm');
  run('combine_tessdata', ['-e', path.join(CACHE, 'fas.traineddata'), model]);
  return new Promise((resolve, reject) => {
    const child = spawn(
      tool('lstmtraining'),
      [
        '--continue_from', model,
        '--traineddata', path.join(CACHE, 'fas.traineddata'),
        '--model_output', path.join(RUN, 'model'),
        '--train_listfile', list,
        '--learning_rate', '0.0001',
        '--max_iterations', String(ITERATIONS),
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let log = '';
    child.stderr.on('data', (chunk) => {
      log = (log + chunk).slice(-4000);
      const seen = /At iteration (\d+)\/(\d+).*?BCER train=([\d.]+)%/s.exec(String(chunk));
      if (seen) console.log(`  step ${seen[2]}/${ITERATIONS}, wrong letters ${seen[3]}%`);
    });
    child.on('error', reject);
    child.on('close', () => {
      const checkpoint = path.join(RUN, 'model_checkpoint');
      if (fs.existsSync(checkpoint)) resolve(checkpoint);
      else reject(new Error(`lstmtraining failed:\n${log}`));
    });
  });
}

// ---------------------------------------------------------------- scoring

const compact = (text) =>
  text.replace(/[\u200c-\u200f\u202a-\u202e\s]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[٠-٩]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)]);
const numbers = (text) => (compact(text).match(/[۰-۹0-9]+/g) ?? []).join(' ');

/** Reads lines the way the app does and counts the ones that are right. */
async function score(folder, samples) {
  const { createWorker, OEM, PSM } = require('tesseract.js');
  const worker = await createWorker(['fas'], OEM.LSTM_ONLY, {
    langPath: folder,
    gzip: false,
    cacheMethod: 'none',
  });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  let lines = 0;
  let digits = 0;
  let withDigits = 0;
  for (const { base, text } of samples) {
    const { data } = await worker.recognize(fs.readFileSync(`${base}.pgm`));
    if (compact(data.text) === compact(text)) lines++;
    if (!numbers(text)) continue;
    withDigits++;
    if (numbers(data.text) === numbers(text)) digits++;
  }
  await worker.terminate();
  return { lines: lines / samples.length, digits: digits / withDigits };
}

/** Two rounds at once would delete each other's files. */
function lock() {
  const file = path.join(WORK, 'running.pid');
  const other = fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0;
  let running = false;
  try {
    running = other > 0 && process.kill(other, 0);
  } catch {
    // That round is gone: it was closed before it could clean up.
  }
  if (running) throw new Error('another training round is still running. Wait for it, or close it first.');
  fs.writeFileSync(file, String(process.pid));
  process.on('exit', () => fs.rmSync(file, { force: true }));
}

const percent = (value) => `${(value * 100).toFixed(1)}%`;

async function main() {
  if (!TESSERACT || !fs.existsSync(tool('lstmtraining'))) {
    throw new Error('Tesseract with its training tools was not found. Install it, or set TESSERACT_DIR.');
  }
  if (!BROWSER) throw new Error('Edge or Chrome was not found. Set CHROME_PATH.');

  fs.mkdirSync(REAL, { recursive: true });
  lock();
  fs.mkdirSync(CACHE, { recursive: true });
  fs.rmSync(RUN, { recursive: true, force: true });
  fs.mkdirSync(RUN, { recursive: true });

  for (const [name, url] of Object.entries(DOWNLOADS)) {
    const target = path.join(CACHE, name);
    if (fs.existsSync(target)) continue;
    console.log(`Downloading ${name}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not download ${url}: ${response.status}`);
    fs.writeFileSync(target, Buffer.from(await response.arrayBuffer()));
  }

  console.log('1/4 Drawing lines of text');
  seed = 20261212; // the test lines are the same every time, so rounds can be compared
  const test = await drawLines(TEST_LINES, path.join(RUN, 'test'));
  seed = (Date.now() % 2147483646) + 1;
  const testTexts = new Set(test.map((sample) => sample.text));
  const drawn = (await drawLines(LINES, path.join(RUN, 'train'), quick ? [] : everyForm())).filter((s) => !testTexts.has(s.text));
  const real = await readRealLines();
  if (real.length) console.log(`  plus ${real.length} of your own lines`);

  console.log('2/4 Preparing them for training');
  const files = await toTrainingFiles([...drawn, ...real]);
  const list = path.join(RUN, 'train.txt');
  // Real lines are few, so each is shown several times.
  const repeated = files.flatMap((file) => (file.includes('/run/real/') ? Array(10).fill(file) : [file]));
  for (let i = repeated.length - 1; i > 0; i--) {
    const j = int(0, i);
    [repeated[i], repeated[j]] = [repeated[j], repeated[i]];
  }
  fs.writeFileSync(list, `${repeated.join('\n')}\n`);

  console.log(`3/4 Training (${ITERATIONS} steps)`);
  const checkpoint = await train(list);
  const result = path.join(RUN, 'result');
  fs.mkdirSync(result);
  const trained = path.join(result, 'fas.traineddata');
  run('lstmtraining', [
    '--stop_training', '--convert_to_int',
    '--continue_from', checkpoint,
    '--traineddata', path.join(CACHE, 'fas.traineddata'),
    '--model_output', trained,
  ]);

  console.log('4/4 Comparing on lines it has never seen');
  const before = await score(path.dirname(INSTALLED), test);
  const after = await score(result, test);
  console.log(`  whole line right: ${percent(before.lines)} -> ${percent(after.lines)}`);
  console.log(`  numbers right:    ${percent(before.digits)} -> ${percent(after.digits)}`);

  if (after.digits + after.lines <= before.digits + before.lines) {
    console.log('Not better, so the app keeps its current model.');
    return;
  }
  const backup = path.join(WORK, 'backup', `fas-${new Date().toISOString().replace(/[:.]/g, '-')}.traineddata`);
  fs.mkdirSync(path.dirname(backup), { recursive: true });
  fs.copyFileSync(INSTALLED, backup);
  fs.copyFileSync(trained, INSTALLED);
  console.log(`Better: installed in assets/tessdata. The old model is in ${path.relative(ROOT, backup)}`);
  console.log('Restart Metro to use it: npx expo start --go -c');
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(`\nTraining stopped: ${error.message}`);
    process.exit(1);
  }
);
