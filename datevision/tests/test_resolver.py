import unittest
from datetime import date
from datevision_v2.resolver import resolve
class Tests(unittest.TestCase):
    def r(self,s,**kw): return resolve(s,date(2026,12,5),**kw)
    def test_target(self):
        r=self.r('سه شنبه ساعت 11 صبح'); self.assertEqual((r['year'],r['month'],r['day'],r['time'],r['day_of_week']),(1405,9,17,'11:00','Tuesday'))
    def test_today(self): self.assertEqual(self.r('ساعت ۱۱ صبح')['date'],'2026-12-05')
    def test_tomorrow(self): self.assertEqual(self.r('فردا ساعت پنج عصر')['time'],'17:00'); self.assertEqual(self.r('فردا')['date'],'2026-12-06')
    def test_next_week(self): self.assertEqual(self.r('سه شنبه هفته بعد')['date'],'2026-12-15')
    def test_noise(self):
        for s in ['22:34','1436','last seen at 12:49','سلام خوبی؟','Pinned Message #5']: self.assertEqual(self.r(s)['status'],'not_found')
    def test_english(self): self.assertEqual(self.r('next Friday at 2 PM',calendar='gregorian')['date'],'2026-12-18')
    def test_explicit(self): self.assertEqual(self.r('۲۵ آذر ساعت ۵ عصر')['date'],'2026-12-16')
    def test_current(self): self.assertEqual(self.r('امسال این ماه این هفته امروز')['date'],'2026-12-05')
    def test_invalid(self): self.assertEqual(self.r('2026-02-30')['status'],'invalid')
    def test_ambiguous(self): self.assertEqual(self.r('فردا ساعت ۸')['status'],'ambiguous')
    def test_boundary(self): self.assertEqual(resolve('tomorrow',date(2026,12,31),'gregorian')['date'],'2027-01-01')
if __name__=='__main__': unittest.main()
