import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { getTesseractOcr } from '@modules/tesseract-ocr';
import { analyseRows, type OcrRow } from '@/services/datevision/analyse';
import { nerEntities } from '@/services/datevision/nerRuntime';
import { log } from '@/services/logger';
import type { ScreenshotAnalysis } from '@/types';

import { toAnalysis } from './datevisionAnalysis';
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

function localDate(epochMs: number): string {
  const d = new Date(epochMs);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** DateVision fully on the phone: Tesseract OCR + date resolver, no network. */
class DatevisionLocalService implements ScreenshotAIService {
  readonly name = 'datevision' as const;

  isConfigured(): boolean {
    return Platform.OS === 'android' && getTesseractOcr() !== null;
  }

  async analyze(uri: string, context: AnalysisContext = {}): Promise<ScreenshotAnalysis> {
    const step = context.onStep ?? (() => {});
    const ocr = getTesseractOcr();
    if (!ocr) throw new PermanentAIError('Tesseract OCR module is not linked');
    step('preparing OCR language files');
    const dataDir = await ensureTessdata();
    step(`reading text (${LANGS})`);
    const result = await ocr.recognize(uri.replace(/^file:\/\//, ''), dataDir, LANGS);
    const rows: OcrRow[] = result.lines.map((l) => {
      const [x0, y0, x1, y1] = l.box;
      return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]], l.text, l.confidence / 100];
    });
    step(`OCR found ${rows.length} lines`);
    for (const [, text] of rows.slice(0, 5)) step(`  “${String(text).slice(0, 80)}”`);
    const referenceIso = localDate(context.capturedAt ?? Date.now());
    const analysed = await analyseRows(rows, {
      imageWidth: result.width,
      referenceIso,
      entities: (t) => nerEntities(t).catch(() => []),
    });
    step(`date reading: ${analysed.status}`);
    log.debug('ai', `datevision(local) ${rows.length} lines → ${analysed.status}`);
    return toAnalysis(analysed);
  }
}

export const datevisionLocalAIService: ScreenshotAIService = new DatevisionLocalService();
