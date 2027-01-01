"""Turn the sentences of words.py into numbers, once, on a computer.

Run it after a change to words.py:

    python -m pip install numpy sentencepiece
    python -m app.ai.make_words

It downloads Google's own SigLIP 2 file (1.5 GB) into ai-models and writes
words-siglip2-base.npz, which goes into Git. The app never runs this.

This is the half of the model that reads. It is written out here instead of
using a big package, so you can follow what happens to a sentence:
  1. Cut it into pieces of words, and look up 768 numbers for each piece.
  2. 12 rounds: every piece looks at all the others (attention), then is worked
     on by itself (the two dense layers).
  3. The last place has seen the whole sentence. Its numbers are the answer.
"""
import urllib.request
from pathlib import Path

import numpy as np

from app.ai import words

HOME = "https://storage.googleapis.com/big_vision/"
WEIGHTS = "siglip2/siglip2_b16_224.npz"
PIECES = "gemma_tokenizer.model"
FOLDER = Path("ai-models")
OUT = Path(__file__).with_name("words-siglip2-base.npz")
LENGTH, HEADS, ROUNDS = 64, 12, 12


def download(name: str) -> Path:
    path = FOLDER / Path(name).name
    if not path.exists():
        FOLDER.mkdir(exist_ok=True)
        part = path.with_suffix(".part")
        urllib.request.urlretrieve(HOME + name, part)
        part.replace(path)
    return path


class Reader:
    def __init__(self, weights: Path, pieces: Path):
        import sentencepiece

        self.pieces = sentencepiece.SentencePieceProcessor(str(pieces))
        with np.load(weights) as file:
            start = "params/txt/"
            self.w = {
                key.removeprefix(start): file[key]
                for key in file.files if key.startswith(start)
            }
            # How strongly the model turns "a bit more alike" into "surer".
            self.scale = float(np.exp(file["params/t"][0]))

    def norm(self, x, name, at=...):
        """Bring every list of numbers to the same size."""
        x = (x - x.mean(-1, keepdims=True)) / np.sqrt(x.var(-1, keepdims=True) + 1e-6)
        return x * self.w[f"{name}/scale"][at] + self.w[f"{name}/bias"][at]

    def attention(self, x, at):
        name = "Encoder_0/encoderblock/MultiHeadDotProductAttention_0/"
        ask, key, value = (
            np.einsum("ntd,dhe->nhte", x, self.w[f"{name}{part}/kernel"][at])
            + self.w[f"{name}{part}/bias"][at][None, :, None]
            for part in ("query", "key", "value")
        )
        fits = np.einsum("nhte,nhse->nhts", ask, key) / np.sqrt(ask.shape[-1])
        share = softmax(fits)
        seen = np.einsum("nhts,nhse->nhte", share, value)
        mixed = np.einsum("nhte,hed->ntd", seen, self.w[f"{name}out/kernel"][at])
        return mixed + self.w[f"{name}out/bias"][at]

    def dense(self, x, at):
        name = "Encoder_0/encoderblock/MlpBlock_0/Dense_"
        x = x @ self.w[f"{name}0/kernel"][at] + self.w[f"{name}0/bias"][at]
        x = 0.5 * x * (1 + np.tanh(np.sqrt(2 / np.pi) * (x + 0.044715 * x**3)))
        return x @ self.w[f"{name}1/kernel"][at] + self.w[f"{name}1/bias"][at]

    def read(self, sentences: list[str]) -> np.ndarray:
        ids = np.zeros((len(sentences), LENGTH), dtype=int)
        for row, sentence in zip(ids, sentences):
            found = (self.pieces.encode(sentence.lower()) + [1])[:LENGTH]  # 1 is "end"
            row[: len(found)] = found
        x = self.w["Embed_0/embedding"][ids] + self.w["pos_embedding"]
        block = "Encoder_0/encoderblock/LayerNorm_"
        for at in range(ROUNDS):
            x = x + self.attention(self.norm(x, f"{block}0", at), at)
            x = x + self.dense(self.norm(x, f"{block}1", at), at)
        x = self.norm(x, "Encoder_0/encoder_norm")[:, -1]
        return one_long(x @ self.w["head/kernel"] + self.w["head/bias"])


def softmax(x):
    x = np.exp(x - x.max(-1, keepdims=True))
    return x / x.sum(-1, keepdims=True)


def one_long(x):
    return x / np.linalg.norm(x, axis=-1, keepdims=True)


def main() -> None:
    reader = Reader(download(WEIGHTS), download(PIECES))
    groups = {}
    for group, options in words.GROUPS.items():
        rows = [
            reader.read([form.format(text) for text in texts for form in words.FORMS])
            for texts in options.values()
        ]
        groups[group] = one_long(np.array([row.mean(0) for row in rows]))
        print(group, "done")
    np.savez_compressed(
        OUT,
        fingerprint=words.fingerprint(),
        scale=reader.scale,
        **{group: numbers.astype(np.float16) for group, numbers in groups.items()},
    )


if __name__ == "__main__":
    main()
