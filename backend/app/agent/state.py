from typing import Annotated, Any, TypedDict

from langchain_core.messages import BaseMessage
from langgraph.graph.message import add_messages


class ReceptionistState(TypedDict, total=False):
    messages: Annotated[list[BaseMessage], add_messages]
    conversation_id: str
    input_mode: str
    route: str
    status: str  # "completed" | "awaiting_confirmation" | "escalated"
    pending_action: dict[str, Any] | None
    tool_calls_trace: list[dict[str, Any]]
    nodes_visited: list[str]
    reply: str
    suggested_followups: list[str]
    confirmation_decision: str | None  # "confirm" | "decline" | "none"
