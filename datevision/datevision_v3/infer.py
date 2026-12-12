import argparse,json,sys
from datetime import date
import torch
from .model import DateNER, encode, spans,MAX_LEN
from datevision_v2.resolver import normalize,resolve

class Extractor:
    def __init__(self,checkpoint):
        self.model=DateNER(); self.model.load_state_dict(torch.load(checkpoint,map_location='cpu',weights_only=True)); self.model.eval()
    def extract(self,text,reference=None,calendar='jalali',week_start=5):
        s=normalize(text); ids=encode(s)
        if not ids: return resolve('',reference,calendar,week_start)
        if len(s)>MAX_LEN: return {'status':'ambiguous','raw_text':text,'issues':['text exceeds model input limit']}
        with torch.no_grad(): logits=self.model(torch.tensor([ids+[0]*(MAX_LEN-len(ids))]))[0,:len(ids)]; tags=logits.argmax(-1).tolist()
        entities=spans(s,tags)
        r=resolve(' '.join(e['text'] for e in entities),reference,calendar,week_start)
        r.update(raw_text=text,entities=entities)
        return r

def main():
    p=argparse.ArgumentParser(); p.add_argument('image',nargs='?'); p.add_argument('--text'); p.add_argument('--checkpoint',default='checkpoints/ner.pt'); p.add_argument('--models',default='models/easyocr'); p.add_argument('--reference',type=date.fromisoformat); p.add_argument('--calendar',choices=['jalali','gregorian'],default='jalali'); p.add_argument('--week-start',type=int,default=5); a=p.parse_args(); sys.stdout.reconfigure(encoding='utf-8'); torch.set_num_threads(4)
    if (a.text is None)==(a.image is None): p.error('provide image or --text')
    e=Extractor(a.checkpoint)
    def run(t): return e.extract(t,a.reference,a.calendar,a.week_start)
    if a.text is not None: out=run(a.text)
    else:
        import easyocr
        reader=easyocr.Reader(['fa','en'],gpu=False,model_storage_directory=a.models,download_enabled=False,quantize=True)
        unique={}
        for box,text,score in reader.readtext(a.image,detail=1,paragraph=False,mag_ratio=2,canvas_size=2560):
            r=run(text)
            if r['status']!='not_found':
                r.update(ocr_score=float(score),bbox=[[float(v) for v in pt] for pt in box]); unique.setdefault((r.get('date'),r.get('time'),r.get('hour'),r['status']),r)
        out=next(iter(unique.values())) if len(unique)==1 else {'status':'ambiguous' if unique else 'not_found','candidates':list(unique.values())}
    print(json.dumps(out,ensure_ascii=False,indent=2))
if __name__=='__main__': main()
