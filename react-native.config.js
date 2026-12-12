/**
 * onnxruntime-react-native ships a `unimodule.json`, so Expo autolinking treats it
 * as an Expo module and skips it. Without this entry `NativeModules.Onnxruntime`
 * is null and the app crashes on launch.
 */
module.exports = {
  dependencies: {
    'onnxruntime-react-native': {
      platforms: {
        android: {
          packageImportPath: 'import ai.onnxruntime.reactnative.OnnxruntimePackage;',
          packageInstance: 'new OnnxruntimePackage()',
        },
      },
    },
  },
};
