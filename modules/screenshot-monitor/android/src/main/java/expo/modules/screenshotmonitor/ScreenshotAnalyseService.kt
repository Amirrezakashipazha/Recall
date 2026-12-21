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
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // A button on a custom notification does not remove it by itself.
    intent?.getStringExtra(AskNotification.EXTRA_ASSET_ID)?.let { AskNotification.dismiss(this, it) }
    return super.onStartCommand(intent, flags, startId)
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig {
    val data = Arguments.createMap()
    // Present when the user answered a notification, absent for a new screenshot.
    intent?.getStringExtra(AskNotification.EXTRA_ASSET_ID)?.let {
      data.putString(AskNotification.EXTRA_ASSET_ID, it)
      data.putBoolean(
        AskNotification.EXTRA_ANALYSE,
        intent.getBooleanExtra(AskNotification.EXTRA_ANALYSE, false),
      )
    }
    return HeadlessJsTaskConfig(
      "RecallAnalyse",
      data,
      TIMEOUT_MS,
      /* isAllowedInForeground = */ true,
    )
  }

  private companion object {
    const val TIMEOUT_MS = 5 * 60_000L
  }
}
