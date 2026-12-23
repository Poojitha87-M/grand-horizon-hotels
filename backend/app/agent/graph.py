from collections.abc import Callable
from datetime import date, datetime, UTC
import json
import logging
import re
import sqlite3
import time
from pathlib import Path
from typing import Any

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage, ToolMessage
from langgraph.checkpoint.memory import MemorySaver
from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph
from sqlalchemy.orm import Session

from app.agent.llm import build_chat_model, map_provider_exception
from app.agent.prompts import build_system_prompt
from app.agent.state import ReceptionistState
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.formatting import format_inr, normalize_currency_for_speech
from app.db.session import is_postgres_url, normalize_postgres_conninfo
from app.services import hotel_service
from app.tools.hotel_tools import build_hotel_tools

logger = logging.getLogger(__name__)

_AFFIRMATIVE_PATTERN = re.compile(
    r"^\s*(yes|yep|yeah|sure|confirm|confirmed|go ahead|please proceed|proceed|book it|looks good|sounds good|do it|please confirm|accept|absolutely|definitely)\b",
    re.IGNORECASE,
)
_NEGATIVE_PATTERN = re.compile(
    r"^\s*(no|nope|nah|cancel|decline|don't book|do not book|never mind|nevermind|stop|not now|skip|hold off|abort|no thanks)\b",
    re.IGNORECASE,
)
_DATE_CHANGE_HINT = re.compile(
    r"\b(change|instead|actually|move|reschedule|different date|202\d-\d{2}-\d{2}|check[- ]?in|check[- ]?out|next week|tomorrow|night|nights)\b",
    re.IGNORECASE,
)


