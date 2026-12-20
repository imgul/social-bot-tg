"""API tests: auth, stats, workflow, simulate → pipeline → approve → publish."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.db import init_db
from app.seed import seed


@pytest.fixture(scope="module")
def client():
    init_db()
    from app.db import SessionLocal
    db = SessionLocal()
    seed(db)
    db.close()

    from app.main import app
    with TestClient(app) as c:
        yield c


def _login(client: TestClient):
    r = client.post("/api/login", json={"password": "admin"})
    assert r.status_code == 200, r.text


def test_health(client):
    assert client.get("/api/health").json() == {"ok": True}


def test_requires_auth(client):
    assert client.get("/api/stats").status_code == 401


def test_bad_password(client):
    assert client.post("/api/login", json={"password": "wrong"}).status_code == 401


def test_login_and_stats(client):
    _login(client)
    s = client.get("/api/stats").json()
    assert s["total_posts"] > 0
    assert s["channels"] > 0
    assert "top_categories" in s


def test_header_token_auth(client):
    """SPA sends the login token as a Bearer header (cookies may be blocked
    in embedded previews). Header auth must work without any cookie."""
    r = client.post("/api/login", json={"password": "admin"})
    token = r.json()["token"]
    client.cookies.clear()  # ensure NO cookie — header auth alone must work
    r2 = client.get("/api/stats", headers={"Authorization": f"Bearer {token}"})
    assert r2.status_code == 200, r2.text
    # and me() must recognize it
    r3 = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})
    assert r3.json()["authorized"] is True
    # garbage token → 401
    r4 = client.get("/api/stats", headers={"Authorization": "Bearer bogus"})
    assert r4.status_code == 401
    # X-Session-Token header works too
    r5 = client.get("/api/me", headers={"X-Session-Token": token})
    assert r5.json()["authorized"] is True
    # restore cookie session for later tests
    _login(client)


def test_workflow_shape(client):
    _login(client)
    wf = client.get("/api/workflow").json()
    keys = [s["key"] for s in wf["stages"]]
    assert keys == ["filter", "categorize", "translate", "rewrite", "generate", "publish"]
    assert all(s["prompt"] is not None for s in wf["stages"] if s["key"] != "publish")


def test_workflow_update(client):
    _login(client)
    wf = client.get("/api/workflow").json()
    st = wf["stages"][0]
    r = client.put("/api/workflow", json={
        "stages": [{"id": st["id"], "enabled": True, "prompt": st["prompt"] + "\nTESTMARK"}],
        "settings": {"auto_approve": False, "target_language": "en"},
    })
    assert r.status_code == 200
    wf2 = client.get("/api/workflow").json()
    assert "TESTMARK" in wf2["stages"][0]["prompt"]
    # restore
    client.put("/api/workflow", json={
        "stages": [{"id": st["id"], "prompt": st["prompt"]}],
        "settings": wf["settings"],
    })


def test_posts_list_and_detail(client):
    _login(client)
    data = client.get("/api/posts").json()
    assert data["total"] > 0
    pid = data["items"][0]["id"]
    detail = client.get(f"/api/posts/{pid}").json()
    assert "raw_text" in detail
    assert "generated" in detail


def test_filtered_post_has_verdict(client):
    _login(client)
    data = client.get("/api/posts?status=filtered").json()
    assert data["total"] >= 1
    detail = client.get(f"/api/posts/{data['items'][0]['id']}").json()
    assert detail["filter_verdict"]["keep"] is False


def test_simulate_runs_pipeline(client):
    _login(client)
    r = client.post("/api/simulate", json={
        "channel": "Test Channel", "username": "test_channel",
        "text": "New AI model released: Llama-4 beats benchmarks on coding tasks. https://example.com/news",
    })
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    # pipeline runs as a background task — poll briefly
    import time
    for _ in range(40):
        detail = client.get(f"/api/posts/{pid}").json()
        if detail["status"] in ("ready", "approved", "filtered", "failed"):
            break
        time.sleep(0.1)
    assert detail["status"] == "ready", detail.get("error")
    assert detail["category"] in ("AI / LLM", "Other", "Open Source & GitHub")
    assert detail["generated"] and "x" in detail["generated"]


def test_simulate_promo_filtered(client):
    _login(client)
    r = client.post("/api/simulate", json={
        "channel": "Spam", "username": "spam_channel",
        "text": "BUY NOW 90% OFF!! Use code CHEAP, link in bio, limited offer ends tonight!",
    })
    pid = r.json()["id"]
    import time
    for _ in range(40):
        detail = client.get(f"/api/posts/{pid}").json()
        if detail["status"] not in ("new", "processing"):
            break
        time.sleep(0.1)
    assert detail["status"] == "filtered"


def test_approve_and_publish_dry_run(client):
    _login(client)
    # create a social account first (dry-run)
    r = client.post("/api/social-accounts", json={
        "platform": "x", "name": "demo", "enabled": True, "config": {},
    })
    assert r.status_code == 200
    acc_id = r.json()["id"]

    # simulate + approve a good post
    r = client.post("/api/simulate", json={
        "channel": "Tech", "username": "tech_channel",
        "text": "Rust 2.0 announced with new async runtime and zero-cost abstractions. https://example.com/rust",
    })
    pid = r.json()["id"]
    import time
    for _ in range(40):
        detail = client.get(f"/api/posts/{pid}").json()
        if detail["status"] in ("ready", "approved", "filtered", "failed"):
            break
        time.sleep(0.1)
    if detail["status"] == "ready":
        assert client.post(f"/api/posts/{pid}/approve").status_code == 200

    r = client.post(f"/api/posts/{pid}/publish")
    assert r.status_code == 200, r.text
    results = r.json()["results"]
    assert results and results[0]["platform"] == "x"
    assert results[0]["status"] == "sent"
    assert results[0].get("dry_run") is True

    detail = client.get(f"/api/posts/{pid}").json()
    assert detail["status"] == "published"
    assert detail["deliveries"]

    # cleanup account
    client.delete(f"/api/social-accounts/{acc_id}")


def test_channels_crud(client):
    _login(client)
    r = client.post("/api/channels", json={
        "chat_id": "-100999888777", "title": "My Channel", "username": "my_channel",
        "description": "test", "default_language": "en", "enabled": True,
    })
    assert r.status_code == 200
    cid = r.json()["id"]
    assert client.patch(f"/api/channels/{cid}", json={
        "chat_id": "-100999888777", "title": "Renamed", "username": "my_channel",
        "description": "test", "default_language": "en", "enabled": False,
    }).status_code == 200
    rows = client.get("/api/channels").json()
    assert any(c["id"] == cid and c["title"] == "Renamed" for c in rows)
    assert client.delete(f"/api/channels/{cid}").status_code == 200


def test_categories_crud(client):
    _login(client)
    rows = client.get("/api/categories").json()
    assert len(rows) >= 6
    r = client.post("/api/categories", json={"name": "Web3", "color": "#123456", "enabled": True})
    assert r.status_code == 200
    cid = r.json()["id"]
    assert client.delete(f"/api/categories/{cid}").status_code == 200


def test_social_account_masks_secrets(client):
    _login(client)
    r = client.post("/api/social-accounts", json={
        "platform": "linkedin", "name": "co", "enabled": True,
        "config": {"access_token": "super-secret-token-123", "author_urn": "urn:li:person:abc"},
    })
    acc_id = r.json()["id"]
    rows = client.get("/api/social-accounts").json()
    row = next(a for a in rows if a["id"] == acc_id)
    assert row["config"]["access_token"].startswith("supe") and "…" in row["config"]["access_token"]
    assert row["config"]["author_urn"] == "urn:li:person:abc"  # non-secret not masked
    # update with masked value must not wipe the real secret
    client.patch(f"/api/social-accounts/{acc_id}", json={
        "platform": "linkedin", "name": "co2", "enabled": True,
        "config": {"access_token": "supe…", "author_urn": "urn:li:person:abc"},
    })
    rows = client.get("/api/social-accounts").json()
    row = next(a for a in rows if a["id"] == acc_id)
    assert row["name"] == "co2"
    client.delete(f"/api/social-accounts/{acc_id}")
