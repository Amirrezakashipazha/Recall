"""Builds data/real.jsonl from data/seed_examples.txt (+ keeps any lines already in real.jsonl
that are not from the seed file). Run: python data/build_real.py"""
import json, re, sys
from pathlib import Path
here = Path(__file__).parent; sys.path.insert(0, str(here.parent))
from datevision_v2.resolver import normalize

def convert(line):
    marked = line.replace('[[', '§').replace(']]', '§').replace('{{', '¤').replace('}}', '¤')
    raw = normalize(marked); text = ''; ents = []; active = None; start = 0
    for c in raw:
        if c in '§¤':
            if active is None: active = 'DATE' if c == '§' else 'TIME'; start = len(text)
            else: ents.append([start, len(text), active]); active = None
        else: text += c
    assert active is None, line
    return {'text': text, 'entities': ents}

rows = [convert(l.strip()) for l in (here / 'seed_examples.txt').read_text(encoding='utf-8').splitlines() if l.strip() and not l.startswith('#')]
(here / 'real.jsonl').write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows), encoding='utf-8')
print(len(rows), 'examples written to data/real.jsonl')
