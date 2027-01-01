"""Photos sorted by the colours of a piece."""
from uuid import uuid4

import pytest


@pytest.fixture(autouse=True)
def bucket(monkeypatch):
    for name, value in {
        "S3_BUCKET": "photos", "S3_ENDPOINT": "https://bucket.example",
        "S3_KEY_ID": "id", "S3_SECRET": "secret", "S3_REGION": "auto",
    }.items():
        monkeypatch.setenv(name, value)


def add_photo(person, product, **more):
    body = {"product_id": product, "bytes": 200000, "thumb_bytes": 20000}
    return person.post("/photos/upload-url", body | more)["photo"]


def colours(person, product):
    return [photo["colour"] for photo in person.get(f"/products/{product}")["photos"]]


def test_a_photo_keeps_its_colour(owner):
    product = owner.product({"colour": "Gold"}, {"colour": "Silver"})["id"]
    photo = add_photo(owner, product, colour="gold")
    assert photo["colour"] == "Gold"  # the way the piece spells it
    assert owner.post(f"/photos/{photo['id']}/confirm")["colour"] == "Gold"
    assert add_photo(owner, product, sort_order=1)["colour"] is None
    assert colours(owner, product) == ["Gold", None]
    [synced, _] = owner.get("/sync/pull")["photos"]
    assert synced["colour"] == "Gold"


def test_a_colour_can_be_changed_and_taken_off(owner):
    product = owner.product({"colour": "Gold"}, {"colour": "Silver"})["id"]
    photo = add_photo(owner, product)
    path = f"/photos/{photo['id']}"
    since = owner.get("/sync/pull")["next_since"]
    assert owner.patch(path, {"colour": "Silver"})["colour"] == "Silver"
    [news] = owner.get(f"/sync/pull?since={since}")["photos"]
    assert news["colour"] == "Silver"
    # Other changes leave it alone.
    assert owner.patch(path, {"sort_order": 3})["colour"] == "Silver"
    assert owner.patch(path, {"colour": None})["colour"] is None


def test_only_a_colour_the_piece_has(owner):
    product = owner.product({"colour": "Gold"})["id"]
    photo = add_photo(owner, product)
    owner.patch(f"/photos/{photo['id']}", {"colour": "Pink"}, expect=422)
    owner.patch(f"/photos/{photo['id']}", {"colour": "x" * 41}, expect=422)
    # A new photo is saved anyway, without the colour.
    assert add_photo(owner, product, colour="Pink")["colour"] is None


def test_sent_again_with_another_colour(owner):
    product = owner.product({"colour": "Gold"}, {"colour": "Silver"})["id"]
    photo_id = str(uuid4())
    add_photo(owner, product, id=photo_id, colour="Gold")
    add_photo(owner, product, id=photo_id, colour="Silver")
    assert colours(owner, product) == ["Silver"]


def test_photos_follow_a_renamed_colour(owner):
    made = owner.product({"size": "S", "colour": "Gold"}, {"size": "M", "colour": "Gold"})
    add_photo(owner, made["id"], colour="Gold")
    small, medium = [variant["id"] for variant in made["variants"]]
    owner.patch(f"/variants/{small}", {"colour": "Yellow gold"})
    assert colours(owner, made["id"]) == ["Gold"]  # size M still has it
    owner.patch(f"/variants/{medium}", {"colour": "Yellow gold"})
    assert colours(owner, made["id"]) == ["Yellow gold"]
    owner.patch(f"/variants/{small}", {"colour": "yellow gold"})
    owner.patch(f"/variants/{medium}", {"colour": None})
    assert colours(owner, made["id"]) == ["Yellow gold"]
    owner.patch(f"/variants/{small}", {"colour": None})
    assert colours(owner, made["id"]) == [None]


def test_another_shop_cannot_change_it(owner, other_owner):
    product = owner.product({"colour": "Gold"})["id"]
    photo = add_photo(owner, product)
    other_owner.patch(f"/photos/{photo['id']}", {"colour": "Gold"}, expect=404)