def _strip_markdown_for_speech(text: str) -> str:
    cleaned = re.sub(r"[*_`#]+", "", text)
    cleaned = normalize_currency_for_speech(cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned.strip()


def _summarize_tool_result(tool_name: str, parsed: Any) -> str:
    if isinstance(parsed, dict) and parsed.get("error"):
        return f"Error: {parsed['error']}"
    if tool_name == "check_room_availability" and isinstance(parsed, dict):
        avail = [r["name"] for r in parsed.get("rooms", []) if r.get("available")]
        return f"{len(avail)} room type(s) available ({parsed.get('nights')} night(s))"
    if tool_name == "get_room_pricing" and isinstance(parsed, dict):
        if "quote" in parsed:
            q = parsed["quote"]
            total_inr = q.get("total_inr", 0)
            return f"{parsed.get('name')}: {format_inr(total_inr)} total for {q.get('nights')} night(s)"
        return f"Loaded rate schedule ({len(parsed.get('rates', []))} room types)"
    if tool_name == "get_room_details" and isinstance(parsed, dict):
        if "rooms" in parsed:
            return f"Loaded details for {len(parsed['rooms'])} room types"
        return f"Loaded {parsed.get('name')} ({parsed.get('size_sqm')} sqm, up to {parsed.get('max_guests')} guests)"
    if tool_name == "get_hotel_facilities" and isinstance(parsed, dict):
        return f"Returned {len(parsed.get('facilities', []))} facility record(s)"
    if tool_name == "get_restaurant_information" and isinstance(parsed, dict):
        return f"Returned {len(parsed.get('restaurants', []))} dining venue(s)"
    if tool_name == "create_reservation_request" and isinstance(parsed, dict):
        return f"Created reservation request {parsed.get('confirmation_code')} ({parsed.get('status')})"
    if tool_name == "get_reservation_status" and isinstance(parsed, dict):
        return f"{parsed.get('confirmation_code')} status: {parsed.get('status')}"
    if tool_name == "create_guest_service_request" and isinstance(parsed, dict):
        return f"Created ticket {parsed.get('ticket_code')} for room {parsed.get('room_number')}"
    if tool_name == "request_human_assistance" and isinstance(parsed, dict):
        return f"Escalation ticket {parsed.get('escalation_code')} logged"
    return "Completed"


def _classify_confirmation(text: str) -> str:
    stripped = text.strip()
    # If guest explicitly wants to change dates/room, route back to agent rather than confirming/cancelling
    if _DATE_CHANGE_HINT.search(stripped) and not re.match(r"^\s*(yes|confirm|go ahead|book it)\s*[.!]?\s*$", stripped, re.IGNORECASE):
        return "modify"
    if _NEGATIVE_PATTERN.search(stripped):
        return "decline"
    if _AFFIRMATIVE_PATTERN.search(stripped):
        return "confirm"
    return "modify"


def _append_node(state: ReceptionistState, node_name: str) -> list[str]:
    return [*state.get("nodes_visited", []), node_name]


def _default_followups(route: str, status: str) -> list[str]:
    if status == "awaiting_confirmation":
        return [
            "Yes, please confirm this reservation request",
            "No, please cancel this request",
            "Can we change the check-in date?",
        ]
    if status == "escalated":
        return [
            "What are the restaurant timings?",
            "Show me hotel facilities",
        ]
    if route == "info_lookup":
        return [
            "What is the total price with taxes?",
            "I would like to request a reservation",
            "Tell me about your dining options",
        ]
    return [
        "Check room availability",
        "Tell me about restaurant timings",
        "Request room service",
    ]


class ReceptionistAgentRunner:
    """Encapsulates the compiled LangGraph StateGraph and checkpoint store."""

    GRAPH_NODES = [
        "check_pending_confirmation",
        "agent",
        "execute_tools",
        "stage_reservation_confirmation",
        "execute_confirmed_reservation",
        "cancel_pending_reservation",
        "execute_escalation",
        "finalize_reply",
    ]

    def __init__(
        self,
        session_factory: Callable[[], Session],
        *,
        llm: BaseChatModel | None = None,
        checkpointer=None,
    ) -> None:
        self.session_factory = session_factory
        self._injected_llm = llm
        self.checkpointer = checkpointer or MemorySaver()

    def _get_llm(self) -> tuple[BaseChatModel, str, str]:
        settings = get_settings()
        if self._injected_llm is not None:
            model_name = getattr(self._injected_llm, "model_name", None) or getattr(self._injected_llm, "model", "custom-test-llm")
            return self._injected_llm, "injected", str(model_name)
        return build_chat_model(settings), settings.llm_provider, settings.active_model_name

    def _build_graph(self, conversation_id: str, llm: BaseChatModel):
        tools = build_hotel_tools(self.session_factory, conversation_id=conversation_id)
        tool_map = {t.name: t for t in tools}
        llm_with_tools = llm.bind_tools(tools)
        settings = get_settings()
        provider = settings.llm_provider

        def check_pending_confirmation(state: ReceptionistState) -> dict[str, Any]:
            nodes = _append_node(state, "check_pending_confirmation")
            pending = state.get("pending_action")
            if not pending:
                return {"nodes_visited": nodes, "confirmation_decision": "none"}
            last_human = next((m for m in reversed(state.get("messages", [])) if isinstance(m, HumanMessage)), None)
            text = str(last_human.content) if last_human else ""
            decision = _classify_confirmation(text)
            return {"nodes_visited": nodes, "confirmation_decision": decision}

        def route_after_pending(state: ReceptionistState) -> str:
            decision = state.get("confirmation_decision")
            if decision == "confirm":
                return "execute_confirmed_reservation"
            if decision == "decline":
                return "cancel_pending_reservation"
            return "agent"

        def agent_node(state: ReceptionistState) -> dict[str, Any]:
            nodes = _append_node(state, "agent")
            sys_msg = SystemMessage(content=build_system_prompt())
            msgs: list[BaseMessage] = [sys_msg, *state.get("messages", [])]

            # If guest modified a pending reservation, clear the stale pending payload
            clear_pending = state.get("confirmation_decision") == "modify"

            try:
                response = llm_with_tools.invoke(msgs)
            except Exception as exc:
                raise map_provider_exception(exc, provider) from exc

            update: dict[str, Any] = {
                "messages": [response],
                "nodes_visited": nodes,
            }
            if clear_pending:
                update["pending_action"] = None
            return update

        def route_after_agent(state: ReceptionistState) -> str:
            last = state["messages"][-1]
            tool_calls = getattr(last, "tool_calls", None) or []
            if not tool_calls:
                return "finalize_reply"
            tool_names = [tc["name"] for tc in tool_calls]
            if "create_reservation_request" in tool_names:
                return "stage_reservation_confirmation"
            if "request_human_assistance" in tool_names:
                return "execute_escalation"
            return "execute_tools"

        def execute_tools_node(state: ReceptionistState) -> dict[str, Any]:
            nodes = _append_node(state, "execute_tools")
            last = state["messages"][-1]
            tool_calls = getattr(last, "tool_calls", None) or []
            trace = list(state.get("tool_calls_trace", []))
            tool_messages: list[ToolMessage] = []

            for tc in tool_calls:
                name = tc["name"]
                args = tc.get("args", {})
                call_id = tc.get("id", name)
                tool_fn = tool_map.get(name)
                t0 = time.perf_counter()
                if not tool_fn:
                    raw = json.dumps({"error": f"Unknown tool: {name}"})
                    status = "error"
                    parsed = {"error": f"Unknown tool: {name}"}
                else:
                    try:
                        raw = tool_fn.invoke(args)
                        parsed = json.loads(raw) if isinstance(raw, str) else raw
                        status = "error" if (isinstance(parsed, dict) and parsed.get("error")) else "ok"
                    except Exception as exc:
                        logger.exception("Tool execution failed for %s", name)
                        parsed = {"error": str(exc)}
                        raw = json.dumps(parsed)
                        status = "error"
                duration_ms = round((time.perf_counter() - t0) * 1000)
                trace.append(
                    {
                        "tool_name": name,
                        "arguments": args,
                        "result_summary": _summarize_tool_result(name, parsed),
                        "duration_ms": duration_ms,
                        "status": status,
                        "data": parsed,
                    }
                )
                tool_messages.append(ToolMessage(content=raw, tool_call_id=call_id, name=name))

            return {
                "messages": tool_messages,
                "tool_calls_trace": trace,
                "nodes_visited": nodes,
                "route": "info_lookup",
            }

        def stage_reservation_confirmation_node(state: ReceptionistState) -> dict[str, Any]:
            """Human-in-the-loop gate: validate live availability & quote before committing."""
            nodes = _append_node(state, "stage_reservation_confirmation")
            last = state["messages"][-1]
            tool_calls = getattr(last, "tool_calls", None) or []
            res_call = next((tc for tc in tool_calls if tc["name"] == "create_reservation_request"), None)
            trace = list(state.get("tool_calls_trace", []))
            tool_messages: list[ToolMessage] = []

            if not res_call:
                return {"nodes_visited": nodes, "route": "reservation_confirm"}

            args = res_call.get("args", {})
            t0 = time.perf_counter()
            db = self.session_factory()
            try:
                room = hotel_service.find_room(db, args["room_slug"])
                ci = date.fromisoformat(str(args["check_in"]).strip())
                co = date.fromisoformat(str(args["check_out"]).strip())
                guests = int(args["num_guests"])

                if ci < date.today():
                    raise AppError("Check-in date cannot be in the past.")
                if guests > room.max_guests:
                    raise AppError(f"{room.name} accommodates up to {room.max_guests} guests.")

                quote = hotel_service.calculate_room_quote(db, room, ci, co)
                if not quote["available"]:
                    raise AppError(
                        f"{room.name} is sold out between {ci.isoformat()} and {co.isoformat()}. Please choose alternate dates or another suite."
                    )

                total_inr = round(quote["total_cents"] / 100, 2)
                pending_action = {
                    "action_type": "create_reservation_request",
                    "room_slug": room.slug,
                    "room_name": room.name,
                    "check_in": ci.isoformat(),
                    "check_out": co.isoformat(),
                    "nights": quote["nights"],
                    "num_guests": guests,
                    "guest_name": str(args["guest_name"]).strip(),
                    "guest_email": str(args["guest_email"]).strip(),
                    "guest_phone": str(args.get("guest_phone", "")).strip(),
                    "special_requests": str(args.get("special_requests", "")).strip(),
                    "estimated_total_inr": total_inr,
                }
                duration_ms = round((time.perf_counter() - t0) * 1000)
                trace.append(
                    {
                        "tool_name": "check_room_availability (confirmation gate)",
                        "arguments": {"room_slug": room.slug, "check_in": ci.isoformat(), "check_out": co.isoformat(), "guests": guests},
                        "result_summary": f"Verified {quote['available_units']} unit(s) — {format_inr(total_inr)} total awaiting guest confirmation",
                        "duration_ms": duration_ms,
                        "status": "ok",
                        "data": pending_action,
                    }
                )
                reply = (
                    f"Before I submit this reservation request, please confirm the details for {pending_action['guest_name']}: "
                    f"{room.name} for {guests} guest(s), checking in {ci.isoformat()} and checking out {co.isoformat()} "
                    f"({quote['nights']} night(s)). The estimated total including {round(quote['tax_rate'] * 100)}% tax is "
                    f"{format_inr(total_inr)}. Would you like me to go ahead and submit this request, or would you prefer to adjust the dates?"
                )
                # Satisfy OpenAI/Groq tool_call pairing contract so history stays valid for follow-up turns
                for tc in tool_calls:
                    tool_messages.append(
                        ToolMessage(
                            content=json.dumps({"status": "awaiting_guest_confirmation", "pending_action": pending_action}),
                            tool_call_id=tc.get("id", tc["name"]),
                            name=tc["name"],
                        )
                    )
                tool_messages.append(AIMessage(content=reply))
                return {
                    "messages": tool_messages,
                    "pending_action": pending_action,
                    "tool_calls_trace": trace,
                    "nodes_visited": nodes,
                    "route": "reservation_confirm",
                    "status": "awaiting_confirmation",
                    "reply": reply,
                    "suggested_followups": _default_followups("reservation_confirm", "awaiting_confirmation"),
                }
            except (AppError, ValueError, KeyError) as exc:
                err_msg = str(exc)
                duration_ms = round((time.perf_counter() - t0) * 1000)
                trace.append(
                    {
                        "tool_name": "create_reservation_request (blocked)",
                        "arguments": args,
                        "result_summary": f"Validation error: {err_msg}",
                        "duration_ms": duration_ms,
                        "status": "error",
                        "data": {"error": err_msg},
                    }
                )
                reply = f"I cannot prepare that reservation request just yet: {err_msg}"
                for tc in tool_calls:
                    tool_messages.append(
                        ToolMessage(
                            content=json.dumps({"error": err_msg}),
                            tool_call_id=tc.get("id", tc["name"]),
                            name=tc["name"],
                        )
                    )
                tool_messages.append(AIMessage(content=reply))
                return {
                    "messages": tool_messages,
                    "pending_action": None,
                    "tool_calls_trace": trace,
                    "nodes_visited": nodes,
                    "route": "reservation_confirm",
                    "status": "completed",
                    "reply": reply,
                    "suggested_followups": ["Check available rooms", "Try different dates"],
                }
            finally:
                db.close()

        def execute_confirmed_reservation_node(state: ReceptionistState) -> dict[str, Any]:
            nodes = _append_node(state, "execute_confirmed_reservation")
            pending = state.get("pending_action") or {}
            trace = list(state.get("tool_calls_trace", []))
            create_tool = tool_map["create_reservation_request"]
            args = {
                "room_slug": pending["room_slug"],
                "guest_name": pending["guest_name"],
                "guest_email": pending["guest_email"],
                "guest_phone": pending.get("guest_phone", ""),
                "check_in": pending["check_in"],
                "check_out": pending["check_out"],
                "num_guests": pending["num_guests"],
                "special_requests": pending.get("special_requests", ""),
            }
            t0 = time.perf_counter()
            raw = create_tool.invoke(args)
            duration_ms = round((time.perf_counter() - t0) * 1000)
            parsed = json.loads(raw)
            status_flag = "error" if parsed.get("error") else "ok"
            trace.append(
                {
                    "tool_name": "create_reservation_request",
                    "arguments": args,
                    "result_summary": _summarize_tool_result("create_reservation_request", parsed),
                    "duration_ms": duration_ms,
                    "status": status_flag,
                    "data": parsed,
                }
            )
            if status_flag == "ok":
                reply = (
                    f"Thank you, {parsed['guest_name']}. Your reservation request for the {parsed['room_name']} "
                    f"from {parsed['check_in']} to {parsed['check_out']} has been submitted with confirmation code "
                    f"{parsed['confirmation_code']}. The estimated total is {format_inr(parsed['total_inr'])}. "
                    f"Our front desk will review and finalize it shortly; you can check its status anytime with that code."
                )
            else:
                reply = f"I'm sorry, I wasn't able to submit that reservation request: {parsed['error']}"

            return {
                "messages": [AIMessage(content=reply)],
                "pending_action": None,
                "tool_calls_trace": trace,
                "nodes_visited": nodes,
                "route": "reservation_execute",
                "status": "completed",
                "reply": reply,
                "suggested_followups": [
                    f"Check status of {parsed.get('confirmation_code', '')}" if status_flag == "ok" else "Check room availability",
                    "What time does The Marlowe open for dinner?",
                ],
            }

        def cancel_pending_reservation_node(state: ReceptionistState) -> dict[str, Any]:
            nodes = _append_node(state, "cancel_pending_reservation")
            pending = state.get("pending_action") or {}
            room_name = pending.get("room_name", "your room")
            reply = (
                f"Understood — I have cancelled the pending reservation request for the {room_name}. "
                "Nothing has been submitted. Let me know if you'd like to explore other dates, room types, or hotel services."
            )
            return {
                "messages": [AIMessage(content=reply)],
                "pending_action": None,
                "nodes_visited": nodes,
                "route": "reservation_declined",
                "status": "completed",
                "reply": reply,
                "suggested_followups": [
                    "Check different dates",
                    "Show me all room types",
                    "Tell me about dining options",
                ],
            }

        def execute_escalation_node(state: ReceptionistState) -> dict[str, Any]:
            nodes = _append_node(state, "execute_escalation")
            last = state["messages"][-1]
            tool_calls = getattr(last, "tool_calls", None) or []
            trace = list(state.get("tool_calls_trace", []))
            tool_messages: list[ToolMessage] = []
            esc_data: dict[str, Any] = {}

            for tc in tool_calls:
                name = tc["name"]
                args = tc.get("args", {})
                tool_fn = tool_map.get(name)
                t0 = time.perf_counter()
                raw = tool_fn.invoke(args) if tool_fn else json.dumps({"error": f"Unknown tool {name}"})
                duration_ms = round((time.perf_counter() - t0) * 1000)
                parsed = json.loads(raw)
                if name == "request_human_assistance":
                    esc_data = parsed
                trace.append(
                    {
                        "tool_name": name,
                        "arguments": args,
                        "result_summary": _summarize_tool_result(name, parsed),
                        "duration_ms": duration_ms,
                        "status": "error" if parsed.get("error") else "ok",
                        "data": parsed,
                    }
                )
                tool_messages.append(ToolMessage(content=raw, tool_call_id=tc.get("id", name), name=name))

            code = esc_data.get("escalation_code", "PENDING")
            assigned = esc_data.get("assigned_to", "Duty Manager")
            reply = (
                f"I've escalated your request to our human concierge team and logged reference {code} "
                f"with {assigned}. A receptionist will follow up shortly. For immediate assistance, "
                f"you may also reach our front desk directly at {settings.hotel_phone}."
            )
            tool_messages.append(AIMessage(content=reply))
            return {
                "messages": tool_messages,
                "pending_action": None,
                "tool_calls_trace": trace,
                "nodes_visited": nodes,
                "route": "human_escalation",
                "status": "escalated",
                "reply": reply,
                "suggested_followups": _default_followups("human_escalation", "escalated"),
            }

        def finalize_reply_node(state: ReceptionistState) -> dict[str, Any]:
            nodes = _append_node(state, "finalize_reply")
            last = state["messages"][-1]
            reply = str(last.content).strip() if last else "I'm happy to help with anything at Grand Horizon Hotels & Resorts."
            route = state.get("route") or "general"
            return {
                "nodes_visited": nodes,
                "route": route,
                "status": state.get("status") or "completed",
                "reply": reply,
                "suggested_followups": _default_followups(route, "completed"),
            }

        graph = StateGraph(ReceptionistState)
        graph.add_node("check_pending_confirmation", check_pending_confirmation)
        graph.add_node("agent", agent_node)
        graph.add_node("execute_tools", execute_tools_node)
        graph.add_node("stage_reservation_confirmation", stage_reservation_confirmation_node)
        graph.add_node("execute_confirmed_reservation", execute_confirmed_reservation_node)
        graph.add_node("cancel_pending_reservation", cancel_pending_reservation_node)
        graph.add_node("execute_escalation", execute_escalation_node)
        graph.add_node("finalize_reply", finalize_reply_node)

        graph.add_edge(START, "check_pending_confirmation")
        graph.add_conditional_edges(
            "check_pending_confirmation",
            route_after_pending,
            {
                "execute_confirmed_reservation": "execute_confirmed_reservation",
                "cancel_pending_reservation": "cancel_pending_reservation",
                "agent": "agent",
            },
        )
        graph.add_conditional_edges(
            "agent",
            route_after_agent,
            {
                "execute_tools": "execute_tools",
                "stage_reservation_confirmation": "stage_reservation_confirmation",
                "execute_escalation": "execute_escalation",
                "finalize_reply": "finalize_reply",
            },
        )
        graph.add_edge("execute_tools", "agent")
        graph.add_edge("stage_reservation_confirmation", END)
        graph.add_edge("execute_confirmed_reservation", END)
        graph.add_edge("cancel_pending_reservation", END)
        graph.add_edge("execute_escalation", END)
        graph.add_edge("finalize_reply", END)

        return graph.compile(checkpointer=self.checkpointer)

    def invoke_turn(
        self,
        *,
        conversation_id: str,
        message: str,
        input_mode: str = "text",
    ) -> dict[str, Any]:
        llm, provider, model_name = self._get_llm()
        compiled = self._build_graph(conversation_id, llm)
        config = {"configurable": {"thread_id": conversation_id}}

        input_state: ReceptionistState = {
            "messages": [HumanMessage(content=message)],
            "conversation_id": conversation_id,
            "input_mode": input_mode,
            "tool_calls_trace": [],
            "nodes_visited": [],
            "route": "general",
            "status": "completed",
            "confirmation_decision": None,
        }

        result = compiled.invoke(input_state, config=config)
        reply = result.get("reply") or ""
        return {
            "conversation_id": conversation_id,
            "reply": reply,
            "spoken_reply": _strip_markdown_for_speech(reply),
            "route": result.get("route", "general"),
            "status": result.get("status", "completed"),
            "provider": provider,
            "model": model_name,
            "tool_calls": result.get("tool_calls_trace", []),
            "pending_action": result.get("pending_action"),
            "suggested_followups": result.get("suggested_followups", []),
            "nodes_visited": result.get("nodes_visited", []),
            "timestamp": datetime.now(UTC),
        }


def build_sqlite_checkpointer(db_path: str) -> SqliteSaver:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    return SqliteSaver(conn)


def create_checkpointer(settings: Settings) -> tuple[Any, Callable[[], None]]:
    """Build the LangGraph checkpointer matching DATABASE_URL and return (saver, close_fn)."""
    if is_postgres_url(settings.database_url):
        from langgraph.checkpoint.postgres import PostgresSaver
        from psycopg.rows import dict_row
        from psycopg_pool import ConnectionPool

        conninfo = normalize_postgres_conninfo(settings.database_url)
        min_size = 0 if settings.is_serverless else 1
        max_size = 2 if settings.is_serverless else 5
        pool = ConnectionPool(
            conninfo=conninfo,
            min_size=min_size,
            max_size=max_size,
            kwargs={
                "autocommit": True,
                "prepare_threshold": 0,
                "row_factory": dict_row,
            },
            open=True,
        )
        saver = PostgresSaver(pool)
        saver.setup()
        logger.info("Initialized LangGraph PostgresSaver checkpoint store.")
        return saver, pool.close

    path = Path(settings.langgraph_checkpoint_db)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    saver = SqliteSaver(conn)
    logger.info("Initialized LangGraph SqliteSaver checkpoint store.")
    return saver, conn.close
