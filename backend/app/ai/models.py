"""The models that can be picked with AI_MODEL.

Changing the model means new numbers for every photo: lists from two different
models can not be compared. The worker sees what is missing and makes it.
"""
import hashlib
import os
import urllib.request
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

# A tiny file can hide a huge picture. Ours are at most 1280 by 1280.
Image.MAX_IMAGE_PIXELS = 4_000_000


class BadPhoto(Exception):
    """This file is not a photo we can read. Trying again will not help."""


def open_photo(data: bytes) -> Image.Image:
    try:
        with Image.open(BytesIO(data), formats=["JPEG"]) as photo:
            return ImageOps.exif_transpose(photo).convert("RGB")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
        raise BadPhoto("This photo could not be read") from error


def same_length(numbers: np.ndarray) -> list[float]:
    """Make the arrow 1 long, so that only its direction counts."""
    length = float(np.linalg.norm(numbers))
    if not np.isfinite(length) or length == 0:
        raise BadPhoto("This photo gave no usable numbers")
    return (numbers / length).tolist()


class Colours:
    """Not a real model: it only looks at which colours are where.

    It needs no download, so the tests use it, and it is a good thing to
    compare with. A real model has to beat this clearly to be worth its size.
    """

    name = "colours"

    def embed(self, photo: bytes) -> list[float]:
        small = open_photo(photo).resize((8, 8), Image.Resampling.BOX)
        numbers = np.asarray(small, dtype=np.float32).ravel() / 255
        return same_length(numbers - numbers.mean() + 1e-6)


class Siglip2:
    """SigLIP 2 base by Google (Apache 2.0), only the half that sees pictures.

    The photo is cut into 14 by 14 squares. The model compares the squares
    with each other in 12 rounds and sums up the whole photo in 768 numbers.
    """

    name = "siglip2-base"
    side = 224
    # A fixed version, so the file can not change without us knowing.
    url = (
        "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX"
        "/resolve/ba1f3b0843f24bc5417d38e19c37b287d719b2f4/onnx/"
    )
    # 372 MB. There is a 95 MB version with rounded numbers, but on 179 real
    # pieces it put the right one in the first five 58% of the time, not 83%.
    file = "vision_model.onnx"
    sha256 = "c0573e3f4140c3a7c4e9cc5912bd6b26a033b46a6a8e8af26cbea262b163bcad"

    def __init__(self):
        import onnxruntime

        onnxruntime.disable_telemetry_events()  # nothing about us goes to its makers
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = int(os.environ.get("AI_THREADS", "4"))
        # A little slower, but it needs less memory.
        options.enable_cpu_mem_arena = False
        options.add_session_config_entry("session.disable_prepacking", "1")
        self.session = onnxruntime.InferenceSession(
            fetch(self.url + self.file, f"{self.name}-{self.file}", self.sha256),
            options,
            providers=["CPUExecutionProvider"],
        )

    def embed(self, photo: bytes) -> list[float]:
        size = (self.side, self.side)
        picture = open_photo(photo).resize(size, Image.Resampling.BILINEAR)
        # The model learned from colours between -1 and 1, not 0 to 255.
        pixels = np.asarray(picture, dtype=np.float32) / 127.5 - 1
        pixels = pixels.transpose(2, 0, 1)[None]  # one photo, colours first
        [numbers] = self.session.run(["pooler_output"], {"pixel_values": pixels})
        return same_length(numbers[0])


MODELS = {model.name: model for model in (Siglip2, Colours)}


def fetch(url: str, name: str, sha256: str) -> Path:
    """Download the model once, and check that it is the file we expect."""
    folder = Path(os.environ.get("AI_MODEL_DIR", "ai-models"))
    path = folder / name
    if path.exists() and fingerprint(path) == sha256:
        return path
    folder.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    # After a broken connection, carry on from where it stopped.
    have = part.stat().st_size if part.exists() else 0
    request = urllib.request.Request(url, headers={"Range": f"bytes={have}-"})
    with urllib.request.urlopen(request, timeout=60) as source:
        goes_on = have and source.status == 206
        with part.open("ab" if goes_on else "wb") as file:
            while piece := source.read(1 << 20):
                file.write(piece)
    if fingerprint(part) != sha256:
        part.unlink()
        raise RuntimeError(f"The download of {name} is not the file we expect")
    return part.replace(path)


def fingerprint(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()
