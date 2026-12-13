package expo.modules.tesseractocr

import android.graphics.Bitmap
import kotlin.math.abs

/**
 * Makes screenshot text dark on white, whatever it was drawn on. The same steps
 * as scripts/flatten-image.js, which Expo Go uses: keep the two in step.
 *
 * Tesseract skips whole chat bubbles when light text sits on a coloured
 * background. The median around a pixel is its background, because text covers
 * less than half of any neighbourhood; the distance from it is the text.
 */
internal object ImageFlattener {
  private const val RADIUS = 10

  /** Returns 8-bit grey pixels, one byte each, of the bitmap's size. */
  fun flatten(bitmap: Bitmap): ByteArray {
    val width = bitmap.width
    val height = bitmap.height
    val grey = IntArray(width * height)
    bitmap.getPixels(grey, 0, width, 0, 0, width, height)
    for (i in grey.indices) {
      val c = grey[i]
      grey[i] = ((c shr 16 and 0xff) * 299 + (c shr 8 and 0xff) * 587 + (c and 0xff) * 114) / 1000
    }

    val w = maxOf(1, width / 2)
    val h = maxOf(1, height / 2)
    val small = IntArray(w * h)
    for (y in 0 until h) {
      for (x in 0 until w) {
        small[y * w + x] = grey[minOf(height - 1, y * 2) * width + minOf(width - 1, x * 2)]
      }
    }
    val background = medianFilter(small, w, h)

    val out = ByteArray(width * height)
    for (y in 0 until height) {
      val row = minOf(h - 1, y / 2) * w
      for (x in 0 until width) {
        val i = y * width + x
        val distance = abs(grey[i] - background[row + minOf(w - 1, x / 2)])
        out[i] = maxOf(0, 255 - distance * 3 / 2).toByte()
      }
    }
    return out
  }

  /** Median of a square around each pixel, via a sliding histogram. */
  private fun medianFilter(src: IntArray, width: Int, height: Int): IntArray {
    val out = IntArray(src.size)
    val side = 2 * RADIUS + 1
    val half = side * side / 2
    val rows = IntArray(side)
    val histogram = IntArray(256)

    for (y in 0 until height) {
      for (k in 0 until side) rows[k] = (y + k - RADIUS).coerceIn(0, height - 1) * width
      histogram.fill(0)
      for (row in rows) {
        for (dx in -RADIUS..RADIUS) histogram[src[row + dx.coerceIn(0, width - 1)]]++
      }
      var median = 0
      var below = 0

      for (x in 0 until width) {
        while (below > half) {
          median--
          below -= histogram[median]
        }
        while (below + histogram[median] <= half) {
          below += histogram[median]
          median++
        }
        out[y * width + x] = median

        val leaving = (x - RADIUS).coerceIn(0, width - 1)
        val entering = (x + RADIUS + 1).coerceIn(0, width - 1)
        for (row in rows) {
          val gone = src[row + leaving]
          val added = src[row + entering]
          histogram[gone]--
          if (gone < median) below--
          histogram[added]++
          if (added < median) below++
        }
      }
    }
    return out
  }
}
