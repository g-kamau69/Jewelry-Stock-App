"""Login, roles, and keeping shops apart."""
from uuid import uuid4

import pytest

from app.main import app
from app.models import Login, User
from app.schemas import now
from conftest import at


def log_in(api, phone="0712000001", pin="1234"):
    return api.post("/api/v1/auth/login", json={"phone": phone, "pin": pin})


class TestLogin:
    @pytest.mark.parametrize(
        "phone", ["0712000001", "0712 000 001", "254712000001", "+254 712-000-001"]
    )
    def test_login(self, api, owner, phone):
        answer = log_in(api, phone)
        assert answer.status_code == 200
        headers = {"Authorization": f"Bearer {answer.json()['token']}"}
        me = api.get("/api/v1/me", headers=headers).json()
        assert me["user"]["role"] == "owner"
        assert "pin_hash" not in me["user"]
        assert api.post("/api/v1/auth/logout", headers=headers).status_code == 204
        assert api.get("/api/v1/me", headers=headers).status_code == 401

    def test_wrong_pin_and_unknown_phone_look_the_same(self, api, owner):
        wrong, unknown = log_in(api, pin="9999"), log_in(api, "0799999999")
        assert wrong.status_code == unknown.status_code == 401
        assert wrong.json() == unknown.json()

    def test_five_wrong_pins_lock_the_number(self, api, owner, session):
        for _ in range(5):
            assert log_in(api, pin="9999").status_code == 401
        assert log_in(api).status_code == 429
        session.get(User, owner.id).locked_until = now()
        session.commit()
        assert log_in(api).status_code == 200

    def test_old_token_stops_working(self, owner, session):
        owner.get("/me")
        session.query(Login).update({Login.expires_at: now()})
        session.commit()
        owner.get("/me", expect=401)


def test_everything_else_needs_a_login(api):
    """Walks every address, so a new one cannot be left open by mistake."""
    open_to_all = {"/api/v1/health", "/api/v1/auth/login"}
    checked = 0
    for path, methods in app.openapi()["paths"].items():
        if path in open_to_all:
            continue
        for part in ["product_id", "variant_id", "sale_id", "count_id", "photo_id",
                     "channel_id", "user_id", "picture_id", "place_id"]:
            path = path.replace("{%s}" % part, str(uuid4()))
        for method in methods:
            assert api.request(method, path, json={}).status_code == 401, path
            checked += 1
    assert checked > 25


class TestStaff:
    def test_staff_can_sell_and_restock_but_not_fix(self, owner, staff):
        variant = staff.variant(3)
        staff.sell(variant)
        staff.post("/intakes", {"lines": [{"variant_id": variant, "qty": 1}]})
        product = owner.get("/products")[0]["id"]
        staff.patch(f"/products/{product}", {"price_cents": 1}, expect=403)
        staff.patch(f"/variants/{variant}", {"price_cents": 1}, expect=403)
        staff.post("/counts", expect=403)
        staff.post("/channels", {"name": "New"}, expect=403)
        staff.get("/staff", expect=403)
        staff.get("/export.xlsx", expect=403)

    def test_only_the_owner_sees_buying_prices(self, owner, staff):
        owner.variant(3, unit_cost_cents=60000)

        def cost(person):
            return [
                person.get("/products")[0]["variants"][0]["avg_cost_cents"],
                person.get("/sync/pull")["variants"][0]["avg_cost_cents"],
            ]

        assert cost(owner) == [60000, 60000]
        assert cost(staff) == [None, None]

    def test_add_and_remove_staff(self, api, owner):
        person = {"name": "Amina", "phone": "0712000009", "pin": "4321"}
        added = owner.post("/staff", person)
        assert added["role"] == "staff"
        owner.post("/staff", person, expect=409)
        token = log_in(api, "0712000009", "4321").json()["token"]
        headers = {"Authorization": f"Bearer {token}"}
        assert api.get("/api/v1/me", headers=headers).status_code == 200
        owner.patch(f"/staff/{added['id']}", {"active": False})
        assert api.get("/api/v1/me", headers=headers).status_code == 401
        assert log_in(api, "0712000009", "4321").status_code == 401
        owner.patch(f"/staff/{owner.id}", {"active": False}, expect=422)


class TestShopsAreKeptApart:
    def test_other_shops_rows_do_not_exist(self, owner, other_owner):
        product = owner.product({"opening_count": 3})
        variant = product["variants"][0]["id"]
        sale = owner.sell(variant)
        count = owner.post("/counts")
        channel = owner.get("/channels")[0]["id"]
        them = other_owner

        them.get(f"/products/{product['id']}", expect=404)
        them.patch(f"/products/{product['id']}", {"name": "X"}, expect=404)
        them.post(f"/products/{product['id']}/variants", {"size": "S"}, expect=404)
        them.patch(f"/variants/{variant}", {"low_level": 1}, expect=404)
        them.get(f"/variants/{variant}/moves", expect=404)
        them.sell(variant, expect=404)
        them.post(f"/sales/{sale['id']}/void", expect=404)
        body = {"items": [{"variant_id": variant}]}
        them.post(f"/sales/{sale['id']}/returns", body, expect=404)
        them.post("/intakes", {"lines": [{"variant_id": variant, "qty": 1}]}, expect=404)
        line = {"variant_id": variant, "expected": 2, "counted": 2}
        them.post(f"/counts/{count['id']}/lines", line, expect=404)
        them.post(f"/counts/{count['id']}/finish", expect=404)
        them.patch(f"/channels/{channel}", {"name": "X"}, expect=404)
        them.patch(f"/staff/{owner.id}", {"name": "X"}, expect=404)
        them.product(category_id=owner.category(), expect=404)
        mine = them.variant(1)
        them.sell(mine, channel_id=channel, expect=404)
        photo = {"product_id": product["id"], "bytes": 1, "thumb_bytes": 1}
        them.post("/photos/upload-url", photo, expect=404)
        assert owner.look(variant)[0] == 2

    def test_lists_only_show_your_shop(self, owner, other_owner):
        owner.variant(0)
        assert other_owner.get("/products") == []
        assert other_owner.get("/alerts")["sold_out"] == []
        pulled = other_owner.get("/sync/pull")
        assert (pulled["products"], pulled["variants"]) == ([], [])
        assert len(pulled["categories"]) == 8

    def test_same_op_id_in_two_shops_never_leaks(self, owner, other_owner):
        sale_id = str(uuid4())
        owner.sell(owner.variant(3), id=sale_id)
        theirs = other_owner.variant(3)
        other_owner.sell(theirs, id=sale_id, happened_at=at(1), expect=409)
        assert other_owner.look(theirs)[0] == 3


class TestPhoneApps:
    """The iPhone and Android apps call the API from another address."""

    def ask(self, api, origin):
        return api.options(
            "/api/v1/sync/push",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )

    @pytest.mark.parametrize("origin", ["capacitor://localhost", "https://localhost"])
    def test_our_apps_may_call(self, api, origin):
        answer = self.ask(api, origin)
        assert answer.status_code == 200
        assert answer.headers["access-control-allow-origin"] == origin

    def test_other_websites_may_not(self, api):
        assert "access-control-allow-origin" not in self.ask(api, "https://example.com").headers
