"""Each shop's own name, colour, logo and welcome photo."""
import pytest
from alembic import command

from app.services import look
from conftest import alembic_config, connect, new_database

PNG = b"\x89PNG\r\n\x1a\n" + b"logo"
JPEG = b"\xff\xd8\xff" + b"photo"
WEBP = b"RIFF\x04\x00\x00\x00WEBP"
SVG = b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"


def send(person, kind, data, expect=200):
    answer = person.api.put(
        f"/api/v1/shop/pictures/{kind}",
        content=data,
        headers=person.headers | {"Content-Type": "application/octet-stream"},
    )
    assert answer.status_code == expect, answer.text
    return answer.json()


def test_a_new_shop_starts_plain(owner):
    shop = owner.get("/me")["shop"]
    assert (shop["colour"], shop["logo_id"], shop["welcome_id"]) == (None, None, None)


def test_a_new_look_reaches_every_phone_of_the_shop_only(owner, staff, other_owner):
    before = other_owner.get("/sync/pull")["shop"]
    owner.patch("/shop", {"name": "Amani Gems", "colour": "#8A2846"})
    send(owner, "logo", PNG)
    saved = send(owner, "welcome", JPEG)
    assert (saved["name"], saved["colour"]) == ("Amani Gems", "#8a2846")
    assert staff.get("/sync/pull")["shop"] == saved == owner.get("/me")["shop"]
    assert staff.get(f"/shop/pictures/{saved['logo_id']}") == PNG
    assert staff.get(f"/shop/pictures/{saved['welcome_id']}") == JPEG
    other_owner.get(f"/shop/pictures/{saved['logo_id']}", expect=404)
    assert other_owner.get("/sync/pull")["shop"] == before


def test_one_shop_cannot_replace_or_remove_the_picture_of_another(owner, other_owner):
    mine = send(owner, "logo", PNG)
    send(other_owner, "logo", WEBP)
    other_owner.call("DELETE", "/shop/pictures/logo")
    assert owner.get("/me")["shop"] == mine


def test_a_new_picture_replaces_the_old_one(owner):
    old = send(owner, "logo", PNG)["logo_id"]
    new = send(owner, "logo", WEBP)["logo_id"]
    assert new != old
    owner.get(f"/shop/pictures/{old}", expect=404)
    answer = owner.api.get(f"/api/v1/shop/pictures/{new}", headers=owner.headers)
    assert answer.headers["content-type"] == "image/webp"
    assert answer.headers["cache-control"] == "no-store"
    assert owner.call("DELETE", "/shop/pictures/logo")["logo_id"] is None
    assert owner.call("DELETE", "/shop/pictures/logo")["logo_id"] is None  # twice is fine


def test_only_what_was_sent_changes(owner):
    owner.patch("/shop", {"colour": "#123456"})
    shop = owner.patch("/shop", {"name": "New name"})
    assert shop["colour"] == "#123456"
    assert owner.patch("/shop", {"colour": None})["colour"] is None


def test_only_the_owner_changes_the_look(staff):
    staff.patch("/shop", {"name": "Mine now"}, expect=403)
    send(staff, "logo", PNG, expect=403)
    staff.call("DELETE", "/shop/pictures/logo", expect=403)


@pytest.mark.parametrize("colour", ["red", "#12345", "#1234567", "#12345g", "url(x)", 5])
def test_a_colour_is_only_a_colour(owner, colour):
    owner.patch("/shop", {"colour": colour}, expect=422)


@pytest.mark.parametrize("name", ["", "   ", "x" * 121, None])
def test_a_shop_always_has_a_name(owner, name):
    owner.patch("/shop", {"name": name}, expect=422)


def test_wrong_pictures_are_refused(owner):
    send(owner, "logo", SVG, expect=422)  # it can carry code
    send(owner, "logo", b"", expect=422)
    send(owner, "logo", PNG + b"x" * look.MAX_BYTES, expect=413)
    send(owner, "background", PNG, expect=422)
    assert owner.get("/me")["shop"]["logo_id"] is None


def test_the_first_shop_keeps_its_look():
    """It was built into the app before. The migration gives it to the shop."""
    name = "jewelry_test_look"
    new_database(name)
    config = alembic_config(name)
    command.upgrade(config, "0006")
    with connect(name) as db:
        db.execute("INSERT INTO shops (id, name) VALUES (gen_random_uuid(), 'First')")
    command.upgrade(config, "0007")
    with connect(name) as db:
        assert db.execute("SELECT colour FROM shops").fetchall() == [("#47593a",)]
        pictures = db.execute(
            "SELECT kind, content_type, length(data) FROM shop_pictures ORDER BY kind"
        ).fetchall()
    assert [row[:2] for row in pictures] == [
        ("logo", "image/svg+xml"), ("welcome", "image/webp"),
    ]
    assert all(size > 10_000 for _, _, size in pictures)
