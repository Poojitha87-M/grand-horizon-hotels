from datetime import date, timedelta

import httpx
import pytest

from app.agent.graph import ReceptionistAgentRunner
from app.core.config import get_settings
from app.db.session import get_db
from app.main import create_app


@pytest.fixture()
async def async_client(session_factory):
    app = create_app()

    def _override_db():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    app.state.agent_runner = ReceptionistAgentRunner(session_factory=session_factory)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


async def _admin_headers(async_client: httpx.AsyncClient):
    settings = get_settings()
    resp = await async_client.post(
        "/api/v1/auth/login",
        json={"email": settings.demo_admin_email, "password": settings.demo_admin_password},
    )
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


async def test_health_and_public_catalog(async_client):
    h = await async_client.get("/api/v1/health")
    assert h.status_code == 200
    assert h.json()["database"] == "connected"
    assert h.json()["is_demo_data"] is True

    rooms = await async_client.get("/api/v1/rooms")
    assert rooms.status_code == 200
    assert len(rooms.json()) == 4

    facilities = await async_client.get("/api/v1/facilities")
    assert facilities.status_code == 200
    assert len(facilities.json()) >= 4

    restaurants = await async_client.get("/api/v1/facilities/restaurants")
    assert restaurants.status_code == 200
    assert any("Marlowe" in r["name"] for r in restaurants.json())


async def test_availability_and_reservation_lifecycle(async_client):
    ci = (date.today() + timedelta(days=25)).isoformat()
    co = (date.today() + timedelta(days=27)).isoformat()

    avail = await async_client.get(f"/api/v1/rooms/availability?check_in={ci}&check_out={co}&guests=2")
    assert avail.status_code == 200
    assert avail.json()["nights"] == 2

    res = await async_client.post(
        "/api/v1/reservations",
        json={
            "room_slug": "horizon-ocean-suite",
            "guest_name": "Noah Brooks",
            "guest_email": "noah.brooks@example.com",
            "guest_phone": "+1 415 555 0199",
            "check_in": ci,
            "check_out": co,
            "num_guests": 2,
            "special_requests": "Quiet wing please",
        },
    )
    assert res.status_code == 201
    code = res.json()["confirmation_code"]
    res_id = res.json()["id"]

    lookup = await async_client.get(f"/api/v1/reservations/{code}?email=noah.brooks@example.com")
    assert lookup.status_code == 200
    assert lookup.json()["status"] == "pending_review"

    headers = await _admin_headers(async_client)
    patch = await async_client.patch(
        f"/api/v1/admin/reservations/{res_id}",
        headers=headers,
        json={"status": "confirmed"},
    )
    assert patch.status_code == 200
    assert patch.json()["status"] == "confirmed"


async def test_admin_auth_and_room_pricing_update(async_client):
    unauth = await async_client.get("/api/v1/admin/overview")
    assert unauth.status_code == 401

    settings = get_settings()
    bad_login = await async_client.post(
        "/api/v1/auth/login",
        json={"email": settings.demo_admin_email, "password": "WrongPassword123!"},
    )
    assert bad_login.status_code == 401
    assert bad_login.json()["error"]["code"] == "invalid_credentials"

    # Mixed-case / whitespace email should still match normalized admin account
    mixed_login = await async_client.post(
        "/api/v1/auth/login",
        json={"email": f"  {settings.demo_admin_email.upper()}  ", "password": settings.demo_admin_password},
    )
    assert mixed_login.status_code == 200
    assert mixed_login.json()["admin"]["email"] == settings.demo_admin_email.strip().lower()

    headers = await _admin_headers(async_client)
    overview = await async_client.get("/api/v1/admin/overview", headers=headers)
    assert overview.status_code == 200
    assert overview.json()["room_types"] == 4

    rooms = (await async_client.get("/api/v1/admin/rooms", headers=headers)).json()
    courtyard = next(r for r in rooms if r["slug"] == "courtyard-king-suite")

    # Rejects below-minimum INR nightly rate (under ₹1,000)
    too_low = await async_client.patch(
        f"/api/v1/admin/rooms/{courtyard['id']}",
        headers=headers,
        json={"base_rate_cents": 50000},
    )
    assert too_low.status_code == 422

    # Updates cleanly to ₹21,000/night (2100000 paise)
    upd = await async_client.patch(
        f"/api/v1/admin/rooms/{courtyard['id']}",
        headers=headers,
        json={"base_rate_cents": 2100000},
    )
    assert upd.status_code == 200
    assert upd.json()["base_rate_inr"] == 21000.0

    public_room = (await async_client.get("/api/v1/rooms/courtyard-king-suite")).json()
    assert public_room["base_rate_inr"] == 21000.0

    # Supports luxury penthouse rates above ₹1,00,000/night
    penthouse = next(r for r in rooms if r["slug"] == "cliffside-penthouse")
    upd_ph = await async_client.patch(
        f"/api/v1/admin/rooms/{penthouse['id']}",
        headers=headers,
        json={"base_rate_cents": 13500000},
    )
    assert upd_ph.status_code == 200
    assert upd_ph.json()["base_rate_inr"] == 135000.0


