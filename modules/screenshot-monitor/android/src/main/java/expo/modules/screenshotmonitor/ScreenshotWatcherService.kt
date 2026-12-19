package expo.modules.screenshotmonitor

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.MediaStore
import androidx.core.content.ContextCompat

/**
 * Keeps watching for screenshots while the app is closed.
 *
 * Android only lets a process stay alive like this as a foreground service, so
 * it shows a permanent notification. The service itself reads nothing: for each
 * new screenshot it starts [ScreenshotAnalyseService], which runs the same
 * JavaScript queue the open app uses.
 */
class ScreenshotWatcherService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var observer: ContentObserver? = null
  /** The newest screenshot already handed over, so one that fails is not retried forever. */
  private var lastHandedOver = 0L

  private val handOver = Runnable {
    runCatching {
      val ledger = ProcessedLedger(this)
      val newest = MediaStoreScreenshotScanner(this)
        .findScreenshotsSince(ledger.lastProcessedMediaStoreId, ledger.lastProcessedTimestamp, BATCH)
        .filterNot { ledger.isProcessed(it.id) }
        .maxOfOrNull { it.id }
      if (newest != null && newest > lastHandedOver) {
        startService(Intent(this, ScreenshotAnalyseService::class.java))
        lastHandedOver = newest
      }
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    val contentObserver = object : ContentObserver(handler) {
      override fun onChange(selfChange: Boolean, uri: Uri?) = schedule()
    }
    contentResolver.registerContentObserver(
      MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
      /* notifyForDescendants = */ true,
      contentObserver,
    )
    observer = contentObserver
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val shown = runCatching { showNotification() }.isSuccess
    if (!shown) {
      stopSelf()
      return START_NOT_STICKY
    }
    // Screenshots taken while nothing was watching.
    schedule()
    return START_STICKY
  }

  override fun onDestroy() {
    handler.removeCallbacks(handOver)
    observer?.let { contentResolver.unregisterContentObserver(it) }
    observer = null
    super.onDestroy()
  }

  /** One screenshot sends several notifications, so wait for them to settle. */
  private fun schedule() {
    handler.removeCallbacks(handOver)
    handler.postDelayed(handOver, SETTLE_MS)
  }

  private fun showNotification() {
    val prefs = preferences(this)
    val title = prefs.getString(KEY_TITLE, null) ?: "Recall"
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, title, NotificationManager.IMPORTANCE_LOW)
      )
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }

    packageManager.getLaunchIntentForPackage(packageName)?.let {
      builder.setContentIntent(PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE))
    }
    val notification = builder
      .setSmallIcon(android.R.drawable.ic_menu_gallery)
      .setContentTitle(title)
      .setContentText(prefs.getString(KEY_TEXT, null))
      .setOngoing(true)
      .build()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  companion object {
    private const val PREFS_NAME = "recall.screenshot-watcher"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_TITLE = "title"
    private const val KEY_TEXT = "text"
    private const val CHANNEL_ID = "recall-watching"
    private const val NOTIFICATION_ID = 4201
    private const val SETTLE_MS = 1500L
    private const val BATCH = 10

    private fun preferences(context: Context) =
      context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun enable(context: Context, title: String, text: String) {
      preferences(context).edit()
        .putBoolean(KEY_ENABLED, true)
        .putString(KEY_TITLE, title)
        .putString(KEY_TEXT, text)
        .apply()
      resume(context)
    }

    fun disable(context: Context) {
      preferences(context).edit().putBoolean(KEY_ENABLED, false).apply()
      context.stopService(Intent(context, ScreenshotWatcherService::class.java))
    }

    /** Starts the service again if the user still has it on. */
    fun resume(context: Context) {
      if (!preferences(context).getBoolean(KEY_ENABLED, false)) return
      // Android refuses this from the background; the next launch tries again.
      runCatching {
        ContextCompat.startForegroundService(
          context,
          Intent(context, ScreenshotWatcherService::class.java),
        )
      }
    }
  }
}

/** Brings the watcher back after a restart of the phone or an update of the app. */
class ScreenshotBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED ||
      intent.action == Intent.ACTION_MY_PACKAGE_REPLACED
    ) {
      ScreenshotWatcherService.resume(context)
    }
  }
}
