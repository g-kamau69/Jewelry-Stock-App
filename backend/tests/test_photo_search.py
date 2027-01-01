"""Finding a piece by its photo, with the small "colours" model."""
import hashlib
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import BytesIO
from threading import Thread
from uuid import uuid4

import psycopg
import pytest

pytest.importorskip("PIL", reason="needs requirements-ai.txt")
from PIL import Image
from sqlalchemy import select

from app import ai
from app.ai.models import BadPhoto, Colours, fetch, open_photo
from app.models import Job, PhotoEmbedding, Suggestion
from app.schemas import now
from app.services import jobs, photo_search, storage
from app.worker import work_once

GOLD, BLUE, RED = (200, 160, 40), (30, 60, 190), (190, 20, 30)


def jpeg(colour, size=(64, 48), piece=(10, 10, 30, 30)):
    picture = Image.new("RGB", size, (240, 240, 240))
    picture.paste(colour, piece)
    file = BytesIO()
    picture.save(file, "JPEG")
    return file.getvalue()


@pytest.fixture
def bucket(monkeypatch):
    """Photos in memory, and AI turned on."""
    photos = {}
    monkeypatch.setenv("AI_MODEL", "colours")
    monkeypatch.setattr(storage, "read", photos.__getitem__)
    monkeypatch.setattr(storage, "upload_link", lambda key, size: "https://up.example")
    monkeypatch.setattr(storage, "view_link", lambda key: "https://see.example")
    return photos


class Shopper:
    """Adds pieces and searches, and does the worker's part in between."""

    def __init__(self, session, bucket):
        self.session, self.bucket, self.model = session, bucket, Colours()

    def work(self):
        done = 0
        while work_once(self.session, self.model):
            done += 1
        return done

    def piece(self, person, *colours):
        product = person.product()["id"]
        for colour in colours:
            self.photo(person, product, jpeg(colour))
        return product

    def photo(self, person, product, data):
        body = {"product_id": product, "bytes": 1, "thumb_bytes": 1}
        photo = person.post("/photos/upload-url", body)["photo"]["id"]
        self.bucket[f"shops/{person.shop_id}/{product}/{photo}_thumb.jpg"] = data
        person.post(f"/photos/{photo}/confirm")
        return photo

    def send(self, person, data, search=None, expect=200):
        search = search or uuid4()
        answer = person.api.put(
            f"/api/v1/photo-searches/{search}", content=data,
            headers=person.headers | {"Content-Type": "application/octet-stream"},
        )
        assert answer.status_code == expect, answer.text
        return answer.json()

    def find(self, person, data):
        self.work()  # searches go first, so the saved photos must be done
        search = self.send(person, data)["id"]
        self.work()
        found = person.get(f"/photo-searches/{search}")
        assert found["status"] == "ready"
        return [match["product_id"] for match in found["matches"]]


@pytest.fixture
def shop(session, bucket):
    return Shopper(session, bucket)