async def test_service_and_escalation_admin_workflow(async_client):
    sr = await async_client.post(
        "/api/v1/services",
        json={
            "room_number": "302",
            "guest_name": "Alexia Moore",
            "category": "housekeeping",
            "details": "Fresh towels and evening turndown at 7 PM.",
            "priority": "normal",
        },
    )
    assert sr.status_code == 201
    sr_id = sr.json()["id"]

    esc = await async_client.post(
        "/api/v1/services/escalations",
        json={
            "guest_name": "Daniel Park",
            "guest_contact": "+1 415 555 0133",
            "reason": "Corporate board retreat",
            "summary": "Requests 12 suites and Harbor Study booking.",
        },
    )
    assert esc.status_code == 201
    esc_id = esc.json()["id"]

    headers = await _admin_headers(async_client)
    upd_sr = await async_client.patch(
        f"/api/v1/admin/services/{sr_id}",
        headers=headers,
        json={"status": "in_progress"},
    )
    assert upd_sr.status_code == 200
    assert upd_sr.json()["status"] == "in_progress"

    upd_esc = await async_client.patch(
        f"/api/v1/admin/escalations/{esc_id}",
        headers=headers,
        json={"status": "assigned", "assigned_to": "Claire Bennett"},
    )
    assert upd_esc.status_code == 200
    assert upd_esc.json()["status"] == "assigned"


async def test_chat_reports_missing_provider_key_honestly(async_client):
    status_resp = await async_client.get("/api/v1/chat/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["provider_configured"] is False

    chat = await async_client.post(
        "/api/v1/chat",
        json={
            "conversation_id": "test-no-key-001",
            "message": "What rooms are available?",
            "input_mode": "text",
        },
    )
    assert chat.status_code == 503
    assert chat.json()["error"]["code"] == "provider_not_configured"


def test_sync_demo_admin_on_startup_updates_hash_only_when_enabled(session_factory, monkeypatch):
    from app.core.security import verify_password
    from app.db.models import AdminUser
    from app.db.seed import seed_database

    settings = get_settings()
    admin_email = settings.demo_admin_email.strip().lower()
    original_pw = settings.demo_admin_password
    new_pw = "RotatedAdminPass#2026!"

    # Default (sync disabled): existing password hash is preserved
    monkeypatch.setattr(settings, "demo_admin_password", new_pw)
    monkeypatch.setattr(settings, "sync_demo_admin_on_startup", False)
    db = session_factory()
    try:
        seed_database(db)
        admin = db.query(AdminUser).filter(AdminUser.email == admin_email).one()
        assert verify_password(original_pw, admin.hashed_password)
        assert not verify_password(new_pw, admin.hashed_password)

        # Opt-in sync enabled: updates hash cleanly to configured password
        monkeypatch.setattr(settings, "sync_demo_admin_on_startup", True)
        seed_database(db)
        db.refresh(admin)
        assert verify_password(new_pw, admin.hashed_password)
        assert not verify_password(original_pw, admin.hashed_password)
    finally:
        db.close()
