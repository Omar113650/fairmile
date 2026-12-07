"""Sign-up, sign-in, roles and per-user data."""
import uuid

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
PASSWORD = "test-pass-1"  # throwaway value for the temporary test database only


def signup(name="Test User"):
    email = f"{uuid.uuid4().hex[:10]}@example.test"
    r = client.post("/api/auth/register", json={"email": email, "name": name, "password": PASSWORD})
    assert r.status_code == 201, r.text
    body = r.json()
    return email, {"Authorization": f"Bearer {body['token']}"}, body["user"]


# The first account on a fresh database becomes the admin.
ADMIN_EMAIL, ADMIN, ADMIN_USER = signup("First Admin")


def test_first_account_is_admin_and_next_is_user():
    assert ADMIN_USER["role"] == "admin"
    _, _, user = signup()
    assert user["role"] == "user"


def test_register_rejects_weak_password_and_duplicate_email():
    r = client.post("/api/auth/register", json={"email": "weak@example.test", "name": "Weak", "password": "short"})
    assert r.status_code == 422
    r = client.post("/api/auth/register", json={"email": ADMIN_EMAIL.upper(), "name": "Dup", "password": PASSWORD})
    assert r.status_code == 409


def test_login_and_me():
    email, _, _ = signup()
    r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200
    me = client.get("/api/auth/me", headers={"Authorization": "Bearer " + r.json()["token"]})
    assert me.json()["email"] == email
    assert client.post("/api/auth/login", json={"email": email, "password": "wrong-pass-1"}).status_code == 401


def test_bad_or_missing_token():
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer nonsense.token.here"}).status_code == 401


def test_too_many_wrong_passwords_are_throttled():
    email, _, _ = signup()
    codes = [client.post("/api/auth/login", json={"email": email, "password": "wrong-pass-1"}).status_code for _ in range(6)]
    assert codes[:5] == [401] * 5 and codes[5] == 429


def test_password_change_signs_out_old_tokens():
    _, headers, _ = signup()
    r = client.post("/api/auth/password", json={"current": PASSWORD, "new": "test-pass-2"}, headers=headers)
    assert r.status_code == 200
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    fresh = {"Authorization": "Bearer " + r.json()["token"]}
    assert client.get("/api/auth/me", headers=fresh).status_code == 200


def test_saved_cars_are_private():
    _, alice, _ = signup("Alice")
    _, bob, _ = signup("Bob")
    car_id = client.get("/api/cars?size=1").json()["items"][0]["id"]
    assert client.put(f"/api/me/saved/{car_id}", headers=alice).status_code == 204
    assert [c["id"] for c in client.get("/api/me/saved", headers=alice).json()] == [car_id]
    assert client.get("/api/me/saved", headers=bob).json() == []
    assert client.put("/api/me/saved/1", headers=alice).status_code == 404
    assert client.delete(f"/api/me/saved/{car_id}", headers=alice).status_code == 204
    assert client.get("/api/me/saved/ids", headers=alice).json() == []


def test_valuations_are_recorded_for_signed_in_users():
    from test_api import ELANTRA
    _, headers, _ = signup()
    assert "valuation_id" not in client.post("/api/predict", json=ELANTRA).json()
    vid = client.post("/api/predict", json=ELANTRA, headers=headers).json()["valuation_id"]
    history = client.get("/api/me/valuations", headers=headers).json()
    assert history[0]["id"] == vid and history[0]["car"]["model"] == "Elantra"
    assert client.delete(f"/api/me/valuations/{vid}", headers=headers).status_code == 204


def test_admin_routes_need_admin_role():
    _, user, me = signup()
    assert client.get("/api/admin/users", headers=user).status_code == 403
    assert client.get("/api/admin/users").status_code == 401
    users = client.get("/api/admin/users", headers=ADMIN).json()
    assert any(u["id"] == me["id"] for u in users)
    assert client.get("/api/admin/overview", headers=ADMIN).json()["users"] >= 2


def test_admin_can_disable_promote_and_delete():
    email, user, me = signup()
    r = client.patch(f"/api/admin/users/{me['id']}", json={"active": False}, headers=ADMIN)
    assert r.status_code == 200 and r.json()["active"] is False
    assert client.get("/api/auth/me", headers=user).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": PASSWORD}).status_code == 403
    assert client.patch(f"/api/admin/users/{me['id']}", json={"role": "admin", "active": True}, headers=ADMIN).json()["role"] == "admin"
    assert client.delete(f"/api/admin/users/{me['id']}", headers=ADMIN).status_code == 200


def test_last_admin_is_protected():
    for u in client.get("/api/admin/users", headers=ADMIN).json():
        if u["role"] == "admin" and u["email"] != ADMIN_EMAIL:
            client.patch(f"/api/admin/users/{u['id']}", json={"role": "user"}, headers=ADMIN)
    me = client.get("/api/auth/me", headers=ADMIN).json()
    assert client.patch(f"/api/admin/users/{me['id']}", json={"role": "user"}, headers=ADMIN).status_code == 400
    assert client.delete(f"/api/admin/users/{me['id']}", headers=ADMIN).status_code == 400