class TestFinding:
    def test_the_same_piece_comes_first(self, owner, staff, shop):
        gold, blue = shop.piece(owner, GOLD), shop.piece(owner, BLUE)
        darker = tuple(part // 2 for part in GOLD)
        assert shop.find(staff, jpeg(darker)) == [gold, blue]
        assert shop.find(staff, jpeg(BLUE)) == [blue, gold]

    def test_a_piece_with_more_photos_is_shown_once(self, owner, shop):
        both, red = shop.piece(owner, GOLD, BLUE), shop.piece(owner, RED)
        assert shop.find(owner, jpeg(BLUE)) == [both, red]

    def test_never_more_than_five(self, owner, shop):
        for _ in range(7):
            shop.piece(owner, GOLD)
        assert len(shop.find(owner, jpeg(GOLD))) == 5

    def test_removed_photos_and_archived_pieces_are_left_out(self, owner, shop):
        gold, blue = shop.piece(owner, GOLD), shop.piece(owner, BLUE)
        owner.patch(f"/products/{gold}", {"status": "archived"})
        assert shop.find(owner, jpeg(GOLD)) == [blue]
        [photo] = owner.get(f"/products/{blue}")["photos"]
        owner.call("DELETE", f"/photos/{photo['id']}")
        assert shop.find(owner, jpeg(GOLD)) == []

    def test_shops_never_see_each_other(self, owner, other_owner, shop):
        """The same photo in two shops stays apart."""
        mine, theirs = shop.piece(owner, GOLD), shop.piece(other_owner, GOLD)
        assert shop.find(owner, jpeg(GOLD)) == [mine]
        assert shop.find(other_owner, jpeg(GOLD)) == [theirs]
        search = shop.send(owner, jpeg(GOLD))["id"]
        other_owner.get(f"/photo-searches/{search}", expect=404)
        other_owner.post(f"/photo-searches/{search}/answer", {}, expect=404)
        shop.send(other_owner, jpeg(GOLD), search, expect=409)
        owner.post(
            f"/photo-searches/{search}/answer", {"product_id": theirs}, expect=404
        )

    def test_numbers_of_another_model_are_not_compared(self, owner, shop):
        shop.piece(owner, GOLD)
        shop.work()
        shop.model.name = "newer"
        assert shop.find(owner, jpeg(GOLD)) == []
        photo_search.queue_missing(shop.session, "newer")
        assert len(shop.find(owner, jpeg(GOLD))) == 1

    def test_a_search_changes_nothing_else(self, owner, shop):
        product = owner.product({"opening_count": 2})
        shop.photo(owner, product["id"], jpeg(GOLD))
        since = owner.get("/sync/pull")["next_since"]
        shop.find(owner, jpeg(GOLD))
        assert owner.get("/sync/pull")["next_since"] == since
        assert owner.look(product["variants"][0]["id"])[0] == 2


class TestSending:
    def test_sent_twice_is_one_search(self, owner, shop):
        search = shop.send(owner, jpeg(GOLD))["id"]
        assert shop.send(owner, jpeg(GOLD), search)["status"] == "waiting"
        assert shop.work() == 1
        assert shop.send(owner, jpeg(GOLD), search)["status"] == "ready"
        assert shop.work() == 0

    def test_only_small_jpegs(self, owner, shop):
        shop.send(owner, b"\x89PNG", expect=422)
        shop.send(owner, b"\xff\xd8" + b"0" * 200_000, expect=413)

    def test_turned_off(self, owner, shop, monkeypatch):
        assert owner.get("/sync/pull")["photo_search"] is True
        monkeypatch.setenv("AI_MODEL", "")
        assert owner.get("/sync/pull")["photo_search"] is False
        shop.send(owner, jpeg(GOLD), expect=503)
        shop.piece(owner, GOLD)  # saving a photo works as before
        assert shop.work() == 0
        monkeypatch.setenv("AI_MODEL", "colours")
        photo_search.queue_missing(shop.session, "colours")
        photo_search.queue_missing(shop.session, "colours")
        assert shop.work() == 1

    def test_the_answer_is_kept_and_the_photo_is_not(self, owner, shop):
        gold = shop.piece(owner, GOLD)
        shop.work()
        search = shop.send(owner, jpeg(GOLD))["id"]
        shop.work()
        row = shop.session.get(Suggestion, search)
        assert (row.photo, row.model, row.said[0]["product_id"]) == (None, "colours", gold)
        owner.post(f"/photo-searches/{search}/answer", {"product_id": gold})
        assert (row.answer, str(row.product_id)) == ("picked", gold)
        owner.post(f"/photo-searches/{search}/answer", {})
        assert (row.answer, row.product_id) == ("none", None)


class TestWorker:
    def test_a_broken_photo_fails_at_once(self, owner, shop):
        search = shop.send(owner, b"\xff\xd8 not really")["id"]
        assert shop.work() == 1
        assert owner.get(f"/photo-searches/{search}")["status"] == "failed"
        assert shop.session.get(Suggestion, search).photo is None

    def test_a_missing_file_is_tried_three_times(self, owner, shop):
        shop.piece(owner, GOLD)
        shop.bucket.clear()
        for tries in (1, 2, 3):
            assert shop.work() == 1
            job = shop.session.scalars(select(Job)).one()
            assert (job.tries, job.status) == (tries, "failed" if tries == 3 else "waiting")
            job.run_after = now() - timedelta(hours=1)
            shop.session.commit()
        assert shop.work() == 0
        assert shop.session.scalars(select(PhotoEmbedding)).all() == []

    def test_a_job_the_worker_dropped_is_taken_again(self, owner, shop):
        shop.piece(owner, GOLD)
        job = jobs.claim(shop.session)
        assert shop.work() == 0
        job.run_after = now() - timedelta(seconds=1)
        shop.session.commit()
        assert shop.work() == 1

    def test_searches_go_before_saved_photos(self, owner, shop):
        shop.piece(owner, GOLD)
        shop.send(owner, jpeg(GOLD))
        assert jobs.claim(shop.session).kind == "find_by_photo"

    def test_an_old_search_is_dropped(self, owner, shop):
        search = shop.send(owner, jpeg(GOLD))["id"]
        shop.session.get(Suggestion, search).created_at = now() - timedelta(hours=1)
        shop.session.commit()
        shop.work()
        assert owner.get(f"/photo-searches/{search}")["status"] == "failed"


class TestModels:
    def test_numbers_are_one_long(self):
        numbers = Colours().embed(jpeg(GOLD))
        assert sum(part * part for part in numbers) == pytest.approx(1)

    def test_only_photos_of_a_normal_size(self):
        for data in (b"", b"\xff\xd8", jpeg(GOLD, size=(4000, 4000))):
            with pytest.raises(BadPhoto):
                open_photo(data)

    def test_a_wrong_download_is_refused(self, tmp_path, monkeypatch):
        monkeypatch.setenv("AI_MODEL_DIR", str(tmp_path / "models"))
        file = tmp_path / "file"
        file.write_bytes(b"something else")
        with pytest.raises(RuntimeError):
            fetch(file.as_uri(), "model.onnx", "0" * 64)
        assert list((tmp_path / "models").iterdir()) == []

    def test_a_broken_download_carries_on(self, tmp_path, monkeypatch):
        monkeypatch.setenv("AI_MODEL_DIR", str(tmp_path))
        data = bytes(range(256)) * 10
        asked = []

        class Files(BaseHTTPRequestHandler):
            def do_GET(self):
                asked.append(self.headers["Range"])
                self.send_response(206)
                self.end_headers()
                self.wfile.write(data[int(asked[-1][6:-1]) :])

            def log_message(self, *args):
                pass

        (tmp_path / "model.part").write_bytes(data[:1000])
        server = HTTPServer(("127.0.0.1", 0), Files)
        Thread(target=server.handle_request, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/"
        path = fetch(url, "model.onnx", hashlib.sha256(data).hexdigest())
        server.server_close()
        assert (path.read_bytes(), asked) == (data, ["bytes=1000-"])

    def test_an_unknown_name_is_explained(self, monkeypatch):
        monkeypatch.setenv("AI_MODEL", "nothing")
        with pytest.raises(SystemExit, match="siglip2-base"):
            ai.load()


def test_the_database_keeps_photo_numbers_in_their_shop(db, owner, other_owner, shop):
    """Even if the code made a mistake, the database would say no."""
    shop.piece(owner, GOLD)
    shop.work()
    row = shop.session.scalars(select(PhotoEmbedding)).one()
    connection = shop.session.connection().connection.driver_connection
    with pytest.raises(psycopg.errors.ForeignKeyViolation), connection.transaction():
        connection.execute(
            "UPDATE photo_embeddings SET shop_id = %s WHERE photo_id = %s",
            (other_owner.shop_id, row.photo_id),
        )
