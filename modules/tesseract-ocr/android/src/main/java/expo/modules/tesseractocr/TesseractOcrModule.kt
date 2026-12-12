package expo.modules.tesseractocr

import android.graphics.BitmapFactory
import com.googlecode.tesseract.android.TessBaseAPI
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * On-device OCR for Recall, built on Tesseract (tesseract4android).
 *
 * `recognize` returns one entry per text line with its pixel box, so the
 * JavaScript side can reason about columns and separators like the Python
 * pipeline does. Traineddata is read from `<dataDir>/tessdata/`.
 */
class TesseractOcrModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TesseractOcr")

    AsyncFunction("recognize") { imagePath: String, dataDir: String, languages: String ->
      recognize(imagePath, dataDir, languages)
    }
  }

  private fun recognize(imagePath: String, dataDir: String, languages: String): Map<String, Any> {
    val bitmap = BitmapFactory.decodeFile(imagePath)
      ?: throw IllegalArgumentException("could not decode image: $imagePath")

    val api = TessBaseAPI()
    try {
      if (!api.init(dataDir, languages)) {
        throw IllegalStateException("tesseract init failed for '$languages' in $dataDir")
      }
      api.setPageSegMode(TessBaseAPI.PageSegMode.PSM_AUTO)
      api.setImage(bitmap)
      // setImage only stores the picture. This call runs the recognition that
      // the result iterator reads; without it the iterator has no lines.
      api.getUTF8Text()

      val lines = mutableListOf<Map<String, Any>>()
      val level = TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE
      val iterator = api.resultIterator
      if (iterator != null) {
        iterator.begin()
        do {
          val text = iterator.getUTF8Text(level)?.trim().orEmpty()
          if (text.isNotEmpty()) {
            // getBoundingBox returns an int[] of [left, top, right, bottom], not a Rect.
            val box = iterator.getBoundingBox(level)
            lines.add(
              mapOf(
                "text" to text,
                "confidence" to iterator.confidence(level).toDouble(),
                "box" to listOf(box[0], box[1], box[2], box[3]),
              )
            )
          }
        } while (iterator.next(level))
        iterator.delete()
      }

      return mapOf(
        "width" to bitmap.width,
        "height" to bitmap.height,
        "lines" to lines,
      )
    } finally {
      api.recycle()
      bitmap.recycle()
    }
  }
}
