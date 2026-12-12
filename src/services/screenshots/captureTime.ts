/**
 * When a picked image was taken, or `null` when nothing says so.
 *
 * "Tomorrow" in a week-old screenshot is in the past, so a manual upload must
 * not be read as if it was captured now. Phones write the moment into the file
 * name ("Screenshot_20261212_193219") and often into EXIF.
 */
export function captureTimeOf(
  fileName?: string | null,
  exif?: Record<string, unknown> | null,
  now = Date.now()
): number | null {
  const sources = [exif?.DateTimeOriginal, exif?.DateTimeDigitized, exif?.DateTime, fileName];

  for (const source of sources) {
    if (typeof source !== 'string') continue;
    const m =
      /(?<!\d)(20\d{2})[-_:.]?(\d{2})[-_:.]?(\d{2})[-_ T.]+(?:at[ _])?(\d{2})[-_:.]?(\d{2})[-_:.]?(\d{2})/.exec(source);
    if (!m) continue;
    const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
    const date = new Date(year, month - 1, day, hour, minute, second);
    const valid = date.getMonth() === month - 1 && date.getDate() === day && hour < 24 && minute < 60;
    if (valid && date.getTime() <= now) return date.getTime();
  }
  return null;
}
