# DateVision API, bundled with the Recall app. Runs fully on this machine:
# model weights and OCR weights are baked into the image at build time.
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONUTF8=1 PIP_NO_CACHE_DIR=1 OMP_NUM_THREADS=4
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 libgomp1 tzdata && rm -rf /var/lib/apt/lists/*
RUN pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
COPY requirements.txt .
RUN pip install -r requirements.txt
# Public EasyOCR fa/en weights, fetched once at build time and cached in the image.
RUN python -c "import easyocr; easyocr.Reader(['fa','en'], gpu=False, model_storage_directory='/opt/easyocr', download_enabled=True)"
COPY datevision_v2 datevision_v2
COPY datevision_v3 datevision_v3
COPY checkpoints checkpoints
COPY ai_analyse.py datevision_api.py ./
EXPOSE 8000
ENTRYPOINT ["python", "datevision_api.py"]
