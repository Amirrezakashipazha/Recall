import { bounds, type AnalyseResult, type Candidate, type OcrRow } from './analyse';
import { namesDay } from './dayWording';

/** How far up a chat a time may look for its day: "پس فردا؟" / "آره" / "ساعت 5". */
const CHAT_REACH = 3;

/**
 * Gives a time without a day the day written near it.
 *
 * OCR returns one row per line, so "پس فردا" and "ساعت 18" of the same message
 * arrive apart, and the time would otherwise fall back to today.
 */
export function shareDay(result: AnalyseResult, rows: OcrRow[], isChat: boolean): AnalyseResult {
  const candidates = result.candidates;
  if (!candidates || candidates.length < 2) return result;

  const tops = rows.map(([box]) => bounds(box)[1]).sort((a, b) => a - b);
  const top = (c: Candidate) => bounds(c.bbox)[1];
  const position = (c: Candidate) => tops.indexOf(top(c));
  const height = (c: Candidate) => bounds(c.bbox)[3] - top(c);
  const hasTime = (c: Candidate) => c.time != null || Boolean(c.time_candidates?.length);

  const days = candidates.filter((c) => c.date && namesDay(c.normalized_text));

  const shared = candidates.map((candidate) => {
    if (!hasTime(candidate) || namesDay(candidate.normalized_text)) return candidate;

    const above = days.filter((d) => top(d) <= top(candidate)).pop();
    const below = days.find((d) => top(d) > top(candidate));
    // The line right below belongs to the same message: "ساعت 18 جلسه" / "فردا".
    const touching =
      below && top(below) - bounds(candidate.bbox)[3] < Math.max(height(below), height(candidate));

    let source: Candidate | undefined;
    if (above && (!isChat || position(candidate) - position(above) <= CHAT_REACH)) source = above;
    else if (below && (!isChat || touching)) source = below;
    if (!source) return candidate;

    const { year, month, day, week_start_date, day_of_week, calendar, date } = source;
    return {
      ...candidate,
      ...{ year, month, day, week_start_date, day_of_week, calendar, date },
      normalized_text: `${candidate.normalized_text} ${date}`,
      raw_text: `${source.raw_text} ${candidate.raw_text}`,
    };
  });
  return { ...result, candidates: shared };
}
