import re
from datetime import date, timedelta
from .calendar import jalali_to_gregorian, DAYS, DIGITS

WEEKDAYS = ['دوشنبه','سه شنبه','چهارشنبه','پنجشنبه','جمعه','شنبه','یکشنبه']
MONTHS = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند']
EN_MONTHS = 'january february march april may june july august september october november december'.split()
NUMBERS = dict(zip('یک دو سه چهار پنج شش هفت هشت نه ده یازده دوازده'.split(),range(1,13)))
NUMBERS.update(zip('one two three four five six seven eight nine ten eleven twelve'.split(),range(1,13)))
def normalize(s):
    s=s.translate(DIGITS).replace('ي','ی').replace('ك','ک').replace('\u200c',' ')
    s=re.sub('[\u200e\u200f\u061c\u202a-\u202e]','',s.lower())
    s=re.sub(r'\b(سه|یک|دو|چهار|پنج)\s+شنبه\b',lambda m: 'سه شنبه' if m[1]=='سه' else m[1]+'شنبه',s)
    s=s.replace('سهشنبه','سه شنبه')
    return ' '.join(s.split())
def parts(dt,cal):
    if cal=='gregorian': return dt.year,dt.month,dt.day
    y=dt.year-621
    if dt<jalali_to_gregorian(y,1,1): y-=1
    n=(dt-jalali_to_gregorian(y,1,1)).days
    return (y,n//31+1,n%31+1) if n<186 else (y,(n-186)//30+7,(n-186)%30+1)
def make(y,m,d,cal):
    return date(y,m,d) if cal=='gregorian' else jalali_to_gregorian(y,m,d)
def match_word(s,words):
    return re.search(r'(?<!\w)(?:'+ '|'.join(sorted(map(re.escape,words),key=len,reverse=True))+r')(?!\w)',s)
def resolve(text, reference=None, calendar='jalali', week_start=5):
    reference=reference or date.today()
    if calendar not in ('jalali','gregorian') or week_start not in range(7): raise ValueError('invalid settings')
    s=normalize(text); issues=[]; inferred=[]; explicit={}; result=dict(year=None,month=None,day=None,week_start_date=None,time=None,day_of_week=None,calendar=None,date=None,raw_text=text,status='not_found',inferred_fields=[],issues=issues)
    # Standalone UI timestamps, contact IDs and status bars are not events.
    if re.fullmatch(r'[\d\s:;./-]+',s) and not re.search(r'\d{4}[-/]\d{1,2}[-/]\d{1,2}',s): return result
    if re.search(r'^(last seen|pinned message|آخرین بازدید)',s): return result
    wd=match_word(s,WEEKDAYS+[x.lower() for x in DAYS]); weekday=None
    if wd: weekday=WEEKDAYS.index(wd[0]) if wd[0] in WEEKDAYS else [x.lower() for x in DAYS].index(wd[0]); explicit['weekday']=weekday
    relative=None
    for offset,words in [(2,['پس فردا','day after tomorrow']),(-1,['دیروز','yesterday']),(1,['فردا','tomorrow']),(0,['امروز','today'])]:
        if match_word(s,words): relative=offset; break
    week=None
    for off,words in [(-1,['هفته قبل','هفته گذشته','last week']),(1,['هفته بعد','هفته آینده','next week']),(0,['این هفته','this week'])]:
        if match_word(s,words): week=off; break
    if week is None and wd:
        if re.search(r'\bnext\s+'+re.escape(wd[0]),s): week=1
        elif re.search(r'\blast\s+'+re.escape(wd[0]),s): week=-1
    yearoff=None; monthoff=None
    for off,words in [(-1,['پارسال','سال قبل','last year']),(1,['سال بعد','سال آینده','next year']),(0,['امسال','this year'])]:
        if match_word(s,words): yearoff=off; break
    for off,words in [(-1,['ماه قبل','ماه گذشته','last month']),(1,['ماه بعد','ماه آینده','next month']),(0,['این ماه','this month'])]:
        if match_word(s,words): monthoff=off; break
    nm=re.search(r'\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b',s)
    if nm:
        y,m,d=map(int,nm.groups()); calendar='jalali' if 1300<=y<=1499 else 'gregorian'; explicit.update(year=y,month=m,day=d)
    else:
        mn=match_word(s,MONTHS+EN_MONTHS)
        if mn:
            calendar='jalali' if mn[0] in MONTHS else 'gregorian'; explicit['month']=(MONTHS if calendar=='jalali' else EN_MONTHS).index(mn[0])+1
            before=re.search(r'\b(\d{1,2})\s*$',s[:mn.start()]); after=re.match(r'\s*(\d{1,2})\b',s[mn.end():]); yr=re.search(r'\b(\d{4})\b',s)
            if before or after: explicit['day']=int((before or after)[1])
            if yr: explicit['year']=int(yr[1])
        else:
            yr=re.search(r'\b(?:سال|year)\s*(\d{4})\b',s); day=re.search(r'\b(?:روز|day)\s*(\d{1,2})\b',s); mon=re.search(r'\b(?:ماه|month)\s*(\d{1,2})\b',s)
            if yr: explicit['year']=int(yr[1])
            if day: explicit['day']=int(day[1])
            if mon: explicit['month']=int(mon[1])
    # Clock expressions need context or an explicit period.
    period=match_word(s,['صبح','عصر','شب','بعد از ظهر','ظهر','am','pm','morning','evening','afternoon'])
    clock=re.search(r'(?<!\w)(\d{1,2}):(\d{2})(?!\d)',s)
    hourmatch=re.search(r'\b(?:ساعت|at)\s*(\d{1,2}|'+ '|'.join(NUMBERS)+r')(?!\w)',s)
    if not hourmatch and period: hourmatch=re.search(r'\b(\d{1,2}|'+ '|'.join(NUMBERS)+r')\s*'+re.escape(period[0]),s)
    hour=None; minute=0
    if clock: hour,minute=map(int,clock.groups())
    elif hourmatch: hour=int(hourmatch[1]) if hourmatch[1].isdigit() else NUMBERS[hourmatch[1]]
    elif period and period[0]=='ظهر': hour=12
    if hour is not None:
        if period:
            if period[0] in ['عصر','شب','بعد از ظهر','pm','evening','afternoon','ظهر'] and 1<=hour<=11: hour+=12
            elif period[0] in ['صبح','am','morning'] and hour==12: hour=0
        elif 1<=hour<=12:
            issues.append('AM/PM unspecified'); result['hour']=hour; result['minute']=minute; hour=None
        if hour is not None:
            if 0<=hour<24 and 0<=minute<60: result['time']=f'{hour:02d}:{minute:02d}'
            else: issues.append('invalid time')
    evidence=bool(explicit or relative is not None or week is not None or yearoff is not None or monthoff is not None or hourmatch or clock or period)
    if not evidence: return result
    try:
        y,m,d=parts(reference,calendar)
        if yearoff is not None: y+=yearoff
        if monthoff is not None: y,m= y+(m-1+monthoff)//12,(m-1+monthoff)%12+1
        y=explicit.get('year',y); m=explicit.get('month',m); d=explicit.get('day',d)
        if relative is not None:
            dt=reference+timedelta(days=relative)
            if any(k in explicit for k in ('year','month','day')) or yearoff not in (None,0) or monthoff not in (None,0) or week not in (None,0): issues.append('conflicting relative and calendar fields')
        elif weekday is not None or week is not None:
            if any(k in explicit for k in ('year','month','day')) or yearoff is not None or monthoff is not None:
                dt=make(y,m,d,calendar)
                if weekday is not None and dt.weekday()!=weekday: issues.append('weekday conflicts with date')
                if week is not None: issues.append('explicit calendar date and relative week require review')
            else:
                start=reference-timedelta(days=(reference.weekday()-week_start)%7)+timedelta(weeks=week or 0)
                dt=start+timedelta(days=((weekday if weekday is not None else reference.weekday())-week_start)%7)
        else: dt=make(y,m,d,calendar)
        if weekday is not None and dt.weekday()!=weekday: issues.append('weekday conflict')
        y,m,d=parts(dt,calendar)
        inferred=[k for k in ('year','month','day') if k not in explicit]
        if week is None: inferred.append('week')
        result.update(year=y,month=m,day=d,calendar=calendar,date=dt.isoformat(),day_of_week=DAYS[dt.weekday()],week_start_date=(dt-timedelta(days=(dt.weekday()-week_start)%7)).isoformat(),inferred_fields=inferred)
        result['status']='ambiguous' if issues else 'complete' if result['time'] else 'partial'
    except (ValueError,OverflowError): result.update(status='invalid',issues=issues+['invalid calendar date'])
    return result
