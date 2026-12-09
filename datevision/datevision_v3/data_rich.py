"""Much larger, compositional training data for the NER model.

The old generator used a handful of fixed templates, so the model learned the
templates, not dates: unseen filler words next to a date were tagged as DATE
(e.g. "would at 11:45 pm suit you?" -> "would", "suit you" = DATE). Here the
sentence is assembled from many random pieces instead:

  [filler words] + date and/or time in one of many formats + [filler words]

with plenty of negatives (prices, phones, order ids, versions, plain chatter).
Filler words are split into disjoint train / validation halves, so validation
measures generalisation to words the model never saw.
"""
import random
from datevision_v2.resolver import normalize, WEEKDAYS, MONTHS, EN_MONTHS

FA_WORDS = ('سلام خوبی چطوری ممنون مرسی باشه حله اوکی بریم بیا بیاید میام میرم هستی هستم نیستی داریم دارم داری میشه میتونی '
 'میتونم لطفا حتما قرار جلسه ملاقات دیدار مهمانی تولد عروسی کلاس امتحان پرواز قطار اتوبوس دکتر نوبت وقت رزرو تحویل پرداخت '
 'قسط اجاره سررسید یادآوری فراموش نکن یادت باشه زنگ بزن پیام بده خبر بده کجایی کی کجا چرا چطور آماده شو منتظرم دیر نکن '
 'زود بیا خونه دفتر شرکت رستوران کافه پارک دانشگاه بیمارستان فرودگاه ایستگاه میدان خیابان طبقه واحد برای درباره راجع بعدش '
 'قبلش همراه با بدون ولی اما پس چون اگر شاید فقط هنوز دیگه خیلی کمی همه هیچ یه این اون من تو ما شما ایشون عزیزم جان دوست '
 'رفیق مامان بابا داداش آبجی استاد دکتر مهندس خانم آقا سفارش بسته کد پیگیری فاکتور رسید حساب کارت موجودی').split()
EN_WORDS = ('hey hi hello thanks thank please sure okay ok yes no maybe let us lets go come meet meeting call me text reminder '
 'remind appointment booking reservation flight train bus doctor dentist class exam interview deadline due payment rent bill '
 'delivery order package tracking code invoice receipt dinner lunch breakfast coffee party birthday wedding concert movie game '
 'are you free can we could would should will shall do does did have has had is was be been home office work school airport '
 'station hotel restaurant cafe park gym room floor suite about for with without but and or so because if maybe just still '
 'already really very quite all some any the a an this that my your our their him her them dont cant wont see ya soon later '
 'confirmed cancelled postponed moved rescheduled starts ends opens closes arrives departs').split()
NOISE_FA = ['شماره ۱۲۳۴۵','سفارش 98213','کد تایید 4821','قیمت 500 تومان','مبلغ ۱٬۲۵۰٬۰۰۰ ریال','تلفن 09123456789','موجودی 3200','پیگیری 7731920']
NOISE_EN = ['order 12345','code 4821','price $19.99','total 1,250.00','call 555-0134','version 2.4.1','invoice #8841','qty 3','room 204','iPhone 15']
JUNK = ['', '', '', ' ', '.', '!', '?', '...', '؟', '😊', ':)', '-', '>>', '|']

def _pick_words(r, pool, lo, hi, validation):
    # Disjoint halves of the pool: even-index words for training, odd for validation.
    pool = pool[1::2] if validation else pool[0::2]
    return ' '.join(r.choice(pool) for _ in range(r.randint(lo, hi)))

FA_NUM = 'یک دو سه چهار پنج شش هفت هشت نه ده یازده دوازده'.split()

def _fa_digits(s, r):
    if r.random() < .35: return s.translate(str.maketrans('0123456789', '۰۱۲۳۴۵۶۷۸۹'))
    if r.random() < .05: return s.translate(str.maketrans('0123456789', '٠١٢٣٤٥٦٧٨٩'))
    return s

