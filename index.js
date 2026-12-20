import 'expo-router/entry';
import { AppRegistry, Platform } from 'react-native';

import { analyseInBackground, answerInBackground } from './src/services/bootstrap';

// Started by ScreenshotAnalyseService, possibly with no screen, so it is
// registered here and not by a route.
if (Platform.OS === 'android') {
  AppRegistry.registerHeadlessTask('RecallAnalyse', () => ({ assetId, analyse }) =>
    assetId ? answerInBackground(assetId, analyse) : analyseInBackground()
  );
}
