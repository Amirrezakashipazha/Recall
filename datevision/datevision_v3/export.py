import argparse,json
from pathlib import Path
import torch
from .model import DateNER,VOCAB,LABELS,MAX_LEN

def main():
    p=argparse.ArgumentParser(); p.add_argument('--checkpoint',default='checkpoints/ner.pt'); p.add_argument('--output',default='exports/datevision.onnx'); a=p.parse_args()
    m=DateNER(); m.load_state_dict(torch.load(a.checkpoint,map_location='cpu',weights_only=True)); m.eval(); path=Path(a.output); path.parent.mkdir(parents=True,exist_ok=True)
    x=torch.zeros((1,MAX_LEN),dtype=torch.long)
    torch.onnx.export(m,x,str(path),input_names=['ids'],output_names=['logits'],opset_version=17,dynamo=False)
    import onnx,onnxruntime as ort,numpy as np
    onnx.checker.check_model(str(path)); sess=ort.InferenceSession(str(path),providers=['CPUExecutionProvider'])
    for x in [x,torch.randint(2,len(VOCAB)+2,(1,MAX_LEN))]:
        with torch.no_grad(): expected=m(x).numpy()
        np.testing.assert_allclose(sess.run(None,{'ids':x.numpy()})[0],expected,rtol=1e-3,atol=1e-4)
    path.with_suffix('.json').write_text(json.dumps({'vocab':VOCAB,'labels':LABELS,'max_len':MAX_LEN,'pad':0,'unknown':1},ensure_ascii=False),encoding='utf-8'); print('ONNX parity passed:',path)
if __name__=='__main__': main()
