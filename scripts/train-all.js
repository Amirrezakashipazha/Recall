/* global __dirname */
/**
 * Trains both models the app uses, one after the other.
 *
 *   pnpm train              the Persian text reader, then the date/time model
 *   pnpm train --quick      a short trial of both, to see that they work
 *   pnpm train:ocr          only the text reader (see train-ocr.js)
 *   pnpm datevision:train   only the date/time model (see datevision/train.sh)
 *
 * Options: --iterations and --lines go to the text reader,
 * --samples and --epochs to the date/time model.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATE_OPTIONS = ['--samples', '--epochs'];

const args = process.argv.slice(2);
const dateOnly = args.includes('--date-only');
const quick = args.includes('--quick');
const ocrArgs = [];
const dateArgs = quick ? ['--samples', '2000', '--epochs', '1'] : [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--date-only') continue;
  if (DATE_OPTIONS.includes(args[i])) dateArgs.push(args[i], args[++i] ?? '');
  else ocrArgs.push(args[i]);
}

/** Windows has no `sh` of its own, but Git installs one. */
function findShell() {
  if (process.platform !== 'win32') return 'sh';
  const git = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout?.trim();
  const found = [
    // <Git>/mingw64/libexec/git-core -> <Git>/bin/sh.exe
    git && path.resolve(git, '../../../bin/sh.exe'),
    'C:/Program Files/Git/bin/sh.exe',
  ].find((file) => file && fs.existsSync(file));
  return found ?? 'sh';
}

function step(title, command, params) {
  console.log(`\n=== ${title} ===`);
  const { status, error } = spawnSync(command, params, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, PYTHONUTF8: '1', PYTHONUNBUFFERED: '1' },
  });
  if (error) console.error(`Could not start ${command}: ${error.message}`);
  return status === 0;
}

const failed = [];
if (!dateOnly && !step('Persian text reader', process.execPath, ['scripts/train-ocr.js', ...ocrArgs])) {
  failed.push('Persian text reader');
}
// The two models are independent, so a failure above does not stop this one.
if (!step('Date/time model', findShell(), ['datevision/train.sh', ...dateArgs])) {
  failed.push('date/time model');
}

if (failed.length) {
  console.error(`\nTraining failed: ${failed.join(', ')}. See the messages above.`);
  process.exit(1);
}
console.log('\nTraining finished. Rebuild the app to use any new model.');
