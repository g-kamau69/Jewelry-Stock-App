"""What happens when someone sends too much, too often, or nonsense."""
import asyncio
import json
import os
import subprocess
import sys
from datetime import timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import exc, select, text
from starlette.datastructures import Headers
from starlette.exceptions import HTTPException

from app import limits
from app.database import engine, get_db
from app.main import app
from app.models import Login, User
from app.schemas import now
from app.services import accounts
from app.services.tries import Tries
from conftest import BACKEND, at
from test_access import log_in


class TestGuessingPins:
    def test_each_lock_is_longer(self, api, owner, session):
        user = session.get(User, owner.id)
        for minutes in (15, 30, 60, 120, 240, 240):
            accounts.places.seen.clear()
            for _ in range(5):
                assert log_in(api, pin="9999").status_code == 401
            assert abs(user.locked_until - now() - timedelta(minutes=minutes)) < timedelta(seconds=5)
            answer = log_in(api)
            assert answer.status_code == 429
            assert f"{minutes} minutes" in answer.json()["detail"]
            user.locked_until = now()
            session.commit()
        assert log_in(api).status_code == 200
        assert (user.failed_logins, user.locked_until) == (0, None)

    def test_an_unknown_number_locks_like_a_real_one(self, api, owner):
        def answers(phone):
            return [(a.status_code, a.json()) for a in (log_in(api, phone, "9999") for _ in range(7))]

        assert answers("0799999999") == answers("0712000001")

    def test_one_address_cannot_try_many_numbers(self, api, owner):
        for number in range(30):
            assert log_in(api, f"07990000{number:02}").status_code == 401
        assert log_in(api).status_code == 429

    def test_right_pins_do_not_use_up_the_tries(self, api, owner):
        for _ in range(35):
            assert log_in(api).status_code == 200

    def test_expired_logins_are_removed(self, api, owner, session):
        session.query(Login).update({Login.expires_at: now()})
        session.commit()
        assert log_in(api).status_code == 200
        assert len(session.scalars(select(Login).where(Login.user_id == owner.id)).all()) == 1

    def test_the_caller_cannot_choose_the_address(self, monkeypatch):
        def address(**headers):
            return limits.address(SimpleNamespace(
                client=SimpleNamespace(host="10.0.0.1"),
                headers=Headers({name.replace("_", "-"): value for name, value in headers.items()}),
            ))

        # Only Render's own edge can be trusted to write this header.
        monkeypatch.delenv("RENDER", raising=False)
        assert address(cf_connecting_ip="1.2.3.4") == "10.0.0.1"
        monkeypatch.setenv("RENDER", "true")
        assert address(cf_connecting_ip="1.2.3.4", x_forwarded_for="5.6.7.8") == "1.2.3.4"
        assert address(cf_connecting_ip="2001:db8::1") == address(cf_connecting_ip="2001:db8::2")

    def test_the_counter_never_grows_past_its_room(self):
        tries = Tries(most=2, seconds=60, room=3)
        for key in "abcde":
            tries.add(key)
        assert len(tries.seen) == 3 and tries.count("e") == 1 and tries.count("a") == 0


class TestTooBig:
    def push(self, api, size, headers):
        return api.post("/api/v1/sync/push", content=b" " * size, headers=headers)

    def test_a_stranger_can_only_send_a_little(self, api, owner):
        for headers in ({}, {"Authorization": "Bearer nonsense"}, {"Authorization": "Basic x"}):
            assert self.push(api, limits.SMALL + 1, headers).status_code == 401
        big = {"phone": "0712000001", "pin": "1234", "more": "x" * limits.SMALL}
        assert api.post("/api/v1/auth/login", json=big).status_code == 401

    def test_someone_logged_in_has_a_limit_too(self, api, owner):
        assert self.push(api, limits.BIGGEST - 1, owner.headers).status_code == 422  # read, and empty
        answer = self.push(api, limits.BIGGEST + 1, owner.headers)
        assert (answer.status_code, answer.json()["detail"]) == (413, "This is too big. The most is 5 MB")

    @pytest.mark.parametrize("login, expect, most", [(False, 401, 100_000), (True, 413, 5_100_000)])
    def test_reading_stops_when_the_size_was_not_told(self, owner, login, expect, most):
        read = 0

        async def part():
            nonlocal read
            read += 100_000
            return {"type": "http.request", "body": b"x" * 100_000, "more_body": True}

        async def endless(scope, receive, send):
            while True:
                await receive()

        pin = owner.headers["Authorization"].encode() if login else b"Bearer nonsense"
        scope = {"type": "http", "headers": [(b"authorization", pin)]}
        with pytest.raises(HTTPException) as stopped:
            asyncio.run(limits.SizeLimit(endless)(scope, part, None))
        assert (stopped.value.status_code, read) == (expect, most)

    def test_a_busy_database_while_checking_is_not_a_bad_request(self, owner, monkeypatch):
        def broken():
            raise exc.OperationalError("", {}, Exception())

        monkeypatch.setattr(limits, "open_db", broken)
        assert self.push(owner.api, limits.SMALL + 1, owner.headers).status_code == 504


