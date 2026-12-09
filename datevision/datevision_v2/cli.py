import argparse,json,sys
from datetime import date
from .resolver import resolve

def main():
    p=argparse.ArgumentParser(); p.add_argument('image',nargs='?'); p.add_argument('--text'); p.add_argument('--reference',type=date.fromisoformat); p.add_argument('--calendar',choices=['jalali','gregorian'],default='jalali'); p.add_argument('--week-start',type=int,default=5); p.add_argument('--models',default='models/easyocr'); a=p.parse_args()
    if (a.text is None)==(a.image is None): p.error('provide image or --text')
    sys.stdout.reconfigure(encoding='utf-8')
    def parse(t): return resolve(t,a.reference,a.calendar,a.week_start)
    if a.text is not None: out=parse(a.text)
    else:
        import torch,easyocr
        torch.set_num_threads(4)
        reader=easyocr.Reader(['fa','en'],gpu=False,model_storage_directory=a.models,download_enabled=False,quantize=True)
        blocks=reader.readtext(a.image,detail=1,paragraph=False,mag_ratio=2,canvas_size=2560)
        candidates=[]
        for box,text,score in blocks:
            r=parse(text)
            if r['status']!='not_found': candidates.append(dict(r,ocr_score=float(score),bbox=[[float(v) for v in pt] for pt in box]))
        # Do not silently choose between different dates/events.
        unique={}
        for r in candidates:
            key=(r['date'],r['time'],r.get('hour'),r['status']); unique.setdefault(key,r)
        out=next(iter(unique.values())) if len(unique)==1 else dict(status='ambiguous' if unique else 'not_found',candidates=list(unique.values()))
    print(json.dumps(out,ensure_ascii=False,indent=2))
if __name__=='__main__': main()
