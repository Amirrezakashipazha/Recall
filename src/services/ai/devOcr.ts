import Constants from 'expo-constants';
import { isRunningInExpoGo } from 'expo';

import type { OcrResult } from '@modules/tesseract-ocr';

import { PermanentAIError, TransientAIError, type AnalysisContext } from './types';

/**
 * Development only. Expo Go has no native OCR, so the computer running Metro
 * reads the text instead (see scripts/dev-ocr.js). Never true in an installed
 * build, where the screenshot stays on the phone.
 */
export const canUseDevOcr = __DEV__ && isRunningInExpoGo();

export async function recognizeOnDevServer(context: AnalysisContext): Promise<OcrResult> {
  const host = Constants.expoConfig?.hostUri?.split('/')[0];
  if (!host) throw new PermanentAIError('Dev OCR: the Metro address is unknown');
  if (!context.base64 || !context.width || !context.height) {
    throw new PermanentAIError('Dev OCR: the prepared image is missing');
  }

  let response: Response;
  try {
    response = await fetch(`http://${host}/_recall/ocr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64: context.base64 }),
    });
  } catch (error) {
    throw new TransientAIError(`Dev OCR: could not reach Metro at ${host}: ${String(error)}`);
  }

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw new PermanentAIError(`Dev OCR: Metro answered ${response.status}: ${detail}`);
  }

  // A Metro started before the OCR endpoint existed answers with a web page.
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new PermanentAIError('Dev OCR: Metro is out of date, stop it and start it again');
  }

  const { readings } = (await response.json()) as Pick<OcrResult, 'readings'>;
  return { width: context.width, height: context.height, readings };
}
