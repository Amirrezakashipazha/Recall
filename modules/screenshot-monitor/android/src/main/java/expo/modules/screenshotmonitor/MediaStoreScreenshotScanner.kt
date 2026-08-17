package expo.modules.screenshotmonitor

import android.content.ContentUris
import android.content.Context
import android.os.Build
import android.provider.MediaStore
import android.util.DisplayMetrics
import android.view.WindowManager
import java.io.File
import java.util.Locale
import kotlin.math.abs

internal data class DetectedScreenshot(
  val id: Long,
  val contentUri: String,
  val localUri: String?,
  val displayName: String?,
  val mimeType: String?,
  val width: Int,
  val height: Int,
  val byteSize: Long,
  val createdAtMs: Long,
  val albumName: String?,
  val confidence: Double,
  val source: String,
)

/**
 * Reads MediaStore and decides which of the newest images are actually
 * screenshots.
 *
 * Deliberately conservative: a plain photo must never be classified as a
 * screenshot, so every positive needs a real signal (system path, folder name,
 * file name, or an exact screen-sized PNG).
 */
internal class MediaStoreScreenshotScanner(private val context: Context) {

  fun latestImageId(): Long {
    queryImages(sinceId = 0L, sinceMs = 0L, useMarkers = false)?.use { cursor ->
      val idIndex = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
      if (cursor.moveToFirst()) return cursor.getLong(idIndex)
    }
    return 0L
  }

