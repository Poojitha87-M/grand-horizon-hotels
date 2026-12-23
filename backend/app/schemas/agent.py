from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class ToolTraceEvent(BaseModel):
    tool_name: str
    arguments: dict[str, Any] = Field(default_factory=dict)
    result_summary: str
    duration_ms: int
    status: Literal["ok", "error"] = "ok"
    data: Any = None


class PendingActionSummary(BaseModel):
    action_type: Literal["create_reservation_request"]
    room_slug: str
    room_name: str
    check_in: str
    check_out: str
    nights: int
    num_guests: int
    guest_name: str
    guest_email: str
    guest_phone: str = ""
    special_requests: str = ""
    estimated_total_usd: float


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    conversation_id: str = Field(min_length=4, max_length=120)
    input_mode: Literal["voice", "text"] = "text"


class ChatResponse(BaseModel):
    conversation_id: str
    reply: str
    spoken_reply: str
    route: str
    status: Literal["completed", "awaiting_confirmation", "escalated"] = "completed"
    provider: str
    model: str
    tool_calls: list[ToolTraceEvent] = Field(default_factory=list)
    pending_action: PendingActionSummary | None = None
    suggested_followups: list[str] = Field(default_factory=list)
    nodes_visited: list[str] = Field(default_factory=list)
    timestamp: datetime


class ConversationMessageOut(BaseModel):
    id: int
    conversation_id: str
    role: str
    content: str
    input_mode: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class AgentStatusOut(BaseModel):
    receptionist_name: str
    hotel_name: str
    llm_provider: str
    llm_model: str
    provider_configured: bool
    is_demo_data: bool
    available_tools: list[str]
    graph_nodes: list[str]
    message: str
