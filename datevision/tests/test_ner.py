import unittest,random,torch
from datevision_v3.model import DateNER,spans,MAX_LEN
from datevision_v3.data import Synthetic,example
class NERTests(unittest.TestCase):
    def test_shapes(self):
        torch.set_num_threads(2); x,y=Synthetic(1)[0]; m=DateNER(); z=m(x[None]); self.assertEqual(tuple(z.shape),(1,MAX_LEN,5)); torch.nn.functional.cross_entropy(z.reshape(-1,5),y).backward()
    def test_spans(self): self.assertEqual(spans('abc xyz',[1,2,2,0,3,4,4]),[{'type':'DATE','start':0,'end':3,'text':'abc'},{'type':'TIME','start':4,'end':7,'text':'xyz'}])
    def test_labels(self):
        for i in range(100):
            s,entities=example(random.Random(i)); self.assertTrue(len(s)<=MAX_LEN)
            for a,b,k in entities: self.assertTrue(s[a:b].strip()); self.assertIn(k,['DATE','TIME'])
