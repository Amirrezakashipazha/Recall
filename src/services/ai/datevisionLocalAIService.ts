import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import { getTesseractOcr, type OcrResult } from '@modules/tesseract-ocr';
import { analyseRows, type OcrRow } from '@/services/datevision/analyse';
import { readChatContext } from '@/services/datevision/chatContext';
import { rewriteDay } from '@/services/datevision/dayWording';
import { retryLines, type Region } from '@/services/datevision/lineRetry';
import { mergePersian } from '@/services/datevision/mergePersian';
import { nerEntities } from '@/services/datevision/nerRuntime';
import { shareDay } from '@/services/datevision/shareDay';
import { log } from '@/services/logger';
import type { ScreenshotAnalysis } from '@/types';

import { toAnalysis } from './datevisionAnalysis';
import { canUseDevOcr, recognizeOnDevServer } from './devOcr';
import { PermanentAIError, type AnalysisContext, type ScreenshotAIService } from './types';

/** Read together for mixed text, then Persian alone to correct it. */
const LANGUAGES = ['fas+eng', 'fas'];

const TRAINEDDATA: [name: string, module: number][] = [
  ['eng.traineddata', require('../../../assets/tessdata/eng.traineddata')],
  ['fas.traineddata', require('../../../assets/tessdata/fas.traineddata')],
];

/**
 * Copies the bundled traineddata into <dir>/tessdata, where Tesseract expects it.
 *
 * The folder is named after the files' hashes: an app update that ships a newly
 * trained model gets a new folder instead of silently keeping the old model.
 */
async function ensureTessdata(): Promise<string> {
  const root = `${FileSystem.documentDirectory}ocr/`;
  const assets = TRAINEDDATA.map(([name, mod]) => ({ name, asset: Asset.fromModule(mod) }));
  const version = assets.map(({ asset }) => (asset.hash ?? 'none').slice(0, 12)).join('-');
  const dir = `${root}${version}/`;
  const tessdata = `${dir}tessdata/`;
  await FileSystem.makeDirectoryAsync(tessdata, { intermediates: true }).catch(() => {});

  for (const { name, asset } of assets) {
    const target = `${tessdata}${name}`;
    if ((await FileSystem.getInfoAsync(target)).exists) continue;
    await asset.downloadAsync();
    // Copied under another name first, so an interrupted copy is never used.
    await FileSystem.copyAsync({ from: asset.localUri ?? asset.uri, to: `${target}.part` });
    await FileSystem.moveAsync({ from: `${target}.part`, to: target });
  }

  const entries = await FileSystem.readDirectoryAsync(root).catch(() => [] as string[]);
  for (const entry of entries) {
    if (entry !== version) await FileSystem.deleteAsync(`${root}${entry}`, { idempotent: true }).catch(() => {});
  }
  return dir;
}

/** The native module wants filesystem paths, not file:// URIs. */
function toPath(uri: string): string {
  return uri.replace(/^file:\/\//, '');
}

function localDate(epochMs: number): string {
  const d = new Date(epochMs);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function readText(
  uri: string,
  context: AnalysisContext,
  step: (message: string) => void
): Promise<OcrResult> {
  const ocr = getTesseractOcr();
  if (ocr) {
    step('preparing OCR language files');
    const dataDir = await ensureTessdata();
    step(`reading text (${LANGUAGES[0]})`);
    return ocr.recognize(toPath(uri), toPath(dataDir), LANGUAGES);
  }
  if (canUseDevOcr) {
    step(`Expo Go: reading text on the Metro computer (${LANGUAGES[0]})`);
    return recognizeOnDevServer(context);
  }
  throw new PermanentAIError('Tesseract OCR module is not linked');
}

/** Reads one part of the screenshot again, at another size. */
async function rereadRegion(uri: string, region: Region, scale: number): Promise<string[]> {
  const context = ImageManipulator.manipulate(uri);
  context.crop({ originX: region.left, originY: region.top, width: region.width, height: region.height });
  context.resize({ width: Math.round(region.width * scale) });
  const rendered = await context.renderAsync();
  const part = await rendered.saveAsync({ format: SaveFormat.PNG, base64: canUseDevOcr });
  try {
    const { base64, width, height } = part;
    const { readings } = await readText(part.uri, { base64, width, height }, () => {});
    return mergePersian(readings[0], readings[1]).map((line) => line.text);
  } finally {
    await FileSystem.deleteAsync(part.uri, { idempotent: true }).catch(() => {});
  }
}

/**
 * DateVision fully on the phone: Tesseract OCR + date resolver, no network.
 * The one exception is Expo Go during development, see devOcr.ts.
 */
class DatevisionLocalService implements ScreenshotAIService {
  readonly name = 'datevision' as const;

  isConfigured(): boolean {
    return canUseDevOcr || (Platform.OS === 'android' && getTesseractOcr() !== null);
  }

  async analyze(uri: string, context: AnalysisContext = {}): Promise<ScreenshotAnalysis> {
    const step = context.onStep ?? (() => {});
    const result = await readText(uri, context, step);
    // The phone's status bar clock is not an event: drop text in the top strip.
    const [mixed, persian] = result.readings;
    const lines = mergePersian(mixed, persian).filter((l) => l.box[3] > result.height * 0.04);
    const rows: OcrRow[] = lines.map((l) => {
      const [x0, y0, x1, y1] = l.box;
      return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]], l.text, l.confidence / 100];
    });
    step(`OCR found ${rows.length} lines`);
    for (const [, text] of rows.slice(0, 5)) step(`  “${String(text).slice(0, 80)}”`);
    const captured = new Date(context.capturedAt ?? Date.now());
    const referenceIso = localDate(captured.getTime());
    const chat = readChatContext(rows, result.width, referenceIso);
    if (chat.isChat) step('chat screen: ignoring the times messages were sent');
    const clearRows = await retryLines(chat.rows, {
      width: result.width,
      height: result.height,
      referenceIso,
      isChat: chat.isChat,
      reread: (region, scale) => rereadRegion(uri, region, scale),
      step,
    });
    const read = await analyseRows(clearRows, {
      imageWidth: result.width,
      referenceIso,
      separators: chat.separator,
      rewrite: rewriteDay,
      entities: (t) => nerEntities(t).catch(() => []),
    });
    const analysed = shareDay(read, clearRows, chat.isChat);
    const capturedMinutes = captured.getHours() * 60 + captured.getMinutes();
    const analysis = toAnalysis(
      analysed,
      referenceIso,
      (r) => (r.bbox && chat.sentAt(r.bbox)) ?? (r.date === referenceIso ? capturedMinutes : undefined)
    );
    step(`taken on ${referenceIso}; found ${analysis.title}`);
    step(`date reading: ${analysed.status}`);
    log.debug('ai', `datevision(local) ${rows.length} lines → ${analysed.status}`);
    return analysis;
  }
}

export const datevisionLocalAIService: ScreenshotAIService = new DatevisionLocalService();
