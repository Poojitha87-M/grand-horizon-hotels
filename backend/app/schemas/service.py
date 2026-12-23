from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

ServiceCategory = Literal[
    "room_service",
    "housekeeping",
    "maintenance",
    "concierge",
    "transport",
    "amenities",
]
ServicePriority = Literal["normal", "high", "urgent"]
ServiceStatus = Literal["open", "in_progress", "completed", "cancelled"]
EscalationStatus = Literal["open", "assigned", "resolved"]


class GuestServiceCreate(BaseModel):
    room_number: str = Field(min_length=1, max_length=30)
    guest_name: str = Field(min_length=2, max_length=150)
    category: ServiceCategory
    details: str = Field(min_length=4, max_length=800)
    priority: ServicePriority = "normal"
    conversation_id: str | None = None


class GuestServiceStatusUpdate(BaseModel):
    status: ServiceStatus
    priority: ServicePriority | None = None


class GuestServiceOut(BaseModel):
    id: int
    ticket_code: str
    room_number: str
    guest_name: str
    category: str
    details: str
    priority: str
    status: str
    created_at: datetime
    updated_at: datetime


class EscalationCreate(BaseModel):
    guest_name: str = Field(default="Guest", max_length=150)
    guest_contact: str = Field(default="", max_length=150)
    reason: str = Field(min_length=3, max_length=160)
    summary: str = Field(min_length=5, max_length=1000)
    conversation_id: str | None = None


class EscalationUpdate(BaseModel):
    status: EscalationStatus
    assigned_to: str | None = Field(default=None, max_length=120)


class EscalationOut(BaseModel):
    id: int
    escalation_code: str
    conversation_id: str | None
    guest_name: str
    guest_contact: str
    reason: str
    summary: str
    status: str
    assigned_to: str
    created_at: datetime
    updated_at: datetime
