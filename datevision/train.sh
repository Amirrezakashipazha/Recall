#!/usr/bin/env sh
# One training round: continue from the current model, mix in real corrections
# (data/real.jsonl), keep the result only if validation F1 improved, then
# export ONNX and copy it into the app (assets/models/ner.onnx).
# With no --model, the checkpoint with the best validation F1 is picked automatically.
# Defaults: 30000 fresh synthetic samples x 8 epochs per round (override: --samples N --epochs N).
# Usage: sh train.sh [--model NAME] [extra train.py args, e.g. --epochs 20 --samples 20000]
#   --model NAME  checkpoint under checkpoints/ (default: best one); NAME.onnx is exported to exports/
set -e
cd "$(dirname "$0")"
REAL=""; [ -s data/real.jsonl ] && REAL="--real data/real.jsonl"
if [ "$1" = "--model" ]; then
  CK="checkpoints/$2.pt"; shift 2
  [ -f "$CK" ] || { echo "Checkpoint not found: $CK"; exit 1; }
else
  echo "Choosing the best checkpoint by validation F1..."
  CK=$(python -m datevision_v3.best checkpoints data/real.jsonl)
fi
MODEL=$(basename "$CK" .pt)
echo "Training on: $CK"
mkdir -p checkpoints/history exports
cp "$CK" "checkpoints/history/$MODEL-$(date +%Y%m%d-%H%M%S).pt"   # backup before touching it
set +e
python -m datevision_v3.train --resume "$CK" --output "$CK" --samples 30000 --epochs 8 $REAL "$@"
status=$?
set -e
[ "$status" -eq 3 ] && { echo "No improvement - model and app assets unchanged."; exit 0; }
[ "$status" -ne 0 ] && exit "$status"
python -m datevision_v3.export --checkpoint "$CK" --output "exports/$MODEL.onnx"
cp "exports/$MODEL.onnx" ../assets/models/ner.onnx
echo "Done. Rebuild the app to ship the new assets/models/ner.onnx."
