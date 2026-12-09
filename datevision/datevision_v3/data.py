import json
import random
import torch
from torch.utils.data import Dataset
from .model import encode,MAX_LEN
from datevision_v2.resolver import normalize, WEEKDAYS, MONTHS, EN_MONTHS

# Disjoint conversation templates for train and validation. Vocabulary overlaps by design.
TRAIN = {'fa':['{d} {t} بیا','قرارمون {d} {t} باشه','{d} {t} هستی؟','میشه {d} {t} بریم','{t} {d} جلسه داریم','{d} {t} برای سوپرایز','{d} {t}'], 'en':['meet {d} {t}','are you free {d} {t}?','let us go {d} {t}','{t} {d} works','appointment {d} {t}','{d} {t}']}
VAL = {'fa':['میتونی {d} {t} برسی؟','برای دیدار {d} {t} وقت داری','برنامه رو بذار {t} {d}'], 'en':['can we talk {d} {t}?','schedule it {d} {t} please','would {t} {d} suit you?']}
NOISE=['22:34','12:49','1436','Pinned Message #5','last seen at 12:49','سلام خوبی؟','حله بریم','جوهر نداره','شماره ۱۲۳۴','order 12345','Message','call me','قیمت 500 تومان','22;34 7','آی بابا','کی','برای سوپرایز']
VAL_NOISE=['23:17','09:42','4321','Pinned Message #9','last seen at 08:15','چه خبر','شماره ۸۷۶۵','price 900','thanks','رسید 3456']

def example(r, validation=False):
    # 75% rich compositional data, 25% the original fixed templates.
    if r.random()<.75:
        from .data_rich import rich_example
        return rich_example(r,validation)
    return legacy_example(r,validation)

def legacy_example(r, validation=False):
    if r.random()<.25: return normalize(r.choice(VAL_NOISE if validation else NOISE)),[]
    lang=r.choice(['fa','en']); h=r.randint(1,12); minute=r.choice([0,15,30,45]); y=r.choice([1404,1405,1406] if lang=='fa' else [2025,2026,2027]); day=r.randint(1,28); mon=r.randint(1,12)
    if lang=='fa':
        dates=WEEKDAYS+['امروز','فردا','پس فردا','دیروز','این هفته','هفته بعد','هفته قبل','امسال','این ماه','ماه بعد','سال بعد',f'{day} {MONTHS[mon-1]}',f'{y}/{mon}/{day}',f'روز {day}',f'سال {y}',r.choice(WEEKDAYS)+' هفته بعد']
        times=[f'ساعت {h} {r.choice(["صبح","عصر","شب"])}',f'ساعت {h}:{minute:02d} صبح',f'ساعت {h}', 'ظهر',f'ساعت {r.choice(["یک","دو","سه","چهار","پنج","شش","هفت","هشت","نه","ده","یازده","دوازده"])} عصر']
    else:
        days='Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split()
        dates=days+['today','tomorrow','day after tomorrow','yesterday','this week','next week','last week','this year','this month','next month','next year',f'{EN_MONTHS[mon-1]} {day}',f'{y}-{mon:02d}-{day:02d}',f'next {r.choice(days)}']
        times=[f'at {h} {r.choice(["AM","PM"])}',f'at {h}:{minute:02d} PM',f'at {h}',f'{h} AM']
    d,t=r.choice(dates),r.choice(times)
    if r.random()<.2: d=''
    elif r.random()<.2: t=''
    template=r.choice((VAL if validation else TRAIN)[lang])
    # Mark slots prior to normalization, then recover exact normalized spans.
    raw=normalize(template.format(d='§'+d+'§' if d else '',t='¤'+t+'¤' if t else ''))
    text=''; entities=[]; active=None; start=0
    for c in raw:
        if c in '§¤':
            if active is None: active='DATE' if c=='§' else 'TIME'; start=len(text)
            else: entities.append((start,len(text),active)); active=None
        else: text+=c
    return text,entities

class Synthetic(Dataset):
    def __init__(self,n,seed=42,validation=False): self.n=n; self.seed=seed; self.validation=validation
    def __len__(self): return self.n
    def __getitem__(self,i):
        text,entities=example(random.Random(self.seed+i),self.validation)
        return to_tensors(text,entities)

def to_tensors(text,entities):
    ids=encode(text); labels=[0]*len(ids)
    for a,b,k in entities:
        for j in range(a,min(b,len(ids))): labels[j]=(1 if k=='DATE' else 3)+(j!=a)
    return torch.tensor(ids+[0]*(MAX_LEN-len(ids)),dtype=torch.long),torch.tensor(labels+[-100]*(MAX_LEN-len(labels)),dtype=torch.long)

def load_real(path):
    """Real corrections: one JSON per line, {"text": "...", "entities": [[start, end, "DATE"|"TIME"], ...]}.
    Indices are code points into `text` (the exact string the model sees, i.e. already normalized)."""
    rows=[]
    for line in open(path,encoding='utf-8'):
        line=line.strip()
        if not line: continue
        r=json.loads(line); rows.append((r['text'],[tuple(e) for e in r.get('entities',[])]))
    return rows

class Real(Dataset):
    """Real examples, repeated `repeat` times so they are not drowned out by synthetic data."""
    def __init__(self,rows,repeat=1): self.rows=rows; self.repeat=repeat
    def __len__(self): return len(self.rows)*self.repeat
    def __getitem__(self,i): return to_tensors(*self.rows[i%len(self.rows)])
