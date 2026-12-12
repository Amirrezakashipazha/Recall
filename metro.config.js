// Learn more https://docs.expo.io/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const { handleDevOcr } = require('./scripts/dev-ocr');

const config = getDefaultConfig(__dirname);

// expo-sqlite's web backend imports its wa-sqlite build as `./wa-sqlite.wasm`.
// Metro only indexes files whose extension it knows, so without this the import
// fails to resolve even though the file is sitting in node_modules.
config.resolver.assetExts.push('wasm');

// On-device DateVision: the NER model (ONNX) and Tesseract language data ship as assets.
config.resolver.assetExts.push('onnx', 'traineddata');

// That same backend talks to its worker through SharedArrayBuffer, which the
// browser only hands to cross-origin-isolated documents. These headers isolate
// the dev server; a deployed export needs the host to send them too.
config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  // Expo Go has no native OCR, so this computer reads the text for it.
  if (handleDevOcr(req, res)) return;
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  return middleware(req, res, next);
};

module.exports = withNativeWind(config, { input: './src/global.css' });
