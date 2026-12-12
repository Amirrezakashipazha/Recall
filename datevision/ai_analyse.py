"""V4 batch inference: conservative chat context and bounded OCR retry."""
import argparse
import json
import re
from collections import Counter
from datetime import date
from pathlib import Path
from datevision_v2.resolver import normalize, resolve, MONTHS, EN_MONTHS

MONTH = '|'.join(map(re.escape, MONTHS + EN_MONTHS))
DATE_ONLY = re.compile(rf'(?:\d{{1,2}}\s+(?:{MONTH})(?:\s+\d{{4}})?|(?:{MONTH})\s+\d{{1,2}}(?:,?\s+\d{{4}})?|\d{{4}}[-/]\d{{1,2}}[-/]\d{{1,2}})')
CLOCK = re.compile(r'(?<![\w:])([0-9]{1,2}):([0-9]{2})(?![\w:])')
TIME_TOKEN = re.compile(r'(?<!\w)(?:ساعت|at)\s+([\w:;]+)')
PERIOD = re.compile(r'(?<!\w)(?:صبح|عصر|شب|ظهر|am|pm|morning|evening|afternoon)(?!\w)')


def bounds(box):
    return min(p[0] for p in box), min(p[1] for p in box), max(p[0] for p in box), max(p[1] for p in box)


def valid_clocks(text):
    return {(int(m[1]), int(m[2])) for m in CLOCK.finditer(normalize(text)) if int(m[1]) < 24 and int(m[2]) < 60}


def suspicious(text):
    s = normalize(text)
    m = TIME_TOKEN.search(s)
    if not m: return False
    token = m[1]
    return (':' in token or ';' in token) and not valid_clocks(token)


def retry_clock(image, box, reader):
    """Retry the actual message crop; require agreement of two preprocessing variants."""
    from PIL import Image, ImageOps
    import numpy as np
    x0,y0,x1,y1 = bounds(box)
    crop = image.crop((max(0,int(x0)-3),max(0,int(y0)-3),min(image.width,int(x1)+4),min(image.height,int(y1)+4)))
    crop = crop.resize((crop.width*3,crop.height*3),Image.Resampling.LANCZOS)
    gray = ImageOps.autocontrast(ImageOps.grayscale(crop))
    variants = [crop,gray,ImageOps.invert(gray)]
    votes = Counter(); evidence=[]
    for v in variants:
        try:
            # Recognition only on the known text line, avoiding another full detector pass.
            rows = reader.recognize(np.array(v.convert('L')), detail=1, paragraph=False)
            text = ' '.join(str(row[1]) for row in rows)
            clocks = valid_clocks(text)
            evidence.append({'text':text,'clocks':[f'{h:02d}:{m:02d}' for h,m in sorted(clocks)]})
            if len(clocks)==1: votes.update(clocks)
        except Exception as exc:
            evidence.append({'error':str(exc)})
    # Conflicting valid readings are never silently resolved.
    if len(votes)==1:
        (h,m),count = votes.most_common(1)[0]
        if count>=2: return f'{h:02d}:{m:02d}',evidence
    return None,evidence


def classify(rows,width,reference):
    """Repeated, aligned, short standalone dates in a left/central UI column are separators.
    Isolated bare dates are retained unless corroborated by other aligned dates.
    """
    possible=[]
    for i,(box,text,score) in enumerate(rows):
        s=normalize(text); x0,y0,x1,y1=bounds(box)
        if DATE_ONLY.fullmatch(s) and x1-x0 < width*.32 and (x0+x1)/2 < width*.65:
            r=resolve(s,reference,'jalali',5)
            if r.get('date') and r['status']!='invalid': possible.append((i,(x0+x1)/2,y0,r['date']))
    return {i:dt for i,x,y,dt in possible if any(j!=i and abs(x-xj)<width*.045 and abs(y-yj)>10 and dt!=dj for j,xj,yj,dj in possible)}


