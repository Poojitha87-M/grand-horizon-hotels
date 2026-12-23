from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, model_validator

ReservationStatus = Literal["pending_review", "confirmed", "declined", "cancelled"]


class ReservationCreate(BaseModel):
    room_slug: str = Field(min_length=2, max_length=100)
    guest_name: str = Field(min_length=2, max_length=150)
    guest_email: EmailStr
    guest_phone: str = Field(default="", max_length=50)
    check_in: date
    check_out: date
    num_guests: int = Field(ge=1, le=8)
    special_requests: str = Field(default="", max_length=600)
    source: Literal["voice_agent", "web_form", "admin"] = "web_form"
    conversation_id: str | None = None

    @model_validator(mode="after")
    def validate_dates(self):
        if self.check_out <= self.check_in:
            raise ValueError("check_out must be after check_in")
        return self


class ReservationStatusUpdate(BaseModel):
    status: ReservationStatus
    special_requests: str | None = Field(default=None, max_length=600)


class ReservationOut(BaseModel):
    id: int
    confirmation_code: str
    room_id: int
    room_slug: str
    room_name: str
    guest_name: str
    guest_email: str
    guest_phone: str
    check_in: date
    check_out: date
    nights: int
    num_guests: int
    nightly_rate_cents: int
    subtotal_cents: int
    taxes_cents: int
    total_cents: int
    total_usd: float
    special_requests: str
    status: str
    source: str
    created_at: datetime
    updated_at: datetime
