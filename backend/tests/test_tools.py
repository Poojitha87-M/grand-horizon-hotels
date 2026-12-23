from datetime import date, timedelta
import json

from app.tools.hotel_tools import build_hotel_tools


def _tool_map(session_factory, conversation_id="test-tools"):
    return {t.name: t for t in build_hotel_tools(session_factory, conversation_id=conversation_id)}


def test_check_room_availability_and_pricing(session_factory):
    tools = _tool_map(session_factory)
    ci = (date.today() + timedelta(days=14)).isoformat()
    co = (date.today() + timedelta(days=16)).isoformat()

    avail_raw = tools["check_room_availability"].invoke({"check_in": ci, "check_out": co, "guests": 2})
    avail = json.loads(avail_raw)
    assert avail["nights"] == 2
    assert len(avail["rooms"]) >= 3
    assert any(r["slug"] == "horizon-ocean-suite" and r["available"] for r in avail["rooms"])

    pricing_raw = tools["get_room_pricing"].invoke(
        {"room_type": "horizon-ocean-suite", "check_in": ci, "check_out": co}
    )
    pricing = json.loads(pricing_raw)
    assert pricing["currency"] == "INR"
    assert pricing["quote"]["nights"] == 2
    assert pricing["quote"]["total_inr"] > pricing["quote"]["subtotal_inr"]
    assert pricing["quote"]["formatted_total"].startswith("₹")
    assert "$" not in pricing_raw
    assert "USD" not in pricing_raw


def test_get_room_details_facilities_and_restaurants(session_factory):
    tools = _tool_map(session_factory)

    details = json.loads(tools["get_room_details"].invoke({"room_type": "courtyard"}))
    assert details["slug"] == "courtyard-king-suite"
    assert details["max_guests"] == 2

    facilities = json.loads(tools["get_hotel_facilities"].invoke({"category": "wellness"}))
    assert len(facilities["facilities"]) >= 1

    dining = json.loads(tools["get_restaurant_information"].invoke({"query": "Marlowe"}))
    assert dining["restaurants"][0]["name"] == "The Marlowe Dining Room"
    assert "AM" in dining["restaurants"][0]["breakfast_hours"]


def test_create_reservation_and_lookup_status(session_factory):
    tools = _tool_map(session_factory)
    ci = (date.today() + timedelta(days=20)).isoformat()
    co = (date.today() + timedelta(days=22)).isoformat()

    created = json.loads(
        tools["create_reservation_request"].invoke(
            {
                "room_slug": "courtyard-king-suite",
                "guest_name": "Elena Rostova",
                "guest_email": "elena.rostova@example.com",
                "check_in": ci,
                "check_out": co,
                "num_guests": 2,
                "special_requests": "Late arrival around 8 PM",
            }
        )
    )
    assert created["confirmation_code"].startswith("GH-")
    assert created["status"] == "pending_review"

    status = json.loads(
        tools["get_reservation_status"].invoke(
            {"confirmation_code": created["confirmation_code"], "guest_email": "elena.rostova@example.com"}
        )
    )
    assert status["confirmation_code"] == created["confirmation_code"]
    assert status["room_slug"] == "courtyard-king-suite"


def test_service_request_and_human_escalation_tools(session_factory):
    tools = _tool_map(session_factory)

    sr = json.loads(
        tools["create_guest_service_request"].invoke(
            {
                "room_number": "305",
                "guest_name": "Liam Chen",
                "category": "room_service",
                "details": "Pot of Earl Grey tea and two scones at 4 PM",
                "priority": "normal",
            }
        )
    )
    assert sr["ticket_code"].startswith("SR-")
    assert sr["status"] == "open"

    esc = json.loads(
        tools["request_human_assistance"].invoke(
            {
                "reason": "Corporate retreat booking",
                "summary": "Needs 10 suites and boardroom for 3 days",
                "guest_name": "Maya Patel",
                "guest_contact": "maya@example.com",
            }
        )
    )
    assert esc["escalation_code"].startswith("ESC-")
    assert esc["status"] == "open"


def test_reservation_rejects_past_dates(session_factory):
    tools = _tool_map(session_factory)
    ci = (date.today() - timedelta(days=2)).isoformat()
    co = (date.today() + timedelta(days=1)).isoformat()
    res = json.loads(
        tools["create_reservation_request"].invoke(
            {
                "room_slug": "courtyard-king-suite",
                "guest_name": "Test Guest",
                "guest_email": "test@example.com",
                "check_in": ci,
                "check_out": co,
                "num_guests": 2,
            }
        )
    )
    assert "error" in res