def analyse_image(path, extractor, reader, reference, *, context=True, retry=True):
    from PIL import Image
    with Image.open(path) as source: image=source.convert('RGB')
    rows=sorted(reader.readtext(str(path),detail=1,paragraph=False,mag_ratio=2,canvas_size=2560),key=lambda row: bounds(row[0])[1])
    separators=classify(rows,image.width,reference) if context else {}
    anchor=reference; anchor_source='device_date'; metadata=[]; candidates=[]
    for i,(box,text,score) in enumerate(rows):
        s=normalize(text)
        bbox=[[float(v) for v in pt] for pt in box]
        if i in separators:
            anchor=date.fromisoformat(separators[i]); anchor_source='chat_date_separator'
            metadata.append({'type':'UI_DATE_SEPARATOR','date':anchor.isoformat(),'raw_text':text,'bbox':bbox})
            continue
        if re.fullmatch(r'[\d\s:;./-]+',s) and not DATE_ONLY.fullmatch(s): continue
        if re.match(r'^(?:@|last seen|pinned message|آخرین بازدید)',s): continue
        corrected=s; evidence=[]; malformed=suspicious(s)
        if malformed and retry:
            clock,evidence=retry_clock(image,box,reader)
            if clock:
                m=TIME_TOKEN.search(s)
                corrected=s[:m.start(1)]+clock+s[m.end(1):]
        # Parse the complete message rather than concatenating hallucinated NER spans.
        # The trained model remains available as diagnostic evidence, not an authority.
        neural=extractor.extract(corrected,anchor,'jalali',5)
        r=resolve(corrected,anchor,'jalali',5)
        if r['status']=='not_found': continue
        if malformed and suspicious(corrected):
            r['time']=None; r.pop('hour',None); r.pop('minute',None)
            r['issues'].append('ocr_time_unresolved'); r['status']='partial' if r.get('date') else 'ambiguous'
        if r.get('hour') is not None and r.get('minute') is not None and 'AM/PM unspecified' in r['issues']:
            h,m=r['hour'],r['minute']
            if 0<=m<60 and 1<=h<=12:
                r['time_candidates']=[f'{h%12:02d}:{m:02d}',f'{h%12+12:02d}:{m:02d}']; r['time']=None; r['status']='partial' if len(r['issues'])==1 else 'ambiguous'
        r.update(raw_text=text,normalized_text=corrected,reference_date=anchor.isoformat(),reference_source=anchor_source,ocr_score=float(score),bbox=bbox,model_entities=neural.get('entities',[]))
        if evidence: r['ocr_retry']=evidence
        candidates.append(r)
    # Preserve distinct messages; do not silently collapse unrelated events with identical dates.
    if len(candidates)==1: return {**candidates[0],'chat_metadata':metadata}
    return {'status':'ambiguous' if candidates else 'not_found','candidates':candidates,'chat_metadata':metadata}


def write_json(path,value):
    tmp=path.with_name(path.name+'.tmp'); tmp.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8'); tmp.replace(path)


def main():
    import sys
    p=argparse.ArgumentParser(); p.add_argument('--reference',type=date.fromisoformat); p.add_argument('--device-only',action='store_true'); p.add_argument('--no-retry',action='store_true'); p.add_argument('--checkpoint',default='checkpoints/ner.pt'); a=p.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')
    root,output=Path('input'),Path('output'); output.mkdir(exist_ok=True)
    images=sorted(p for p in root.glob('*') if p.is_file() and p.suffix.lower() in {'.png','.jpg','.jpeg','.webp','.bmp','.tif','.tiff'})
    if not images: print('No images in input/.'); return 1
    checkpoint=Path(a.checkpoint)
    if not checkpoint.is_file(): print('Missing checkpoint:',checkpoint); return 1
    import torch,easyocr
    from datevision_v3.infer import Extractor
    torch.set_num_threads(4); extractor=Extractor(checkpoint)
    reader=easyocr.Reader(['fa','en'],gpu=False,model_storage_directory='/opt/easyocr',download_enabled=False,quantize=True)
    reference=a.reference or date.today(); results=[]; errors=0
    for path in images:
        try: result=analyse_image(path,extractor,reader,reference,context=not a.device_only,retry=not a.no_retry)
        except Exception as exc: result={'status':'error','error':str(exc)}; errors+=1
        row={'input':path.name,**result}; results.append(row); write_json(output/(path.name+'.json'),row); print(path.name,result['status'],flush=True)
    write_json(output/'results.json',dict(reference_date=reference.isoformat(),count=len(results),errors=errors,results=results)); return int(errors>0)

if __name__=='__main__': raise SystemExit(main())
