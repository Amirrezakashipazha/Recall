package expo.modules.screenshotmonitor

import android.Manifest
import android.app.ActivityManager
import android.content.Context
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import androidx.core.os.bundleOf
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Watches MediaStore for new screenshots and pushes them to JavaScript.
 *
 * Two discovery paths, because Android gives no guarantee the process stays
 * alive:
 *  1. realtime — a ContentObserver on the images collection, and
 *  2. catch-up — a marker-based rescan on start and on every foreground.
 */
class ScreenshotMonitorModule : Module() {

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val ledger by lazy { ProcessedLedger(context) }
  private val scanner by lazy { MediaStoreScreenshotScanner(context) }

  private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
  private val scanLock = Any()
  private val emitted = LinkedHashSet<Long>()

  private var observer: ContentObserver? = null
  private var debounceJob: Job? = null

  @Volatile
  private var isRunning = false

  override fun definition() = ModuleDefinition {
    Name("ScreenshotMonitor")

    Events("onScreenshotDetected", "onStatusChanged")

    AsyncFunction("start") {
      if (hasMediaPermission()) {
        if (!ledger.isSeeded) {
          // Start the clock at install time — Recall organises what you capture
          // from now on, it does not import your photo history.
          ledger.seed(scanner.latestImageId(), System.currentTimeMillis())
        }

        registerObserver()
        isRunning = true
        launchScan()
      }
      emitStatus()
    }

    AsyncFunction("stop") {
      isRunning = false
      debounceJob?.cancel()
      unregisterObserver()
      emitStatus()
    }

    // Android only: detection that carries on while the app is closed.
    AsyncFunction("startWatching") { title: String, text: String ->
      if (hasMediaPermission()) ScreenshotWatcherService.enable(context, title, text)
    }

    AsyncFunction("stopWatching") {
      ScreenshotWatcherService.disable(context)
    }

    // Android only: a question whose buttons show without expanding it.
    AsyncFunction("showQuestion") { assetId: String, channelId: String, title: String, yes: String, no: String, rtl: Boolean ->
      AskNotification.show(context, assetId, channelId, title, yes, no, rtl)
    }

    AsyncFunction("dismissQuestion") { assetId: String ->
      AskNotification.dismiss(context, assetId)
    }

    AsyncFunction("getStatus") {
      currentStatus()
    }

    AsyncFunction("getRecentUnprocessedScreenshots") { limit: Int ->
      if (!hasMediaPermission()) {
        return@AsyncFunction emptyList<Bundle>()
      }
      collectUnprocessed(limit.coerceIn(1, 200)).map { it.toBundle() }
    }

    AsyncFunction("markProcessed") { id: String ->
      val numericId = id.toLongOrNull() ?: return@AsyncFunction
      val createdAt = scanner.createdAtForId(numericId) ?: System.currentTimeMillis()
      ledger.markProcessed(numericId, createdAt)
    }

    AsyncFunction("resetProcessedState") {
      ledger.reset()
      synchronized(emitted) { emitted.clear() }
    }

    OnActivityEntersForeground {
      if (isRunning) {
        launchScan()
      }
    }

    OnDestroy {
      isRunning = false
      unregisterObserver()
      runCatching { scope.cancel() }
    }
  }

  // ------------------------------------------------------------- observation

  private fun registerObserver() {
    if (observer != null) return

    val contentObserver = object : ContentObserver(Handler(Looper.getMainLooper())) {
      override fun onChange(selfChange: Boolean, uri: Uri?) {
        super.onChange(selfChange, uri)
        scheduleScan()
      }
    }

    val registered = runCatching {
      context.contentResolver.registerContentObserver(
        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
        /* notifyForDescendants = */ true,
        contentObserver,
      )
    }.isSuccess

    if (registered) observer = contentObserver
  }

  private fun unregisterObserver() {
    observer?.let { runCatching { context.contentResolver.unregisterContentObserver(it) } }
    observer = null
  }

  /**
   * MediaStore fires several notifications for one screenshot (file created,
   * then metadata filled in), so collapse a burst into a single scan.
   */
  private fun scheduleScan() {
    debounceJob?.cancel()
    debounceJob = scope.launch {
      delay(DEBOUNCE_MS)
      scanAndEmit()
    }
  }

  /** Fire-and-forget rescan; returns Unit rather than the `Job` from `scope.launch`. */
  private fun launchScan() {
    scope.launch { scanAndEmit() }
  }

  private fun scanAndEmit() {
    if (!isRunning || !hasMediaPermission()) return

    val fresh = synchronized(scanLock) {
      collectUnprocessed(REALTIME_BATCH).filter { markEmitted(it.id) }
    }

    fresh.forEach { screenshot ->
      runCatching { sendEvent("onScreenshotDetected", screenshot.toBundle()) }
    }
  }

  /** Screenshots newer than the ledger markers that are not yet processed, oldest first. */
  private fun collectUnprocessed(limit: Int): List<DetectedScreenshot> =
    scanner
      .findScreenshotsSince(
        sinceId = ledger.lastProcessedMediaStoreId,
        sinceMs = ledger.lastProcessedTimestamp,
        limit = limit,
      )
      .filterNot { ledger.isProcessed(it.id) }
      .sortedBy { it.createdAtMs }

  private fun markEmitted(id: Long): Boolean = synchronized(emitted) {
    if (!emitted.add(id)) return@synchronized false
    while (emitted.size > MAX_EMITTED) {
      val iterator = emitted.iterator()
      if (!iterator.hasNext()) break
      iterator.next()
      iterator.remove()
    }
    true
  }

  // ------------------------------------------------------------------ status

  private fun currentStatus(): String = when {
    !hasMediaPermission() -> "permission_required"
    isBackgroundRestricted() -> "background_restricted"
    isRunning -> "active"
    else -> "paused"
  }

  private fun emitStatus() {
    runCatching { sendEvent("onStatusChanged", bundleOf("status" to currentStatus())) }
  }

  private fun hasMediaPermission(): Boolean {
    val permission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      Manifest.permission.READ_MEDIA_IMAGES
    } else {
      Manifest.permission.READ_EXTERNAL_STORAGE
    }
    return ContextCompat.checkSelfPermission(context, permission) ==
      PackageManager.PERMISSION_GRANTED
  }

  /**
   * Android 9+ lets the user (or the OEM) put an app in a bucket where it gets
   * no background execution at all. Recall reports that honestly instead of
   * pretending monitoring is live.
   */
  private fun isBackgroundRestricted(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false
    return runCatching {
      val activityManager =
        context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      activityManager.isBackgroundRestricted
    }.getOrDefault(false)
  }

  // ---------------------------------------------------------------- mapping

  private fun DetectedScreenshot.toBundle(): Bundle = bundleOf(
    "id" to id.toString(),
    "uri" to contentUri,
    "localUri" to localUri,
    "createdAt" to createdAtMs.toDouble(),
    "width" to width,
    "height" to height,
    "fileName" to displayName,
    "mimeType" to mimeType,
    "byteSize" to byteSize.toDouble(),
    "albumName" to albumName,
    "detectionConfidence" to confidence,
    "detectionSource" to source,
  )

  private companion object {
    const val DEBOUNCE_MS = 400L
    const val REALTIME_BATCH = 10
    const val MAX_EMITTED = 300
  }
}