def date_text(r, lang):
    day, mon = r.randint(1, 30), r.randint(1, 12)
    if lang == 'fa':
        y = r.choice([1403, 1404, 1405, 1406]); wd = r.choice(WEEKDAYS)
        opts = [wd, r.choice(['امروز','فردا','پس فردا','دیروز','پریروز','امشب','فردا شب','دیشب']),
                r.choice(['این هفته','هفته بعد','هفته قبل','هفته آینده','آخر هفته','این ماه','ماه بعد','ماه آینده','امسال','سال بعد']),
                f'{day} {MONTHS[mon-1]}', f'{day} {MONTHS[mon-1]} {y}', f'{wd} {day} {MONTHS[mon-1]}', f'{y}/{mon}/{day}',
                f'{y}/{mon:02d}/{day:02d}', f'{day}/{mon}/{y}', f'روز {day}', f'{wd} {r.choice(["هفته بعد","این هفته","آینده"])}',
                f'{r.choice(["اول","دوم","سوم","پنجم","دهم","پانزدهم","بیستم"])} {MONTHS[mon-1]}', f'{r.randint(1,9)} روز دیگه', f'{r.randint(2,6)} هفته دیگه']
        return _fa_digits(r.choice(opts), r)
    y = r.choice([2025, 2026, 2027]); wd = r.choice(['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'])
    mname = EN_MONTHS[mon-1].capitalize(); ab = mname[:3]; ordn = f'{day}{"th" if 10 <= day % 100 <= 20 else {1:"st",2:"nd",3:"rd"}.get(day % 10,"th")}'
    opts = [wd, wd[:3], r.choice(['today','tomorrow','day after tomorrow','yesterday','tonight','this evening','this weekend']),
            r.choice(['this week','next week','last week','next month','this month','next year','this year']),
            f'{mname} {day}', f'{ab} {day}', f'{day} {mname}', f'{day} {ab} {y}', f'{wd} {day} {mname}', f'{wd[:3]} {day} {ab}',
            f'{mname} {ordn}', f'{ordn} of {mname}', f'{y}-{mon:02d}-{day:02d}', f'{mon}/{day}/{y}', f'{day}/{mon}/{y}', f'{day}.{mon}.{y}',
            f'next {wd}', f'this {wd}', f'in {r.randint(2,9)} days', f'in {r.randint(2,6)} weeks', f'on {wd}']
    return r.choice(opts)

def time_text(r, lang):
    h, m = r.randint(1, 12), r.choice([0, 5, 10, 15, 20, 30, 40, 45, 50, 55]); h24 = r.randint(0, 23)
    if lang == 'fa':
        part = r.choice(['صبح', 'ظهر', 'عصر', 'شب', 'بعدازظهر'])
        opts = [f'ساعت {h} {part}', f'ساعت {h}:{m:02d} {part}', f'ساعت {h}', f'ساعت {h24}:{m:02d}', f'{h24}:{m:02d}', f'ساعت {h} و نیم',
                f'ساعت {h} و ربع', f'ساعت {r.choice(FA_NUM)} {part}', f'ساعت {r.choice(FA_NUM)} و نیم {part}', f'ساعت {r.choice(FA_NUM)} و ربع',
                f'{r.choice(FA_NUM)} {part}', 'ظهر', 'نیمه شب', 'نیمه‌شب', 'صبح زود', f'ساعت {h:02d}:{m:02d}', f'{h} {part}', f'ساعت {h} الی {h % 12 + 1}']
        return _fa_digits(r.choice(opts), r)
    ap = r.choice(['AM', 'PM', 'am', 'pm', 'a.m.', 'p.m.'])
    opts = [f'at {h} {ap}', f'at {h}:{m:02d} {ap}', f'{h} {ap}', f'{h}:{m:02d}{ap}', f'{h}{ap}', f'at {h}', f'at {h24:02d}:{m:02d}',
            f'{h24:02d}:{m:02d}', f'{h24}:{m:02d}', f'{h}:{m:02d} {ap}', 'noon', 'midnight', 'at noon', 'at midnight', f'around {h} {ap}',
            f'half past {h}', f'quarter past {h}', f'{m} past {h}', f'by {h} {ap}']
    return r.choice(opts)

def rich_example(r, validation=False):
    p = r.random()
    lang = r.choice(['fa', 'fa', 'en'])
    pool = FA_WORDS if lang == 'fa' else EN_WORDS
    if p < .22:  # negatives: chatter, numbers, ids — nothing to tag
        parts = [_pick_words(r, pool, 1, 7, validation)] if r.random() < .6 else []
        parts.insert(r.randint(0, len(parts)), r.choice(NOISE_FA if lang == 'fa' else NOISE_EN) if r.random() < .7 else r.choice(['22:34 7', '12:49', '1436', '22;34']))
        return normalize(' '.join(x for x in parts if x)), []
    d = date_text(r, lang) if r.random() < .8 else ''
    t = time_text(r, lang) if r.random() < .7 else ''
    if not d and not t: d = date_text(r, lang)
    order = [('§' + d + '§') if d else '', ('¤' + t + '¤') if t else '']
    if r.random() < .3: order.reverse()
    core = (' ' if r.random() < .93 else r.choice(['، ', ' - ', ' | '])).join(x for x in order if x)
    pre = _pick_words(r, pool, 0, 6, validation) if r.random() < .75 else ''
    post = _pick_words(r, pool, 0, 6, validation) if r.random() < .7 else ''
    raw = normalize(' '.join(x for x in (pre, core, post) if x) + r.choice(JUNK))
    text = ''; entities = []; active = None; start = 0
    for c in raw:
        if c in '§¤':
            if active is None: active = 'DATE' if c == '§' else 'TIME'; start = len(text)
            else: entities.append((start, len(text), active)); active = None
        else: text += c
    return text, entities
