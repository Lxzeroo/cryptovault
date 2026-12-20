from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from app import database, main
from app.database import SessionLocal, Share, VaultFile, utcnow


@pytest.fixture
def client(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'isolated.db'}")
    monkeypatch.setattr(database, "engine", engine)
    original = SessionLocal.kw["bind"]
    SessionLocal.configure(bind=engine)
    main.windows.clear()
    try:
        with TestClient(main.app) as api:
            yield api
    finally:
        SessionLocal.configure(bind=original)
        engine.dispose()


READ, BURN = "a" * 64, "b" * 64


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def payload(**changes):
    return dict({
        "ciphertext": b64encode(b"x" * 32).decode(),
        "iv": b64encode(b"i" * 12).decode(),
        "wrapped_key": b64encode(b"k" * 256).decode(),
        "read_hash": main.digest(READ),
        "expiry_hours": 1,
    }, **changes)


def upload(client, **changes):
    response = client.post("/api/upload", json=payload(**changes))
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    data = response.json()
    assert data["expires_at"].endswith("Z")
    return "/api/file/" + data["share_id"], data["revoke_token"]


def test_permissions(client):
    path, revoke = upload(client)
    assert client.get(path).status_code == 401
    assert client.get(path, headers=auth(revoke)).status_code == 404
    assert client.delete(path).status_code == 401
    assert client.delete(path, headers=auth(READ)).status_code == 404
    assert client.post(path + "/confirm", headers=auth(READ)).status_code == 404
    result = client.get(path, headers=auth(READ))
    assert set(result.json()) == {"version", "iv", "wrapped_key", "ciphertext", "burn"}
    with SessionLocal() as db:
        record = db.get(Share, path.split("/")[-1])
        assert record.revoke_hash == main.digest(revoke)
        assert record.read_hash == main.digest(READ)
    assert client.delete(path, headers=auth(revoke)).status_code == 204
    assert client.get(path, headers=auth(READ)).status_code == 404


def test_only_one_confirm_after_decryption(client):
    path, revoke = upload(client, burn_hash=main.digest(BURN))
    assert client.post(path + "/confirm", headers=auth(READ)).status_code == 404
    assert client.get(path, headers=auth(READ)).json()["burn"]
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda _: client.post(path + "/confirm", headers=auth(BURN)), range(2)))
    assert sorted(r.status_code for r in results) == [204, 404]
    assert client.get(path, headers=auth(READ)).status_code == 404


def test_expiry_and_cleanup(client):
    path, _ = upload(client, burn_hash=main.digest(BURN))
    share_id = path.split("/")[-1]
    with SessionLocal.begin() as db:
        db.get(Share, share_id).expires_at = utcnow() - timedelta(seconds=1)
    assert client.get(path, headers=auth(READ)).status_code == 404
    assert client.post(path + "/confirm", headers=auth(BURN)).status_code == 404
    database.prune()
    with SessionLocal() as db:
        assert db.get(Share, share_id) is None


def test_old_links_still_open(client):
    old_id = "Z" * 16
    with SessionLocal.begin() as db:
        db.add(VaultFile(id=old_id, filename="old", sha256_hash="0" * 64,
                         ciphertext="old", wrapped_key="old", iv="old", burn_after_download=True))
    path = "/api/file/" + old_id
    assert client.get(path).json()["version"] == 1
    assert client.delete(path).status_code == 401
    assert client.post(path + "/confirm").status_code == 204
    assert client.get(path).status_code == 404


@pytest.mark.parametrize("changes", [
    {"expiry_hours": None}, {"expiry_hours": 169}, {"expiry_hours": 0},
    {"expiry_hours": True}, {"iv": "?"}, {"ciphertext": "abcd"},
    {"wrapped_key": "abcd"}, {"filename": "private.txt"}, {"read_hash": "x"},
])
def test_invalid_upload(client, changes):
    response = client.post("/api/upload", json=payload(**changes))
    assert response.status_code == 422
    assert "private.txt" not in response.text


def test_stream_size_and_limits(client, monkeypatch):
    monkeypatch.setattr(main, "MAX_SHARES", 1)
    upload(client)
    assert client.post("/api/upload", json=payload()).status_code == 503
    monkeypatch.setattr(main, "MAX_BODY", 10)
    assert client.post("/api/upload", json=payload()).status_code == 413
    headers = {"Content-Type": "application/json"}
    chunks = iter([b"a" * 6, b"b" * 6])
    assert client.post("/api/upload", headers=headers, content=chunks).status_code == 413
    for _ in range(6):
        assert client.post("/api/upload", content=b"x").status_code == 415
    assert client.post("/api/upload", json=payload()).status_code == 429
