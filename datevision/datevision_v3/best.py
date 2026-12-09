"""Prints the checkpoint with the best validation span-F1 (same fixed validation set train.py uses)."""
import sys
from pathlib import Path
import torch
from torch.utils.data import ConcatDataset, DataLoader
from .model import DateNER
from .data import Synthetic, Real, load_real
from .train import evaluate, VAL_SEED

def main():
    ckdir = Path(sys.argv[1] if len(sys.argv) > 1 else 'checkpoints')
    real = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    sets = [Synthetic(1000, VAL_SEED, True)]
    if real and real.exists() and real.stat().st_size:
        held = load_real(real)[::10]
        if held: sets.append(Real(held))
    val = DataLoader(ConcatDataset(sets), batch_size=32)
    best = None
    for path in sorted(ckdir.glob('*.pt')):
        try:
            m = DateNER(); m.load_state_dict(torch.load(path, map_location='cpu', weights_only=True))
            f1 = evaluate(m, val)['span_f1']
        except Exception as e:
            print(f'skip {path.name}: {e}', file=sys.stderr); continue
        print(f'{path.name}: span_f1={f1:.4f}', file=sys.stderr)
        if best is None or f1 > best[0]: best = (f1, path)
    if best is None: sys.exit('no usable checkpoint found')
    print(best[1].as_posix())

if __name__ == '__main__': main()
