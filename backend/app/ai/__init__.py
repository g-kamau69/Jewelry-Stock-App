"""The photo model, behind one small door.

A photo model turns a picture into a list of numbers, called an embedding.
Two photos of the same piece get lists that point in nearly the same
direction, even when the light or the background is different. Finding a
piece is then only: which saved list points most like this one?

AI_MODEL in the settings says which model is used. Empty means no AI, and the
rest of the app works as before. The API only reads the name. The model itself
is loaded by app.worker alone, because it needs more memory than the API has.
"""
import os
from typing import Protocol


class Embedder(Protocol):
    name: str

    def embed(self, photo: bytes) -> list[float]:
        """The numbers of one photo. Their length, as an arrow, is always 1."""


def model_name() -> str:
    return os.environ.get("AI_MODEL", "").strip()


def is_on() -> bool:
    return bool(model_name())


def load() -> Embedder:
    """Get the model ready. A new model only needs a few lines here."""
    from app.ai import models  # Pillow and ONNX Runtime are only in the worker

    name = model_name()
    if name not in models.MODELS:
        known = ", ".join(models.MODELS)
        raise SystemExit(f"AI_MODEL is {name!r}. Use one of: {known}")
    return models.MODELS[name]()
