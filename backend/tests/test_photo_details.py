"""Suggesting what a new piece is from its photo."""
from datetime import timedelta
from uuid import uuid4

import pytest

pytest.importorskip("PIL", reason="needs requirements-ai.txt")
import numpy as np
from sqlalchemy import select

from app.ai import describe, words
from app.ai.models import Colours
from app.models import Job, Product, StockMove, Suggestion
from app.schemas import now
from app.services import jobs
from test_photo_search import BLUE, GOLD, Shopper, bucket, jpeg  # noqa: F401


class Describer(Shopper):
    def start(self, person, data, details=None, expect=200):
        details = details or uuid4()
        answer = person.api.put(
            f"/api/v1/photo-details/{details}", content=data,
            headers=person.headers | {"Content-Type": "application/octet-stream"},
        )
        assert answer.status_code == expect, answer.text
        return answer.json()

    def describe(self, person, data):
        details = self.start(person, data)["id"]
        self.work()
        return person.get(f"/photo-details/{details}")


@pytest.fixture
def shop(session, bucket, monkeypatch, tmp_path):  # noqa: F811
    """The toy model learns two words for each field: one gold, one blue."""
    gold, blue = (np.array(Colours().embed(jpeg(c))) for c in (GOLD, BLUE))
    picked = {
        "category": ("NK", "RG"), "style NK": ("Pendant", "Chain"),
        "style RG": ("Band", "Solitaire"), "metal": ("Gold-coloured", ""),
        "colour": ("Gold", "Blue"), "design": ("Heart", ""),
    }
    groups = {}
    for group, options in words.GROUPS.items():
        yes, no = picked.get(group, (None, None))
        arrows = {yes: gold, no: blue}
        groups[group] = np.array([arrows.get(o, -gold - blue) for o in options])
    path = tmp_path / "words.npz"
    np.savez(path, fingerprint=words.fingerprint(), scale=100.0, **groups)
    monkeypatch.setattr(describe, "file_of", lambda model: path)
    return Describer(session, bucket)


def category(person, prefix):
    found = person.get("/categories")
    return next(c["id"] for c in found if c["code_prefix"] == prefix)


