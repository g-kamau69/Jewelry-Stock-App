"""How good is a model at our photos? python -m app.ai.measure <folder>

The folder has one folder per piece, with two or more JPEG photos in each:
    photos/NK-0001/1.jpg, photos/NK-0001/2.jpg, photos/NK-0002/1.jpg ...

The first photo of every piece is the one saved in the shop. The other photos
are the searches. For each search we look at which place the right piece came:
    recall@1: how often it was first
    recall@5: how often it was among the five that the app shows
"""
import sys
import time
from pathlib import Path

import numpy as np

from app import ai


def recall(saved: np.ndarray, asked: np.ndarray, right: np.ndarray, top: int) -> float:
    """Every arrow is 1 long, so multiplying them gives the cosine directly."""
    alike = asked @ saved.T
    best = np.argsort(-alike, axis=1)[:, :top]
    return float((best == right[:, None]).any(axis=1).mean())


def main(folder: str) -> None:
    pieces = [sorted(piece.glob("*.jpg")) for piece in sorted(Path(folder).iterdir())]
    pieces = [photos for photos in pieces if len(photos) >= 2]
    if not pieces:
        raise SystemExit("No piece with two photos found in this folder")
    model = ai.load()
    started = time.perf_counter()
    numbers = [[model.embed(photo.read_bytes()) for photo in piece] for piece in pieces]
    photos = sum(map(len, pieces))
    each = (time.perf_counter() - started) * 1000 / photos
    saved = np.array([piece[0] for piece in numbers])
    asked = np.array([photo for piece in numbers for photo in piece[1:]])
    right = np.array([i for i, piece in enumerate(numbers) for _ in piece[1:]])
    print(f"{model.name}: {len(pieces)} pieces, {len(asked)} searches")
    print(f"recall@1 {recall(saved, asked, right, 1):.1%}")
    print(f"recall@5 {recall(saved, asked, right, 5):.1%}")
    print(f"{each:.0f} ms for one photo")


if __name__ == "__main__":
    main(*sys.argv[1:2] or ["photos"])
