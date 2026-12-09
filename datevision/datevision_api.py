
import io
import json
import logging
import os
import tempfile
import warnings

from datetime import date
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import urlsplit


LOG = logging.getLogger("datevision-api")

MAX_BODY = 12 * 1024 * 1024
MAX_PIXELS = 12_000_000

FORMATS = {
    "PNG": ".png",
    "JPEG": ".jpg",
    "WEBP": ".webp",
    "BMP": ".bmp",
    "TIFF": ".tiff",
}


class APIError(Exception):

    def __init__(self, status, message):
        self.status = status
        self.message = message
        super().__init__(message)


# ==========================================
# TIME RESOLUTION
# ==========================================

def apply_clock_default(result):

    for candidate in result.get("candidates", []):
        apply_clock_default(candidate)

    issues = result.get("issues", [])

    h = result.get("hour")
    m = result.get("minute")

    if (
        "AM/PM unspecified" in issues
        and isinstance(h, int)
        and isinstance(m, int)
    ):

        if (
            0 <= h < 24
            and 0 <= m < 60
            and "ocr_time_unresolved" not in issues
            and "invalid time" not in issues
        ):

            result["time"] = f"{h:02d}:{m:02d}"
            result["time_period_inferred"] = True

            result["issues"] = [
                issue
                for issue in issues
                if issue != "AM/PM unspecified"
            ]

            result.pop("time_candidates", None)

            if (
                result.get("status") == "partial"
                and not result["issues"]
                and result.get("date")
            ):
                result["status"] = "complete"

        elif not (0 <= h < 24 and 0 <= m < 60):

            result["issues"] = [
                issue
                for issue in issues
                if issue != "AM/PM unspecified"
            ] + ["invalid time"]

            result.pop("time_candidates", None)

    return result


# ==========================================
# UPLOAD PARSER
# ==========================================

def parse_upload(content_type, body):

    if "\r" in content_type or "\n" in content_type:
        raise APIError(400, "Invalid Content-Type")

    if content_type.lower().startswith("multipart/form-data"):

        msg = BytesParser(
            policy=policy.default
        ).parsebytes(
            b"Content-Type: "
            + content_type.encode("ascii")
            + b"\r\nMIME-Version: 1.0\r\n\r\n"
            + body
        )

        if not msg.is_multipart() or msg.defects:
            raise APIError(400, "Malformed multipart request")

        fields = {}

        for part in msg.iter_parts():

            key = part.get_param(
                "name",
                header="content-disposition",
            )

            if (
                key not in ("image", "reference_date")
                or key in fields
                or part.is_multipart()
            ):
                raise APIError(
                    400,
                    "Expected one image and optional reference_date",
                )

            fields[key] = (
                part.get_payload(decode=True) or b"",
                part.get_filename(),
            )

        if "image" not in fields:
            raise APIError(400, "Missing image field")

        data, filename = fields["image"]

        try:

            if "reference_date" in fields:
                reference = date.fromisoformat(
                    fields["reference_date"][0]
                    .decode("ascii")
                    .strip()
                )
            else:
                reference = date.today()

        except (ValueError, UnicodeError):

            raise APIError(
                400,
                "reference_date must be YYYY-MM-DD",
            )

        return data, filename or "upload", reference

    allowed_types = (
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/bmp",
        "image/tiff",
        "application/octet-stream",
    )

    if content_type.lower().split(";")[0].strip() in allowed_types:

        return body, "upload", date.today()

    raise APIError(
        415,
        "Use multipart/form-data with image field "
        "or a supported image content type",
    )


# ==========================================
# IMAGE VALIDATION
# ==========================================

def validated_image(data):

    from PIL import Image, ImageOps

    if not data:
        raise APIError(400, "Empty image")

    try:

        with Image.open(io.BytesIO(data)) as im:

            if im.format not in FORMATS:
                raise APIError(415, "Unsupported image format")

            if im.width * im.height > MAX_PIXELS:
                raise APIError(413, "Image exceeds 12 megapixels")

            if getattr(im, "n_frames", 1) != 1:
                raise APIError(
                    415,
                    "Only single-frame images are supported",
                )

            im.load()

            return ImageOps.exif_transpose(im).convert("RGB")

    except APIError:
        raise

    except Image.DecompressionBombError:
        raise APIError(413, "Image too large")

    except (OSError, ValueError, SyntaxError):
        raise APIError(422, "Invalid or corrupt image")


# ==========================================
# DATEVISION INFERENCE ENGINE
# ==========================================

import re


