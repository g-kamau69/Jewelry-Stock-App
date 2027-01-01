from settings import database_url

ONLINE = "postgresql://shop:secret@db.example.com/jewelry?sslmode=require"


def test_one_long_address_wins(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", ONLINE)
    url = database_url()
    assert url.drivername == "postgresql+psycopg"
    assert (url.host, url.database, url.query["sslmode"]) == ("db.example.com", "jewelry", "require")
    assert database_url("other").database == "other"


def test_without_it_the_parts_are_used(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("POSTGRES_HOST", "here")
    assert database_url().host == "here"
