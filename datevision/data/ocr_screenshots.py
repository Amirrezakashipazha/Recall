"""Turns screenshots into lines you can label.

1. Put screenshots (png/jpg) in datevision/data/images/
2. python data/ocr_screenshots.py      (needs: pip install easyocr, or run inside the Docker image)
3. Open data/to_label.txt, mark dates with [[ ]] and times with {{ }}, delete lines you don't want,
   then paste the lines into data/seed_examples.txt and run: python data/build_real.py

Lines are OCR output exactly as the app would see it (mistakes included) - that is the point.
"""
import sys
from pathlib import Path

here = Path(__file__).parent
images = sorted(p for p in (here / 'images').glob('*') if p.suffix.lower() in {'.png', '.jpg', '.jpeg', '.webp'})
if not images: sys.exit('No images found in data/images/')
import easyocr
reader = easyocr.Reader(['fa', 'en'], gpu=False)
out = []
for img in images:
    out.append(f'# --- {img.name}')
    for _box, text, _score in sorted(reader.readtext(str(img)), key=lambda r: min(p[1] for p in r[0])):
        if text.strip(): out.append(text.strip())
(here / 'to_label.txt').write_text('\n'.join(out) + '\n', encoding='utf-8')
print(f'{len(images)} image(s) -> data/to_label.txt')