  /**
   * Returns screenshots newer than the supplied markers, newest first.
   * `limit` bounds the result, not the scan window.
   */
  fun findScreenshotsSince(sinceId: Long, sinceMs: Long, limit: Int): List<DetectedScreenshot> {
    val results = mutableListOf<DetectedScreenshot>()

    queryImages(sinceId, sinceMs, useMarkers = true)?.use { cursor ->
      val idIndex = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
      val nameIndex = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
      val mimeIndex = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.MIME_TYPE)
      val widthIndex = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.WIDTH)
      val heightIndex = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.HEIGHT)
      val sizeIndex = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.SIZE)
      val addedIndex = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED)
      val takenIndex = cursor.getColumnIndex(MediaStore.Images.Media.DATE_TAKEN)
      val bucketIndex = cursor.getColumnIndex(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)
      val dataIndex = cursor.getColumnIndex(MediaStore.Images.Media.DATA)
      val relativeIndex =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          cursor.getColumnIndex(MediaStore.Images.Media.RELATIVE_PATH)
        } else {
          -1
        }

      var scanned = 0
      while (cursor.moveToNext() && results.size < limit && scanned < MAX_ROWS_SCANNED) {
        scanned++

        val id = cursor.getLong(idIndex)
        val displayName = cursor.getStringOrNull(nameIndex)
        val mimeType = cursor.getStringOrNull(mimeIndex)
        val width = cursor.getInt(widthIndex)
        val height = cursor.getInt(heightIndex)
        val bucket = if (bucketIndex >= 0) cursor.getStringOrNull(bucketIndex) else null
        val data = if (dataIndex >= 0) cursor.getStringOrNull(dataIndex) else null
        val relativePath = if (relativeIndex >= 0) cursor.getStringOrNull(relativeIndex) else null

        val verdict = classify(displayName, relativePath, data, bucket, mimeType, width, height)
          ?: continue

        val dateTaken = if (takenIndex >= 0) cursor.getLong(takenIndex) else 0L
        val createdAtMs =
          if (dateTaken > 0L) dateTaken else cursor.getLong(addedIndex) * 1000L

        results.add(
          DetectedScreenshot(
            id = id,
            contentUri = ContentUris.withAppendedId(
              MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
              id
            ).toString(),
            localUri = readableFileUri(data),
            displayName = displayName,
            mimeType = mimeType,
            width = width,
            height = height,
            byteSize = cursor.getLong(sizeIndex),
            createdAtMs = createdAtMs,
            albumName = bucket,
            confidence = verdict.first,
            source = verdict.second,
          )
        )
      }
    }

    return results
  }

  /** Creation time of a single asset, used when the JS side reports it processed. */
  fun createdAtForId(id: Long): Long? = runCatching {
    context.contentResolver.query(
      ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id),
      arrayOf(MediaStore.Images.Media.DATE_ADDED, MediaStore.Images.Media.DATE_TAKEN),
      null,
      null,
      null,
    )?.use { cursor ->
      if (!cursor.moveToFirst()) return@use null
      val taken = cursor.getLong(1)
      if (taken > 0L) taken else cursor.getLong(0) * 1000L
    }
  }.getOrNull()

  // ---------------------------------------------------------------- querying

  private fun queryImages(sinceId: Long, sinceMs: Long, useMarkers: Boolean) =
    runCatching {
      val projection = mutableListOf(
        MediaStore.Images.Media._ID,
        MediaStore.Images.Media.DISPLAY_NAME,
        MediaStore.Images.Media.MIME_TYPE,
        MediaStore.Images.Media.WIDTH,
        MediaStore.Images.Media.HEIGHT,
        MediaStore.Images.Media.SIZE,
        MediaStore.Images.Media.DATE_ADDED,
        MediaStore.Images.Media.DATE_TAKEN,
        MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
        MediaStore.Images.Media.DATA,
      ).also {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          it.add(MediaStore.Images.Media.RELATIVE_PATH)
        }
      }.toTypedArray()

      val selection = if (useMarkers) {
        "${MediaStore.Images.Media._ID} > ? OR ${MediaStore.Images.Media.DATE_ADDED} >= ?"
      } else {
        null
      }
      val selectionArgs = if (useMarkers) {
        arrayOf(sinceId.toString(), (sinceMs / 1000L).toString())
      } else {
        null
      }

      context.contentResolver.query(
        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
        projection,
        selection,
        selectionArgs,
        "${MediaStore.Images.Media._ID} DESC",
      )
    }.getOrNull()

  // ------------------------------------------------------------ classifying

  /** @return confidence to detection-source, or `null` when this is not a screenshot. */
  private fun classify(
    displayName: String?,
    relativePath: String?,
    data: String?,
    bucket: String?,
    mimeType: String?,
    width: Int,
    height: Int,
  ): Pair<Double, String>? {
    val pathBlob = listOfNotNull(relativePath, data)
      .joinToString("/")
      .lowercase(Locale.ROOT)

    if (PATH_KEYWORDS.any { pathBlob.contains(it) }) return 0.97 to "path"

    val folder = bucket?.lowercase(Locale.ROOT)?.trim()
    if (folder != null) {
      if (PATH_KEYWORDS.any { folder.contains(it) }) return 0.95 to "path"
      if (LOCALIZED_SCREENSHOT_FOLDERS.contains(folder)) return 0.92 to "path"
    }

    val name = displayName?.lowercase(Locale.ROOT)
    if (name != null && PATH_KEYWORDS.any { name.contains(it) }) return 0.88 to "filename"
    if (name != null && FILENAME_PATTERN.containsMatchIn(name)) return 0.82 to "filename"

    // Last resort: a PNG that is exactly the size of this device's screen and is
    // not sitting in a camera/download folder is almost certainly a screenshot.
    val isPng = mimeType?.lowercase(Locale.ROOT)?.contains("png") == true
    val inNeutralFolder = folder == null || !NON_SCREENSHOT_FOLDERS.contains(folder)
    if (isPng && inNeutralFolder && matchesScreenSize(width, height)) {
      return 0.62 to "dimensions"
    }

    return null
  }

  private fun matchesScreenSize(width: Int, height: Int): Boolean {
    if (width <= 0 || height <= 0) return false
    val (screenWidth, screenHeight) = screenSize
    if (screenWidth <= 0 || screenHeight <= 0) return false

    fun near(value: Int, reference: Int): Boolean =
      abs(value - reference) <= maxOf(4, (reference * 0.02).toInt())

    return (near(width, screenWidth) && near(height, screenHeight)) ||
      (near(width, screenHeight) && near(height, screenWidth))
  }

  private val screenSize: Pair<Int, Int> by lazy {
    runCatching {
      val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val bounds = windowManager.currentWindowMetrics.bounds
        bounds.width() to bounds.height()
      } else {
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        windowManager.defaultDisplay.getRealMetrics(metrics)
        metrics.widthPixels to metrics.heightPixels
      }
    }.getOrDefault(0 to 0)
  }

  private fun readableFileUri(data: String?): String? {
    if (data.isNullOrBlank()) return null
    return runCatching {
      val file = File(data)
      if (file.exists() && file.canRead()) "file://$data" else null
    }.getOrNull()
  }

  private fun android.database.Cursor.getStringOrNull(index: Int): String? =
    if (index >= 0 && !isNull(index)) getString(index) else null

  private companion object {
    const val MAX_ROWS_SCANNED = 2_000

    val PATH_KEYWORDS = listOf(
      "screenshot",
      "screen_shot",
      "screen-shot",
      "screencapture",
      "screen_capture",
      "screen-capture",
      "scrnshot",
      "screencap",
    )

    val FILENAME_PATTERN = Regex("^(img_)?scr(een)?[ _-]?(shot|cap|capture)")

    /**
     * OEMs localise the screenshot album, so folder names alone must not be an
     * English-only check.
     */
    val LOCALIZED_SCREENSHOT_FOLDERS = setOf(
      "screenshots",
      "capturas de pantalla",
      "capturas de tela",
      "captures d'écran",
      "capture d'écran",
      "bildschirmfotos",
      "bildschirmaufnahmen",
      "schermafbeeldingen",
      "zrzuty ekranu",
      "screenshot-uri",
      "ekran görüntüleri",
      "снимки экрана",
      "скриншоты",
      "لقطات الشاشة",
      "צילומי מסך",
      "スクリーンショット",
      "屏幕截图",
      "截屏",
      "截图",
      "螢幕截圖",
      "스크린샷",
      "ภาพหน้าจอ",
      "ảnh chụp màn hình",
      "istantanee schermo",
      "schermate",
    )

    val NON_SCREENSHOT_FOLDERS = setOf(
      "camera",
      "dcim",
      "download",
      "downloads",
      "pictures",
      "whatsapp images",
      "telegram",
      "instagram",
      "messenger",
      "restored",
    )
  }
}
