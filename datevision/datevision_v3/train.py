import argparse, json, random, sys
from pathlib import Path
import torch
from torch.utils.data import ConcatDataset, DataLoader
from .model import DateNER, spans
from .data import Synthetic, Real, load_real

def evaluate(model,loader):
    model.eval(); tp=fp=fn=exact=total=0
    with torch.no_grad():
        for x,y in loader:
            pred=model(x).argmax(-1)
            for p,g in zip(pred,y):
                mask=g!=-100; p=p[mask].tolist(); g=g[mask].tolist()
                def keys(tags): return {(s['start'],s['end'],s['type']) for s in spans(' '*len(tags),tags)}
                a,b=keys(p),keys(g); tp+=len(a&b); fp+=len(a-b); fn+=len(b-a); exact+=a==b; total+=1
    return {'span_precision':tp/max(tp+fp,1),'span_recall':tp/max(tp+fn,1),'span_f1':2*tp/max(2*tp+fp+fn,1),'exact':exact/max(total,1)}

VAL_SEED=100000042  # fixed, so validation is comparable between runs

def main():
    p=argparse.ArgumentParser(description='Train DateVision NER. Re-run with --resume to keep improving the same model.')
    p.add_argument('--samples',type=int,default=10000); p.add_argument('--validation',type=int,default=1000); p.add_argument('--epochs',type=int,default=10)
    p.add_argument('--batch',type=int,default=32); p.add_argument('--threads',type=int,default=4)
    p.add_argument('--output',default='checkpoints/ner.pt'); p.add_argument('--seed',type=int,default=None,help='default: random, so every run sees new synthetic data')
    p.add_argument('--resume',default=None,help='checkpoint to continue from; a worse result never overwrites --output')
    p.add_argument('--lr',type=float,default=None,help='default .002 from scratch, .0005 when resuming')
    p.add_argument('--real',default=None,help='JSONL of real corrections (see data.load_real); every 10th row is held out for validation')
    p.add_argument('--real-repeat',type=int,default=5,help='how many times each real example appears per epoch')
    a=p.parse_args()
    seed=a.seed if a.seed is not None else random.SystemRandom().randrange(1,10**6)
    torch.set_num_threads(a.threads); torch.manual_seed(seed); random.seed(seed)
    m=DateNER()
    if a.resume: m.load_state_dict(torch.load(a.resume,map_location='cpu',weights_only=True)); print('resumed from',a.resume,flush=True)
    print('parameters:',sum(p.numel() for p in m.parameters()),'seed:',seed,flush=True)
    train_sets=[Synthetic(a.samples,seed)]; val_sets=[Synthetic(a.validation,VAL_SEED,True)]
    if a.real:
        rows=load_real(a.real); held=rows[::10]; used=[r for i,r in enumerate(rows) if i%10]
        if used: train_sets.append(Real(used,a.real_repeat))
        if held: val_sets.append(Real(held))
        print(f'real examples: {len(used)} train, {len(held)} validation',flush=True)
    train=DataLoader(ConcatDataset(train_sets),batch_size=a.batch,shuffle=True); val=DataLoader(ConcatDataset(val_sets),batch_size=a.batch)
    lr=a.lr if a.lr is not None else (.0005 if a.resume else .002)
    opt=torch.optim.AdamW(m.parameters(),lr=lr); sched=torch.optim.lr_scheduler.CosineAnnealingLR(opt,T_max=max(a.epochs,1),eta_min=lr/20); lossfn=torch.nn.CrossEntropyLoss(ignore_index=-100); path=Path(a.output); path.parent.mkdir(parents=True,exist_ok=True)
    best=-1
    if a.resume:
        base=evaluate(m,val); best=base['span_f1']; print(json.dumps(dict(epoch=0,**base)),flush=True)
        if path.resolve()!=Path(a.resume).resolve() and not path.exists(): torch.save(m.state_dict(),path)
    improved=False
    for epoch in range(a.epochs):
        m.train(); loss=0
        for x,y in train:
            opt.zero_grad(); z=m(x); l=lossfn(z.reshape(-1,5),y.flatten()); l.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(),1); opt.step(); loss+=l.item()
        sched.step(); metrics=evaluate(m,val); print(json.dumps(dict(epoch=epoch+1,loss=loss/len(train),**metrics)),flush=True)
        if metrics['span_f1']>best: best=metrics['span_f1']; improved=True; torch.save(m.state_dict(),path)
    print('IMPROVED: saved to' if improved else 'NO IMPROVEMENT: kept',path,'best span_f1=%.4f'%best,flush=True)
    sys.exit(0 if improved or not a.resume else 3)
if __name__=='__main__': main()
