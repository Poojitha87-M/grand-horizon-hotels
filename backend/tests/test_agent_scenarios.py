"""Covers all 10 required recruiter testing scenarios through the REAL compiled
LangGraph StateGraph and REAL SQLite database tools."""

from datetime import date, timedelta
import json

import pytest
from langchain_core.messages import AIMessage, ToolMessage

from app.agent.graph import ReceptionistAgentRunner
from app.core.exceptions import ProviderRateLimitError, ProviderUnavailableError
from app.db.models import EscalationTicket, GuestServiceRequest, Reservation
from tests.conftest import ScriptedToolChatModel


def _dates(start_offset: int, nights: int) -> tuple[str, str]:
    ci = date.today() + timedelta(days=start_offset)
    co = ci + timedelta(days=nights)
    return ci.isoformat(), co.isoformat()


def test_scenario_01_available_rooms(session_factory):
    ci, co = _dates(10, 2)
    llm = ScriptedToolChatModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_1",
                        "name": "check_room_availability",
                        "args": {"check_in": ci, "check_out": co, "guests": 2},
                    }
                ],
            ),
            lambda msgs: AIMessage(
                content=f"I checked our ledger: {len(json.loads([m.content for m in msgs if isinstance(m, ToolMessage)][-1])['rooms'])} room types are available from {ci} to {co}."
            ),
        ]
    )
    runner = ReceptionistAgentRunner(session_factory, llm=llm)
    res = runner.invoke_turn(conversation_id="sc-01", message=f"What rooms are available from {ci} to {co} for 2 guests?")
    assert "execute_tools" in res["nodes_visited"]
    assert res["tool_calls"][0]["tool_name"] == "check_room_availability"
    assert res["tool_calls"][0]["status"] == "ok"
    assert "room types are available" in res["reply"]


def test_scenario_02_room_pricing(session_factory):
    ci, co = _dates(12, 3)
    llm = ScriptedToolChatModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_2",
                        "name": "get_room_pricing",
                        "args": {"room_type": "horizon-ocean-suite", "check_in": ci, "check_out": co},
                    }
                ],
            ),
            lambda msgs: AIMessage(
                content=f"The Horizon Ocean Suite total for 3 nights including taxes is {json.loads([m.content for m in msgs if isinstance(m, ToolMessage)][-1])['quote']['formatted_total']}."
            ),
        ]
    )
    runner = ReceptionistAgentRunner(session_factory, llm=llm)
    res = runner.invoke_turn(conversation_id="sc-02", message="How much is the Horizon Ocean Suite for 3 nights?")
    assert res["tool_calls"][0]["tool_name"] == "get_room_pricing"
    assert "₹95,760" in res["reply"]
    assert "95,760 rupees" in res["spoken_reply"]
    assert "$" not in res["reply"]
    assert "USD" not in res["reply"]


def test_scenario_03_reservation_with_confirmation_gate(session_factory):
    ci, co = _dates(15, 2)
    llm = ScriptedToolChatModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_3",
                        "name": "create_reservation_request",
                        "args": {
                            "room_slug": "courtyard-king-suite",
                            "guest_name": "Clara Jensen",
                            "guest_email": "clara.jensen@example.com",
                            "check_in": ci,
                            "check_out": co,
                            "num_guests": 2,
                        },
                    }
                ],
            ),
        ]
    )
    runner = ReceptionistAgentRunner(session_factory, llm=llm)

    # Turn 1: MUST pause at confirmation gate and NOT write to DB yet
    turn1 = runner.invoke_turn(conversation_id="sc-03", message="Please book the Courtyard King Suite for Clara Jensen.")
    assert turn1["status"] == "awaiting_confirmation"
    assert "stage_reservation_confirmation" in turn1["nodes_visited"]
    assert turn1["pending_action"]["guest_name"] == "Clara Jensen"
    assert "₹42,180" in turn1["reply"]
    assert "42,180 rupees" in turn1["spoken_reply"]
    assert turn1["pending_action"]["estimated_total_inr"] == 42180.0
    assert "$" not in turn1["reply"]

    db = session_factory()
    assert db.query(Reservation).filter(Reservation.guest.has(email="clara.jensen@example.com")).count() == 0
    db.close()

    # Turn 2: Guest explicitly confirms -> executes tool against DB without extra LLM call
    turn2 = runner.invoke_turn(conversation_id="sc-03", message="Yes, please confirm this reservation request.")
    assert "execute_confirmed_reservation" in turn2["nodes_visited"]
    assert turn2["status"] == "completed"
    assert turn2["pending_action"] is None
    assert "GH-" in turn2["reply"]
    assert "₹42,180" in turn2["reply"]
    assert "42,180 rupees" in turn2["spoken_reply"]
    assert "$" not in turn2["reply"]

    db = session_factory()
    assert db.query(Reservation).filter(Reservation.guest.has(email="clara.jensen@example.com")).count() == 1
    db.close()


