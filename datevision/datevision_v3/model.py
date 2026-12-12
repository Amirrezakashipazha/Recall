import torch
from torch import nn
from datevision_v2.resolver import normalize

# Fixed portable character vocabulary; 0 padding, 1 unknown.
CHARS = " " + ''.join(chr(i) for i in range(33,127)) + ''.join(chr(i) for i in range(0x600,0x700))
VOCAB = {c:i+2 for i,c in enumerate(CHARS)}
LABELS = ['O','B-DATE','I-DATE','B-TIME','I-TIME']
MAX_LEN = 192

def encode(text):
    return [VOCAB.get(c,1) for c in text[:MAX_LEN]]

class DateNER(nn.Module):
    def __init__(self):
        super().__init__()
        self.embedding = nn.Embedding(len(VOCAB)+2,48,padding_idx=0)
        self.rnn = nn.GRU(48,96,num_layers=2,batch_first=True,bidirectional=True,dropout=0.1)
        self.head = nn.Linear(192,len(LABELS))
    def forward(self,ids):
        return self.head(self.rnn(self.embedding(ids))[0])

def spans(text, tags):
    result=[]; start=None; kind=None
    for i,t in enumerate(list(tags)+[0]):
        label=LABELS[int(t)]
        if start is not None and (not label.startswith('I-') or label[2:]!=kind):
            result.append({'type':kind,'start':start,'end':i,'text':text[start:i]}); start=None
        if label!='O' and start is None:
            start=i; kind=label[2:]
    return result