def get_latest_checkpoint():

    checkpoint_dir = Path("checkpoints")
    candidates = []

    for path in checkpoint_dir.glob("ner*.pt"):

        if not path.is_file() or path.stat().st_size == 0:
            continue

        if path.name == "ner.pt":
            version = 3

        else:
            match = re.fullmatch(r"ner-v(\d+)\.pt", path.name)

            if not match:
                continue

            version = int(match.group(1))

        candidates.append((version, path))

    if not candidates:
        raise RuntimeError("No trained checkpoint found")

    version, checkpoint = max(
        candidates,
        key=lambda item: item[0],
    )

    LOG.info("Selected latest model: V%s", version)

    return checkpoint

class Engine:

    def __init__(self):

        import torch
        import easyocr

        from datevision_v3.infer import Extractor
        from ai_analyse import analyse_image

        checkpoint = get_latest_checkpoint()

        if not checkpoint.is_file():
            raise RuntimeError(
                f"Missing checkpoint: {checkpoint}"
            )

        torch.set_num_threads(4)

        LOG.info("Loading trained model...")

        self.extractor = Extractor(checkpoint)

        LOG.info("Loading EasyOCR...")

        self.reader = easyocr.Reader(
            ["fa", "en"],
            gpu=False,
            model_storage_directory="/opt/easyocr",
            download_enabled=False,
            quantize=True,
        )

        self.analyse = analyse_image
        self.checkpoint = str(checkpoint)

        LOG.info("DateVision model loaded successfully")

    def predict(self, image, reference):

        with tempfile.TemporaryDirectory(
            prefix="datevision-"
        ) as tmp:

            path = Path(tmp) / "image.png"

            image.save(path)

            result = self.analyse(
                path,
                self.extractor,
                self.reader,
                reference,
            )

            return apply_clock_default(result)


# ==========================================
# HTTP API
# ==========================================

class Handler(BaseHTTPRequestHandler):

    protocol_version = "HTTP/1.0"

    def setup(self):
        self.request.settimeout(60)
        super().setup()

    def reply(self, status, result):

        body = json.dumps(
            result,
            ensure_ascii=False,
            allow_nan=False,
        ).encode("utf-8")

        self.send_response(status)

        self.send_header(
            "Content-Type",
            "application/json; charset=utf-8",
        )

        self.send_header(
            "Content-Length",
            str(len(body)),
        )

        self.send_header("Cache-Control", "no-store")

        self.end_headers()

        self.wfile.write(body)

    # ======================================
    # GET /health
    # ======================================

    def do_GET(self):

        if urlsplit(self.path).path == "/health":

            self.reply(
                200,
                {
                    "status": "ok",
                    "checkpoint": self.server.engine.checkpoint,
                },
            )

        else:

            self.reply(
                404,
                {"error": "Not found"},
            )

    # ======================================
    # POST /api/v1/analyze
    # ======================================

    def do_POST(self):

        if urlsplit(self.path).path != "/api/v1/analyze":

            self.reply(
                404,
                {"error": "Not found"},
            )

            return

        try:

            if self.headers.get("Transfer-Encoding"):
                raise APIError(
                    400,
                    "Chunked uploads are not supported",
                )

            try:

                length = int(
                    self.headers.get("Content-Length", "")
                )

            except ValueError:

                raise APIError(
                    411,
                    "Content-Length required",
                )

            if length <= 0:
                raise APIError(400, "Empty request")

            if length > MAX_BODY:
                raise APIError(413, "Upload exceeds 12 MiB")

            body = self.rfile.read(length)

            if len(body) != length:
                raise APIError(400, "Incomplete upload")

            data, filename, reference = parse_upload(
                self.headers.get("Content-Type", ""),
                body,
            )

            image = validated_image(data)

            LOG.info(
                "Analyzing image: %s",
                filename,
            )

            result = self.server.engine.predict(
                image,
                reference,
            )

            result["input"] = (
                filename.replace("\\", "/").rsplit("/", 1)[-1]
            )

            self.reply(200, result)

        except APIError as exc:

            self.reply(
                exc.status,
                {
                    "status": "error",
                    "error": exc.message,
                },
            )

        except (
            BrokenPipeError,
            ConnectionResetError,
            TimeoutError,
        ):

            LOG.warning(
                "Client disconnected or timed out"
            )

        except Exception:

            LOG.exception("Inference failed")

            self.reply(
                500,
                {
                    "status": "error",
                    "error": "Inference failed; see server logs",
                },
            )


# ==========================================
# START SERVER
# ==========================================

def main():

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
    )

    warnings.filterwarnings(
        "ignore",
        message=r".*pin_memory.*no accelerator.*",
        category=UserWarning,
    )

    engine = Engine()

    with HTTPServer(
        ("0.0.0.0", 8000),
        Handler,
    ) as server:

        server.engine = engine

        LOG.info("DateVision API is ready on port 8000")
        LOG.info("Checkpoint: %s", engine.checkpoint)

        try:
            server.serve_forever()
        except KeyboardInterrupt:
            LOG.info("Stopping DateVision API")


if __name__ == "__main__":
    main()
