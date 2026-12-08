"""Generates golden resolver outputs from the original DateVision code.

Run from the Recall repo root:
    python tests/datevision/fixtures/generate.py
"""

import json
import sys
from datetime import date
from pathlib import Path

SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else r"C:\programing\datevision-v3-auto")
sys.path.insert(0, str(SOURCE))

from datevision_v2.resolver import resolve  # noqa: E402

CASES = [
    # Relative days
    "فردا ساعت ۷:۴۰ بریم کافه",
    "فردا ساعت 7:45 بریم کافه",
    "امروز",
    "فردا",
    "پس فردا ساعت ۹ شب",
    "دیروز ساعت ۸ صبح",
    "tomorrow at 11 pm",
    "today at 00:15",
    "day after tomorrow",
    "yesterday",
    # Weekdays and weeks
    "سه شنبه ساعت 11 صبح",
    "ساعت ۱۱ صبح سه شنبه",
    "هفته بعد پنجشنبه",
    "next Monday at 9 am",
    "last Friday 14:30",
    "next week",
    "next Saturday",
    "last Sunday at 8",
    "this Friday 9:00",
    "جمعه هفته بعد",
    "شنبه این هفته ساعت ۱۰ صبح",
    "روز جمعه",
    "این هفته",
    "مرداد ۱۲",
    # Jalali explicit
    "۱۲ آذر",
    "۱۴ آذر",
    "۱۵ آذر ۱۴۰۵",
    "آذر ۱۵",
    "1405/09/14",
    "۱۵ آذر",
    "30 آذر",
    "31 آذر",
    "۱ فروردین ۱۴۰۵",
    "اسفند ۳۰ ۱۴۰۴",
    "سال ۱۴۰۶",
    "روز ۱۵ ماه ۹",
    "پنجم آذر",
    # Gregorian explicit
    "2026-12-05",
    "2026/12/31 23:59",
    "5 December 2026",
    "December 5, 2026 at 8 pm",
    "december 5",
    "31 december 2026",
    # Year / month offsets
    "ماه بعد",
    "سال بعد",
    "پارسال",
    "last month",
    "this year",
    "ماه گذشته",
    "سال آینده",
    # Clocks
    "ساعت ۱۲ ظهر",
    "ساعت ۱۲ شب",
    "at 12 am",
    "at 12 pm",
    "ساعت ۱۳",
    "ساعت ۱۳:۷۰",
    "ساعت ۰",
    "۱۲:۳۴",
    "فردا ساعت یازده صبح",
    "فردا ساعت ۱۱",
    "فردا ساعت ۱۱:۳۰",
    "فردا ساعت ۱۱:۳۰ صبح",
    "فردا ساعت ۱۱:۳۰ عصر",
    "ساعت ۷ عصر فردا",
    "فردا ساعت ۲۴:۰۰",
    "11 pm",
    "am",
    # Normalisation
    "سه‌شنبه",
    "یک شنبه",
    "دو شنبه",
    "چهارشنبه",
    "پنجشنبه",
    "شنبه",
    "يكشنبه",
    "ساعت ۱۱:۳۰ شب",
    # UI noise
    "Pinned Message #5",
    "last seen at 12:49",
    "آخرین بازدید ۱۴ آذر",
    "@raja1405",
    "22:34",
    "12:49",
    "1436",
    "Message",
    "برای سوپرایز",
    "کی",
    # Conflicts and invalids
    "فردا ۱۵ آذر",
    "فردا هفته بعد",
    "امروز ماه بعد",
    "۱۵ آذر ۱۴۰۵ ساعت ۹ صبح",
    "سه شنبه ۱۴ آذر",
    "پنجشنبه ۱۴ آذر",
    # Longer natural sentences
    "میتونی فردا ساعت ۷ برسی؟",
    "قرارمون ۱۲ آذر ساعت ۵ عصر باشه",
    "are you free next Monday at 9 am?",
    "can we talk tomorrow at 11 pm?",
    "let us go 1405/09/15",
    "برنامه رو بذار ساعت ۷ عصر فردا",
    "9:30 am on 5 December 2026",
    "ساعت ۹:۳۰ صبح شنبه",
    "فردا ساعت ۷:۴۰",
    "فردا ساعت F۰:۷",
]

REFERENCES = [
    "2026-12-05",
    "2026-12-06",
    "2025-01-01",
    "2024-02-29",
    "2026-03-20",
    "2026-07-15",
]


def main() -> None:
    reference_values = [date.fromisoformat(value) for value in REFERENCES]
    rows = []

    for reference in reference_values:
        for text in CASES:
            result = resolve(text, reference)
            rows.append(
                {
                    "text": text,
                    "reference": reference.isoformat(),
                    "expected": {
                        key: result.get(key)
                        for key in (
                            "year",
                            "month",
                            "day",
                            "week_start_date",
                            "time",
                            "day_of_week",
                            "calendar",
                            "date",
                            "status",
                            "inferred_fields",
                            "issues",
                            "hour",
                            "minute",
                            "raw_text",
                        )
                    },
                }
            )

    output = Path(__file__).with_name("resolver-parity.json")
    output.write_text(json.dumps(rows, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {len(rows)} cases to {output}")


if __name__ == "__main__":
    main()