def test_scenario_04_guest_changes_check_in_date(session_factory):
    ci1, co1 = _dates(15, 2)
    ci2, co2 = _dates(22, 2)
    llm = ScriptedToolChatModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_4a",
                        "name": "create_reservation_request",
                        "args": {
                            "room_slug": "courtyard-king-suite",
                            "guest_name": "Samira Rao",
                            "guest_email": "samira.rao@example.com",
                            "check_in": ci1,
                            "check_out": co1,
                            "num_guests": 2,
                        },
                    }
                ],
            ),
            # After guest changes check-in date, agent re-checks new dates!
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_4b",
                        "name": "check_room_availability",
                        "args": {"check_in": ci2, "check_out": co2, "guests": 2, "room_type": "courtyard-king-suite"},
                    }
                ],
            ),
            AIMessage(content=f"I re-checked availability for the updated dates {ci2} to {co2}, and the Courtyard King Suite is available."),
        ]
    )
    runner = ReceptionistAgentRunner(session_factory, llm=llm)
    t1 = runner.invoke_turn(conversation_id="sc-04", message="Book Courtyard King Suite for Samira Rao.")
    assert t1["status"] == "awaiting_confirmation"

    t2 = runner.invoke_turn(conversation_id="sc-04", message=f"Actually change check-in date to {ci2} instead.")
    assert "agent" in t2["nodes_visited"]
    assert "execute_tools" in t2["nodes_visited"]
    assert t2["pending_action"] is None
    assert ci2 in t2["reply"]

    # Ensure stale booking was NOT written
    db = session_factory()
    assert db.query(Reservation).filter(Reservation.guest.has(email="samira.rao@example.com")).count() == 0
    db.close()


def test_scenario_05_restaurant_timings(session_factory):
    llm = ScriptedToolChatModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[{"id": "call_5", "name": "get_restaurant_information", "args": {"query": "Marlowe"}}],
            ),
            AIMessage(content="The Marlowe Dining Room serves breakfast 7:00 AM–10:30 AM, lunch 12:00 PM–2:30 PM, and dinner Tue–Sun 5:30 PM–10:00 PM."),
        ]
    )
    runner = ReceptionistAgentRunner(session_factory, llm=llm)
    res = runner.invoke_turn(conversation_id="sc-05", message="What are the restaurant timings for The Marlowe?")
    assert res["tool_calls"][0]["tool_name"] == "get_restaurant_information"
    assert "5:30 PM" in res["reply"]


def test_scenario_06_room_service_request(session_factory):
    llm = ScriptedToolChatModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_6",
                        "name": "create_guest_service_request",
                        "args": {
                            "room_number": "512",
                            "guest_name": "Omar Hassan",
                            "category": "room_service",
                            "details": "Two sparkling waters and a fruit plate please.",
                            "priority": "normal",
                        },
                    }
                ],
            ),
            AIMessage(content="Your room service request for room 512 has been logged with our team."),
        ]
    )
    runner = ReceptionistAgentRunner(session_factory, llm=llm)
    res = runner.invoke_turn(conversation_id="sc-06", message="Please send sparkling water and fruit to room 512.")
    assert res["tool_calls"][0]["tool_name"] == "create_guest_service_request"
    assert res["tool_calls"][0]["status"] == "ok"

    db = session_factory()
    assert db.query(GuestServiceRequest).filter(GuestServiceRequest.room_number == "512").count() == 1
    db.close()


