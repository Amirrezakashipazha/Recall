/**
 * ONNX Runtime wrapper for the DateVision NER model.
 *
 * Loads the bundled `assets/ai/datevision.onnx` and runs inference on-device
 * (CPU), with no network call. The weights are ~1 MB, so this is a cheap
 * companion to the OCR models rather than a second large download.
 */

import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { MAX_LEN } from './vocab';

type OrtModule = typeof import('onnxruntime-react-native');

/**
 * ONNX Runtime is a native module.
 *
 * Importing it at module scope executes its native binding (`…install()`),
 * which is undefined on web and crashes the whole bundle before the first
 * render. Loading it lazily keeps web — and any build without the native
 * module — usable, with the NER pass simply skipped.
 */
function onnxRuntime(): OrtModule {
  if (Platform.OS === 'web') {
    throw new Error('ONNX Runtime is not available on web');
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('onnxruntime-react-native') as OrtModule;
}

export interface OnnxModel {
  run(ids: number[]): Promise<Float32Array>;
  dispose(): Promise<void>;
}

// Metro turns the require into an asset id; expo-asset resolves it to a file.
// There is no typed ES import for a `.onnx` file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const MODEL_ASSET = require('../../../../assets/ai/datevision.onnx') as number;

let cached: OnnxModel | null = null;
let loading: Promise<OnnxModel> | null = null;

/**
 * Reads the packaged model.
 *
 * `downloadAsync()` is a no-op for a bundled asset on a release build and
 * copies the Metro-served file into the cache on a dev build, which is what
 * makes `new File(uri).arrayBuffer()` work in both cases.
 */
async function readModelBytes(): Promise<Uint8Array> {
  const asset = Asset.fromModule(MODEL_ASSET);
  await asset.downloadAsync();

  const uri = asset.localUri ?? asset.uri;
  if (!uri) {
    throw new Error('DateVision model asset could not be resolved');
  }

  // A dev server may still hand back an http URL; fetch it rather than a file.
  if (/^https?:/i.test(uri)) {
    const response = await fetch(uri);
    if (!response.ok) throw new Error(`DateVision model fetch failed (${String(response.status)})`);
    return new Uint8Array(await response.arrayBuffer());
  }

  return new Uint8Array(await new File(uri).arrayBuffer());
}

async function createSession(): Promise<OnnxModel> {
  const { InferenceSession, Tensor } = onnxRuntime();

  const session = await InferenceSession.create(await readModelBytes(), {
    executionProviders: ['cpu'],
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
  });

  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];

  if (!inputName || !outputName) {
    throw new Error('DateVision model has no inputs or outputs');
  }

  return {
    async run(ids: number[]): Promise<Float32Array> {
      if (ids.length !== MAX_LEN) {
        throw new Error(`DateVision model expects ${String(MAX_LEN)} tokens, got ${String(ids.length)}`);
      }

      const input = new Tensor('int64', BigInt64Array.from(ids, (value) => BigInt(value)), [1, MAX_LEN]);

      try {
        const outputs = await session.run({ [inputName]: input });
        const output = outputs[outputName];
        if (!output) throw new Error('DateVision model returned no logits');

        try {
          // The JS bindings type `getData()` as the union of every dtype.
          const data: unknown = await output.getData();
          if (!(data instanceof Float32Array)) {
            throw new Error('DateVision model returned non-float logits');
          }
          return data;
        } finally {
          output.dispose();
        }
      } finally {
        input.dispose();
      }
    },

    async dispose(): Promise<void> {
      cached = null;
      await session.release();
    },
  };
}

/** Loads (once) and returns the NER session. */
export function loadDatevisionModel(): Promise<OnnxModel> {
  if (cached) return Promise.resolve(cached);

  loading ??= createSession()
    .then((model) => {
      cached = model;
      return model;
    })
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });

  return loading;
}

/** Frees the session — used by tests and by a hard app reset. */
export async function disposeDatevisionModel(): Promise<void> {
  if (cached) await cached.dispose();
  cached = null;
  loading = null;
}
