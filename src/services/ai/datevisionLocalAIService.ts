import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { getTesseractOcr, type OcrResult } from '@modules/tesseract-ocr';
import { analyseRows, type OcrRow } from '@/services/datevision/analyse';
import { readChatContext } from '@/services/datevision/chatContext';
import { rewriteDay } from '@/services/datevision/dayWording';
import { nerEntities } from '@/services/datevision/nerRuntime';
import { shareDay } from '@/services/datevision/shareDay';
import { log } from '@/services/logger';
import type { ScreenshotAnalysis } from '@/types';

import { toAnalysis } from './datevisionAnalysis';
import { canUseDevOcr, recognizeOnDevServer } from './devOcr';
import { PermanentAIError, type AnalysisContext, type ScreenshotAIService } from './types';

const LANGS = 'fas+eng';

/** Copies the bundled traineddata into <dir>/tessdata once, where Tesseract expects it. */
async function ensureTessdata(): Promise<string> {
  const dir = `${FileSystem.documentDirectory}ocr/`;
  const tessdata = `${dir}tessdata/`;
  await FileSystem.makeDirectoryAsync(tessdata, { intermediates: true }).catch(() => {});
  const files: [string, number][] = [
    ['eng.traineddata', require('../../../assets/tessdata/eng.traineddata')],
    ['fas.traineddata', require('../../../assets/tessdata/fas.traineddata')],
  ];
  for (const [name, mod] of files) {
    const target = `${tessdata}${name}`;
    if ((await FileSystem.getInfoAsync(target)).exists) continue;
    const asset = Asset.fromModule(mod);
    await asset.downloadAsync();
    await FileSystem.copyAsync({ from: asset.localUri ?? asset.uri, to: target });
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
    step(`reading text (${LANGS})`);
    return ocr.recognize(toPath(uri), toPath(dataDir), LANGS);
  }
  if (canUseDevOcr) {
    step(`Expo Go: reading text on the Metro computer (${LANGS})`);
    return recognizeOnDevServer(context);
  }
  throw new PermanentAIError('Tesseract OCR module is not linked');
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
    const lines = result.lines.filter((l) => l.box[3] > result.height * 0.04);
    const rows: OcrRow[] = lines.map((l) => {
      const [x0, y0, x1, y1] = l.box;
      return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]], l.text, l.confidence / 100];
    });
    step(`OCR found ${rows.length} lines`);
    for (const [, text] of rows.slice(0, 5)) step(`  “${String(text).slice(0, 80)}”`);
    const referenceIso = localDate(context.capturedAt ?? Date.now());
    const chat = readChatContext(rows, result.width, referenceIso);
    if (chat.isChat) step('chat screen: ignoring the times messages were sent');
    const read = await analyseRows(chat.rows, {
      imageWidth: result.width,
      referenceIso,
      separators: chat.separator,
      rewrite: rewriteDay,
      entities: (t) => nerEntities(t).catch(() => []),
    });
    const analysed = shareDay(read, chat.rows, chat.isChat);
    const analysis = toAnalysis(analysed, referenceIso);
    step(`taken on ${referenceIso}; found ${analysis.title}`);
    step(`date reading: ${analysed.status}`);
    log.debug('ai', `datevision(local) ${rows.length} lines → ${analysed.status}`);
    return analysis;
  }
}

export const datevisionLocalAIService: ScreenshotAIService = new DatevisionLocalService();
