import json
import re
from datetime import date

DAYS = ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')
DIGITS = str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789')
FIELDS = ('year','month','day','time','day_of_week','calendar')

def jalali_to_gregorian(y,m,d):
    # Modern Iranian calendar conversion, arithmetic break-year algorithm
    # following the Borkowski/Jalaali approach. Supported range 1300–1499.
    breaks = [-61,9,38,199,426,686,756,818,1111,1181,1210,1635,2060,2097,2192,2262,2324,2394,2456,3178]
    def trunc(a,b): return int(a/b)
    def mod(a,b): return a-trunc(a,b)*b
    def start(jy):
        gy=jy+621; leapj=-14; jp=breaks[0]
        for jm in breaks[1:]:
            jump=jm-jp
            if jy<jm: break
            leapj+=trunc(jump,33)*8+trunc(mod(jump,33),4); jp=jm
        n=jy-jp
        leapj+=trunc(n,33)*8+trunc(mod(n,33)+3,4)
        if mod(jump,33)==4 and jump-n==4: leapj+=1
        leapg=trunc(gy,4)-trunc((trunc(gy,100)+1)*3,4)-150
        return date(gy,3,20+leapj-leapg)
    if not 1300<=y<=1499 or not 1<=m<=12 or d<1: raise ValueError('unsupported Jalali date')
    from datetime import timedelta
    s=start(y); end=start(y+1)
    limit=31 if m<=6 else 30 if m<=11 else (end-s).days-336
    if d>limit: raise ValueError('invalid Jalali day')
    return s+timedelta(days=(m-1)*31 if m<=7 else 186+(m-7)*30)+timedelta(days=d-1)

def decode(text):
    # Accept one JSON object, optionally fenced. Reject prose or multiple objects.
    text=text.strip()
    if text.startswith('```'):
        text=re.sub(r'^```(?:json)?\s*|\s*```$', '', text, flags=re.I)
    obj=json.loads(text)
    if not isinstance(obj,dict): raise ValueError('expected JSON object')
    return obj

def validate(obj):
    out={k:None for k in FIELDS}; issues=[]
    out['raw_text']=obj.get('raw_text') if isinstance(obj.get('raw_text'),str) else None
    if obj.get('ambiguous') is True:
        return dict(out,status='ambiguous',issues=['multiple candidates reported'])
    for k in ('year','month','day'):
        v=obj.get(k)
        if isinstance(v,str) and re.fullmatch(r'[0-9]+',v.translate(DIGITS)): v=int(v.translate(DIGITS))
        if type(v) is int and 1<=v<=({'year':9999,'month':12,'day':31}[k]): out[k]=v
        elif v is not None: issues.append('invalid '+k)
    cal=obj.get('calendar')
    if cal in ('jalali','gregorian'): out['calendar']=cal
    elif cal is not None: issues.append('unsupported calendar')
    t=obj.get('time')
    if isinstance(t,str):
        match=re.fullmatch(r'(\d{1,2}):(\d{2})(?::(\d{2}))?',t.translate(DIGITS),re.ASCII)
        if match and int(match[1])<24 and int(match[2])<60 and (match[3] is None or int(match[3])<60):
            out['time']=f'{int(match[1]):02d}:{match[2]}'+(':'+match[3] if match[3] else '')
        else: issues.append('invalid time')
    elif t is not None: issues.append('invalid time')
    wd=obj.get('day_of_week')
    if isinstance(wd,str) and wd.title() in DAYS: out['day_of_week']=wd.title()
    elif wd is not None: issues.append('invalid weekday')
    if all(out[k] is not None for k in ('year','month','day','calendar')):
        try:
            y,m,d=(out[k] for k in ('year','month','day'))
            dt=jalali_to_gregorian(y,m,d) if cal=='jalali' else date(y,m,d)
            actual=DAYS[dt.weekday()]
            if out['day_of_week'] and out['day_of_week']!=actual: issues.append('weekday conflict')
            out['day_of_week']=actual
        except ValueError:
            issues.append('invalid calendar date')
    status='invalid' if issues else 'complete' if all(out[k] is not None for k in FIELDS) else 'partial' if any(out[k] is not None for k in FIELDS) else 'not_found'
    return dict(out,status=status,issues=issues)