class TestNonsense:
    def op(self, owner, **fields):
        return {"op_id": str(uuid4()), "op_type": "sale", "payload": {}, "user_id": str(owner.id),
                "happened_at": at(1)} | fields

    def send(self, owner, path, body):
        """Sends it just as written, with NaN and half characters."""
        return owner.api.post(f"/api/v1{path}", content=json.dumps(body),
                              headers=owner.headers | {"Content-Type": "application/json"})

    def test_text_that_cannot_be_sent_back(self, owner):
        ops = [self.op(owner, op_id="\ud800"), self.op(owner, op_type="\ud800"),
               self.op(owner, payload={"items": [], "mpesa_ref": "\ud800"}), self.op(owner, op_type="odd")]
        answer = self.send(owner, "/sync/push", {"ops": ops})
        assert answer.status_code == 200
        assert [r["status"] for r in answer.json()["results"]] == ["rejected"] * 4

    @pytest.mark.parametrize("qty", [float("nan"), float("inf"), 10**400, "\ud800"])
    def test_numbers_that_are_not_numbers(self, owner, qty):
        item = {"variant_id": owner.variant(1), "qty": qty}
        assert self.send(owner, "/sales", {"id": str(uuid4()), "items": [item]}).status_code == 422

    def test_an_error_does_not_repeat_the_pin(self, api):
        answer = api.post("/api/v1/auth/login", json={"phone": "0712000001", "pin": "98765432109"})
        assert answer.status_code == 422
        assert "98765" not in answer.text
        assert answer.json()["detail"][0]["loc"] == ["body", "pin"]

    def test_impossible_dates(self, owner):
        variant = owner.variant(1)
        for when in ("9999-12-31T23:59:59Z", "0001-01-01T00:00:00Z"):
            owner.sell(variant, happened_at=when, expect=422)
            owner.post("/holds", {"variant_id": variant, "customer": "A", "until": when}, expect=422)
        for query in ("end=9999-12-31", "end=0001-01-02", "start=0001-01-01"):
            owner.get(f"/reports/sales?{query}", expect=422)
        owner.sell(variant, happened_at="1970-01-01T00:00:00Z")  # a phone with a flat clock
        owner.get("/export.xlsx")


class TestDatabase:
    @pytest.mark.parametrize("error", [
        exc.OperationalError("secret sql", {}, Exception()), exc.TimeoutError(),
    ])
    def test_a_busy_database_is_not_the_changes_fault(self, api, error):
        """The phone tries again after a 504. After a 500 it would give up."""
        def broken():
            raise error
            yield

        app.dependency_overrides[get_db] = broken
        answer = api.get("/api/v1/me", headers={"Authorization": "Bearer x"})
        assert (answer.status_code, answer.json()) == (504, {"detail": "The server is busy. Try again soon"})

    def test_every_connection_has_time_limits(self):
        with engine.connect() as db:
            limits = [db.scalar(text(f"SHOW {name}")) for name in
                      ("lock_timeout", "statement_timeout", "idle_in_transaction_session_timeout")]
        engine.dispose()
        assert limits == ["5s", "30s", "1min"]


class TestHeaders:
    def test_every_answer_has_them(self, api):
        for path in ("/api/v1/health", "/api/v1/me", "/nothing"):
            headers = api.get(path).headers
            assert headers["x-content-type-options"] == "nosniff"
            assert headers["x-frame-options"] == "DENY"
            assert "strict-transport-security" not in headers
        assert api.get("/api/v1/me").headers["cache-control"] == "no-store"

    def test_online_the_list_of_addresses_is_hidden(self):
        """RENDER is read when the app starts, so this starts another one."""
        code = (
            "from fastapi.testclient import TestClient; from app.main import app; c = TestClient(app);"
            "print([c.get(p).status_code for p in ('/docs', '/redoc', '/openapi.json')],"
            "'strict-transport-security' in c.get('/api/v1/health').headers)"
        )
        done = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, capture_output=True,
                              text=True, env=os.environ | {"RENDER": "true"})
        assert done.stdout.strip() == "[404, 404, 404] True", done.stderr
