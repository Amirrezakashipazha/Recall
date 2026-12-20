package expo.modules.screenshotmonitor

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs the JavaScript task "RecallAnalyse" without a screen, then stops, which
 * lets the phone sleep again. The task is registered in index.js.
 */
class ScreenshotAnalyseService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    HeadlessJsTaskConfig(
      "RecallAnalyse",
      Arguments.createMap(),
      TIMEOUT_MS,
      /* isAllowedInForeground = */ true,
    )

  private companion object {
    const val TIMEOUT_MS = 5 * 60_000L
  }
}