def test_scenario_07_unsupported_question(session_factory):
    llm = ScriptedToolChatModel(
        responses=[
            AIMessage(
                content="I can only assist with Grand Horizon Hotels & Resorts rooms, dining, facilities, and guest services. I cannot check live stock prices."
            )
        ]
    )
    runner = ReceptionistAgentRunner(session_factory, llm=llm)
    res = runner.invoke_turn(conversation_id="sc-07", message="What is NVIDIA's stock price right now?")
    assert res["tool_calls"] == []
    assert "finalize_reply" in res["nodes_visited"]
    assert "cannot check live stock prices" in res["reply"]


def test_scenario_08_human_escalation(session_factory):
    llm = ScriptedToolChatModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_8",
                        "name": "request_human_assistance",
                        "args": {
                            "reason": "Guest requested human receptionist",
                            "summary": "Guest wants to discuss custom wedding room block pricing.",
                            "guest_name": "Julia Park",
                            "guest_contact": "+1 415 555 0171",
                        },
                    }
                ],
            )
        ]
    )
    runner = ReceptionistAgentRunner(session_factory, llm=llm)
    res = runner.invoke_turn(conversation_id="sc-08", message="Can I speak to a human receptionist about a wedding block?")
    assert res["status"] == "escalated"
    assert "execute_escalation" in res["nodes_visited"]
    assert "ESC-" in res["reply"]

    db = session_factory()
    assert db.query(EscalationTicket).filter(EscalationTicket.guest_name == "Julia Park").count() == 1
    db.close()


def test_scenario_09_provider_errors_and_rate_limit(session_factory):
    rate_limit_llm = ScriptedToolChatModel(responses=[Exception("HTTP 429 rate limit exceeded")])
    runner = ReceptionistAgentRunner(session_factory, llm=rate_limit_llm)
    with pytest.raises(ProviderRateLimitError) as exc_info:
        runner.invoke_turn(conversation_id="sc-09a", message="Hello Alex")
    assert exc_info.value.status_code == 429

    timeout_llm = ScriptedToolChatModel(responses=[ConnectionError("Network unreachable")])
    runner2 = ReceptionistAgentRunner(session_factory, llm=timeout_llm)
    with pytest.raises(ProviderUnavailableError) as exc_info2:
        runner2.invoke_turn(conversation_id="sc-09b", message="Hello Alex")
    assert exc_info2.value.status_code == 503


def test_scenario_10_guest_declines_reservation_confirmation(session_factory):
    ci, co = _dates(18, 2)
    llm = ScriptedToolChatModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_10",
                        "name": "create_reservation_request",
                        "args": {
                            "room_slug": "garden-terrace-villa",
                            "guest_name": "Marcus Cole",
                            "guest_email": "marcus.cole@example.com",
                            "check_in": ci,
                            "check_out": co,
                            "num_guests": 3,
                        },
                    }
                ],
            ),
        ]
    )
    runner = ReceptionistAgentRunner(session_factory, llm=llm)
    t1 = runner.invoke_turn(conversation_id="sc-10", message="Book the Garden Terrace Villa for Marcus Cole.")
    assert t1["status"] == "awaiting_confirmation"

    t2 = runner.invoke_turn(conversation_id="sc-10", message="No, please cancel that request.")
    assert "cancel_pending_reservation" in t2["nodes_visited"]
    assert t2["status"] == "completed"
    assert t2["pending_action"] is None
    assert "Nothing has been submitted" in t2["reply"]

    db = session_factory()
    assert db.query(Reservation).filter(Reservation.guest.has(email="marcus.cole@example.com")).count() == 0
    db.close()
