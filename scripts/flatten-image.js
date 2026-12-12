/**
 * Makes screenshot text dark on white, whatever it was drawn on.
 *
 * Tesseract skips whole chat bubbles when light text sits on a coloured
 * background. The median around a pixel is its background, because text covers
 * less than half of any neighbourhood; the distance from it is the text.
 */
const RADIUS = 10; // in half-size pixels, so about 40 px of the screenshot
const CONTRAST = 1.5;

/** Median of a (2 * RADIUS + 1) square around each pixel, via a sliding histogram. */
function medianFilter(src, width, height) {
  const out = new Uint8Array(src.length);
  const half = ((2 * RADIUS + 1) ** 2) >> 1;
  const clampX = (x) => Math.min(width - 1, Math.max(0, x));
  const clampY = (y) => Math.min(height - 1, Math.max(0, y));

  for (let y = 0; y < height; y++) {
    const rows = [];
    for (let dy = -RADIUS; dy <= RADIUS; dy++) rows.push(clampY(y + dy) * width);

    const histogram = new Uint16Array(256);
    for (const row of rows) {
      for (let dx = -RADIUS; dx <= RADIUS; dx++) histogram[src[row + clampX(dx)]]++;
    }
    let median = 0;
    let below = 0; // pixels darker than `median`

    for (let x = 0; x < width; x++) {
      while (below > half) below -= histogram[--median];
      while (below + histogram[median] <= half) below += histogram[median++];
      out[y * width + x] = median;

      const leaving = clampX(x - RADIUS);
      const entering = clampX(x + RADIUS + 1);
      for (const row of rows) {
        const gone = src[row + leaving];
        const added = src[row + entering];
        histogram[gone]--;
        if (gone < median) below--;
        histogram[added]++;
        if (added < median) below++;
      }
    }
  }
  return out;
}

/** RGBA pixels in, 8-bit grey pixels of the same size out. */
function flatten(rgba, width, height) {
  const grey = new Uint8Array(width * height);
  for (let i = 0; i < grey.length; i++) {
    grey[i] = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000;
  }

  const w = Math.max(1, width >> 1);
  const h = Math.max(1, height >> 1);
  const small = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) small[y * w + x] = grey[Math.min(height - 1, y * 2) * width + Math.min(width - 1, x * 2)];
  }
  const background = medianFilter(small, w, h);

  const out = new Uint8Array(grey.length);
  for (let y = 0; y < height; y++) {
    const row = Math.min(h - 1, y >> 1) * w;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      out[i] = Math.max(0, 255 - Math.abs(grey[i] - background[row + Math.min(w - 1, x >> 1)]) * CONTRAST);
    }
  }
  return out;
}

module.exports = { flatten };