class TestSuggesting:
    def test_says_what_it_sees(self, staff, shop):
        staff_sees = shop.describe(staff, jpeg(GOLD))
        assert staff_sees.pop("id")
        assert staff_sees == {
            "status": "ready", "category_id": category(staff, "NK"),
            "style": "Pendant", "design": "Heart", "metal": "Gold-coloured",
            "colour": "Gold",
        }

    def test_leaves_out_what_it_does_not_see(self, owner, shop):
        found = shop.describe(owner, jpeg(BLUE))
        assert found["category_id"] == category(owner, "RG")
        assert (found["colour"], found["metal"], found["design"]) == ("Blue", None, None)

    def test_keeps_quiet_when_it_is_not_sure(self, owner, shop, monkeypatch):
        monkeypatch.setattr(words, "SURE", dict.fromkeys(words.SURE, 1.1))
        found = shop.describe(owner, jpeg(GOLD))
        assert found["status"] == "ready"
        assert not any(found[f] for f in ("category_id", "style", "metal", "colour"))

    def test_finds_the_category_by_its_name(self, owner, shop, session):
        from app.models import Category

        for row in session.scalars(select(Category)):
            row.code_prefix = {"NK": "XA", "RG": "XB", "ER": "XC"}.get(
                row.code_prefix, row.code_prefix
            )
        session.commit()
        assert shop.describe(owner, jpeg(GOLD))["category_id"] == category(owner, "XA")
        # Rings, and not Earrings, which has the same letters inside.
        assert shop.describe(owner, jpeg(BLUE))["category_id"] == category(owner, "XB")

    def test_changes_no_piece_and_no_count(self, owner, shop, session):
        shop.describe(owner, jpeg(GOLD))
        assert session.scalar(select(Product.id)) is None
        assert session.scalar(select(StockMove.id)) is None

    def test_the_photo_is_not_kept(self, owner, shop, session):
        shop.describe(owner, jpeg(GOLD))
        [row] = session.scalars(select(Suggestion))
        assert row.photo is None and row.kind == "describe_photo"

    def test_a_photo_sent_twice_is_read_once(self, owner, shop, session):
        details = shop.start(owner, jpeg(GOLD))["id"]
        shop.start(owner, jpeg(GOLD), details)
        assert len(list(session.scalars(select(Job)))) == 1

    def test_shops_never_see_each_other(self, owner, other_owner, shop):
        found = shop.describe(owner, jpeg(GOLD))
        other_owner.get(f"/photo-details/{found['id']}", expect=404)
        shop.start(other_owner, jpeg(GOLD), found["id"], expect=409)
        theirs = shop.describe(other_owner, jpeg(GOLD))
        assert theirs["category_id"] == category(other_owner, "NK")

    def test_searches_and_details_do_not_mix(self, owner, shop):
        details = shop.start(owner, jpeg(GOLD))["id"]
        owner.get(f"/photo-searches/{details}", expect=404)
        shop.send(owner, jpeg(GOLD), details, expect=409)

    def test_a_search_goes_first(self, owner, shop, session):
        shop.piece(owner, GOLD)
        shop.start(owner, jpeg(GOLD))
        shop.send(owner, jpeg(GOLD))
        order = [jobs.claim(session).kind for _ in range(3)]
        assert order == ["find_by_photo", "describe_photo", "index_photo"]

    def test_too_late_is_dropped(self, owner, shop, session):
        details = shop.start(owner, jpeg(GOLD))["id"]
        [row] = session.scalars(select(Suggestion))
        row.created_at = now() - timedelta(minutes=5)
        session.commit()
        shop.work()
        assert owner.get(f"/photo-details/{details}")["status"] == "failed"
        session.refresh(row)
        assert row.photo is None

    def test_not_a_photo_and_turned_off(self, owner, shop, monkeypatch):
        shop.start(owner, b"hello", expect=422)
        monkeypatch.setenv("AI_MODEL", "")
        shop.start(owner, jpeg(GOLD), expect=503)


class TestSaving:
    def test_the_saved_piece_is_linked(self, owner, shop, session):
        found = shop.describe(owner, jpeg(GOLD))
        product = owner.product({"opening_count": 2}, photo_details_id=found["id"])
        [row] = session.scalars(select(Suggestion))
        assert (str(row.product_id), row.answer) == (product["id"], "picked")
        assert row.answered_at

    def test_an_unknown_suggestion_never_stops_a_piece(
        self, owner, other_owner, shop, session
    ):
        theirs = shop.describe(other_owner, jpeg(GOLD))
        for details in (uuid4(), theirs["id"]):
            owner.product({"opening_count": 1}, photo_details_id=str(details))
        [row] = session.scalars(select(Suggestion))
        assert row.product_id is None


class TestWords:
    """The real words file, without the real model."""

    def test_it_was_made_from_these_words(self):
        known = describe.load_words(describe.file_of("siglip2-base"))
        for group, options in words.GROUPS.items():
            assert known[group].shape == (len(options), 768)
            lengths = np.linalg.norm(known[group].astype(np.float32), axis=1)
            assert np.allclose(lengths, 1, atol=0.01)

    def test_a_change_is_noticed(self, monkeypatch):
        describe.load_words.cache_clear()
        monkeypatch.setattr(words, "FORMS", ["{}"])
        with pytest.raises(RuntimeError, match="make_words"):
            describe.load_words(describe.file_of("siglip2-base"))

    def test_it_never_speaks_of_what_a_photo_can_not_show(self):
        for group, options in words.GROUPS.items():
            for word in options:
                assert not any(c.isdigit() for c in word), word  # no 18K, no grams
        assert all(not m or m.endswith("-coloured") for m in words.METAL)

    def test_a_model_without_words_says_nothing(self):
        assert describe.describe("colours", [1.0]) == []
