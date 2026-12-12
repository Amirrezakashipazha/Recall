package expo.modules.tesseractocr

import android.graphics.BitmapFactory
import com.googlecode.tesseract.android.TessBaseAPI
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * On-device OCR for Recall, built on Tesseract (tesseract4android).
 *
 * `recognize` reads the image once per entry in `languages` ("fas+eng", "fas")
 * and returns the lines of each reading, with the box of every word, so the
 * JavaScript side can combine them. Traineddata is read from
 * `<dataDir>/tessdata/`.
 */
class TesseractOcrModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TesseractOcr")

    AsyncFunction("recognize") { imagePath: String, dataDir: String, languages: List<String> ->
      recognize(imagePath, dataDir, languages)
    }
  }

  private fun recognize(imagePath: String, dataDir: String, languages: List<String>): Map<String, Any> {
    val bitmap = BitmapFactory.decodeFile(imagePath)
      ?: throw IllegalArgumentException("could not decode image: $imagePath")
    val width = bitmap.width
    val height = bitmap.height
    val pixels = try {
      ImageFlattener.flatten(bitmap)
    } finally {
      bitmap.recycle()
    }

    return mapOf(
      "width" to width,
      "height" to height,
      "readings" to languages.map { read(pixels, width, height, dataDir, it) },
    )
  }

  private fun read(
    pixels: ByteArray,
    width: Int,
    height: Int,
    dataDir: String,
    language: String,
  ): List<Map<String, Any>> {
    val api = TessBaseAPI()
    try {
      if (!api.init(dataDir, language)) {
        throw IllegalStateException("tesseract init failed for '$language' in $dataDir")
      }
      // Chat bubbles are scattered text, not paragraphs on a page.
      api.setPageSegMode(TessBaseAPI.PageSegMode.PSM_SPARSE_TEXT)
      api.setImage(pixels, width, height, 1, width)
      // setImage only stores the picture. This call runs the recognition that
      // the result iterator reads; without it the iterator has no lines.
      api.getUTF8Text()

      val lines = mutableListOf<Map<String, Any>>()
      val lineLevel = TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE
      val wordLevel = TessBaseAPI.PageIteratorLevel.RIL_WORD
      val iterator = api.resultIterator ?: return lines
      iterator.begin()

      var words = mutableListOf<Map<String, Any>>()
      var line: Map<String, Any>? = null
      fun finishLine() {
        line?.let { if (words.isNotEmpty()) lines.add(it + ("words" to words)) }
        words = mutableListOf()
      }
      do {
        if (line == null || iterator.isAtBeginningOf(lineLevel)) {
          finishLine()
          // getBoundingBox returns an int[] of [left, top, right, bottom], not a Rect.
          line = mapOf(
            "text" to iterator.getUTF8Text(lineLevel)?.trim().orEmpty(),
            "confidence" to iterator.confidence(lineLevel).toDouble(),
            "box" to iterator.getBoundingBox(lineLevel).toList(),
          )
        }
        val text = iterator.getUTF8Text(wordLevel)?.trim().orEmpty()
        if (text.isNotEmpty()) {
          words.add(
            mapOf(
              "text" to text,
              "confidence" to iterator.confidence(wordLevel).toDouble(),
              "box" to iterator.getBoundingBox(wordLevel).toList(),
            )
          )
        }
      } while (iterator.next(wordLevel))
      finishLine()
      iterator.delete()
      return lines
    } finally {
      api.recycle()
    }
  }
}
