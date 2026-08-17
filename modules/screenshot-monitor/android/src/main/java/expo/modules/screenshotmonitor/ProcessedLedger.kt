package expo.modules.screenshotmonitor

import android.content.Context
import android.content.SharedPreferences

/**
 * Durable record of "how far Recall has already got" through MediaStore.
 *
 * Android routinely kills the app, so realtime ContentObserver events alone are
 * not enough — the catch-up scan replays everything newer than these markers.
 */
internal class ProcessedLedger(context: Context) {

  private val prefs: SharedPreferences =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  var lastProcessedMediaStoreId: Long
    get() = prefs.getLong(KEY_LAST_ID, 0L)
    private set(value) = prefs.edit().putLong(KEY_LAST_ID, value).apply()

  /** Epoch milliseconds. */
  var lastProcessedTimestamp: Long
    get() = prefs.getLong(KEY_LAST_TIMESTAMP, 0L)
    private set(value) = prefs.edit().putLong(KEY_LAST_TIMESTAMP, value).apply()

  val isSeeded: Boolean
    get() = prefs.contains(KEY_LAST_TIMESTAMP)

  /**
   * On the very first run we deliberately start from "now" instead of importing
   * the user's whole photo history. Recall is about what you capture from here on.
   */
  fun seed(latestId: Long, nowMs: Long) {
    prefs.edit()
      .putLong(KEY_LAST_ID, latestId)
      .putLong(KEY_LAST_TIMESTAMP, nowMs - SEED_GRACE_MS)
      .apply()
  }

  fun isProcessed(id: Long): Boolean = processedIds().contains(id.toString())

  fun markProcessed(id: Long, createdAtMs: Long) {
    val ids = processedIds().toMutableSet()
    ids.add(id.toString())

    val trimmed =
      if (ids.size <= MAX_TRACKED_IDS) ids
      else ids.sortedByDescending { it.toLongOrNull() ?: 0L }
        .take(MAX_TRACKED_IDS)
        .toMutableSet()

    prefs.edit()
      .putStringSet(KEY_PROCESSED_IDS, trimmed)
      .putLong(KEY_LAST_ID, maxOf(lastProcessedMediaStoreId, id))
      .putLong(KEY_LAST_TIMESTAMP, maxOf(lastProcessedTimestamp, createdAtMs))
      .apply()
  }

  fun reset() = prefs.edit().clear().apply()

  private fun processedIds(): Set<String> =
    prefs.getStringSet(KEY_PROCESSED_IDS, emptySet()) ?: emptySet()

  private companion object {
    const val PREFS_NAME = "recall.screenshot-monitor"
    const val KEY_LAST_ID = "lastProcessedMediaStoreId"
    const val KEY_LAST_TIMESTAMP = "lastProcessedTimestamp"
    const val KEY_PROCESSED_IDS = "processedIds"

    /** Look slightly into the past on first seed so a screenshot taken during
     *  onboarding is not missed by a second-level clock rounding. */
    const val SEED_GRACE_MS = 60_000L
    const val MAX_TRACKED_IDS = 800
  }
}
