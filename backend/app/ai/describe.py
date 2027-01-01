"""Say in words what a photo shows: necklace, gold-coloured, heart.

The photo model already turned the photo into numbers. Here they are compared
with the numbers of every word it may say (words.py). That is a few thousand
multiplications, so it costs nothing next to reading the photo itself.
"""
from functools import cache
from pathlib import Path

import numpy as np

from app.ai import words


def file_of(model: str) -> Path:
    return Path(__file__).with_name(f"words-{model}.npz")


@cache
def load_words(path: Path) -> dict[str, np.ndarray]:
    with np.load(path) as file:
        found = {name: file[name] for name in file.files}
    if found.pop("fingerprint") != words.fingerprint():
        raise RuntimeError("words.py changed. Run python -m app.ai.make_words")
    return found


def describe(model: str, numbers: list[float]) -> list[dict]:
    """[{"field": "category", "value": "NK", "score": 0.98}, ...]

    Only what the model is sure enough about. The rest is left out.
    """
    path = file_of(model)
    if not path.exists():
        return []  # this model can find pieces, but knows no words
    known = load_words(path)
    photo = np.asarray(numbers, dtype=np.float32)

    def best(group: str) -> tuple[str, float]:
        fits = known[group].astype(np.float32) @ photo * known["scale"]
        # Turns "how alike" into shares that add up to 1, like a vote.
        share = np.exp(fits - fits.max())
        share /= share.sum()
        at = int(share.argmax())
        return list(words.GROUPS[group])[at], float(share[at])

    said = []

    def say(field: str, group: str) -> str | None:
        value, score = best(group)
        if not value or score < words.SURE[field]:
            return None
        said.append({"field": field, "value": value, "score": round(score, 3)})
        return value

    category = say("category", "category")
    if category in words.STYLE:
        say("style", f"style {category}")
    for field in ("metal", "colour", "design"):
        say(field, field)
    return said
