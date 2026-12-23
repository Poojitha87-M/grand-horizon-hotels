from datetime import date, datetime

from pydantic import BaseModel, Field, model_validator


class RoomOut(BaseModel):
    id: int
    slug: str
    name: str
    category: str
    short_summary: str
    description: str
    bed_config: str
    max_guests: int
    size_sqm: int
    floor_range: str
    view_type: str
    base_rate_cents: int
    base_rate_inr: float
    total_units: int
    amenities: list[str]
    image_url: str
    is_active: bool


class RoomUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    short_summary: str | None = Field(default=None, min_length=4, max_length=280)
    description: str | None = Field(default=None, min_length=10)
    base_rate_cents: int | None = Field(default=None, ge=100000, le=50000000)
    total_units: int | None = Field(default=None, ge=0, le=100)
    max_guests: int | None = Field(default=None, ge=1, le=12)
    is_active: bool | None = None
    amenities: list[str] | None = None


class RoomBlockUpsert(BaseModel):
    date: date
    blocked_units: int = Field(ge=0, le=50)
    override_rate_cents: int | None = Field(default=None, ge=100000, le=50000000)
    note: str = Field(default="", max_length=255)


class RoomBlockOut(BaseModel):
    id: int
    room_id: int
    room_name: str
    date: date
    blocked_units: int
    override_rate_cents: int | None
    note: str


class AvailabilityRoomResult(BaseModel):
    room_id: int
    slug: str
    name: str
    category: str
    view_type: str
    bed_config: str
    max_guests: int
    size_sqm: int
    image_url: str
    available_units: int
    total_units: int
    avg_nightly_rate_cents: int
    avg_nightly_rate_inr: float
    nights: int
    subtotal_cents: int
    taxes_cents: int
    total_cents: int
    total_inr: float
    available: bool


class AvailabilityResponse(BaseModel):
    check_in: date
    check_out: date
    nights: int
    guests: int
    tax_rate: float
    currency: str
    rooms: list[AvailabilityRoomResult]

    @model_validator(mode="after")
    def _sanity(self):
        if self.nights < 1:
            raise ValueError("Stay must be at least 1 night")
        return self


class FacilityOut(BaseModel):
    id: int
    slug: str
    name: str
    category: str
    description: str
    location: str
    hours: str
    access_policy: str
    reservation_required: bool
    is_active: bool
    updated_at: datetime


class FacilityUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = Field(default=None, min_length=5)
    location: str | None = Field(default=None, min_length=2, max_length=120)
    hours: str | None = Field(default=None, min_length=2, max_length=160)
    access_policy: str | None = Field(default=None, max_length=200)
    reservation_required: bool | None = None
    is_active: bool | None = None


class FacilityCreate(BaseModel):
    slug: str = Field(min_length=2, max_length=100, pattern=r"^[a-z0-9-]+$")
    name: str = Field(min_length=2, max_length=150)
    category: str = Field(min_length=2, max_length=60)
    description: str = Field(min_length=5)
    location: str = Field(min_length=2, max_length=120)
    hours: str = Field(min_length=2, max_length=160)
    access_policy: str = Field(default="Complimentary for in-house guests", max_length=200)
    reservation_required: bool = False


class RestaurantOut(BaseModel):
    id: int
    slug: str
    name: str
    cuisine: str
    description: str
    location: str
    breakfast_hours: str
    lunch_hours: str
    dinner_hours: str
    dress_code: str
    signature_dishes: list[str]
    reservation_phone: str
    is_active: bool
    updated_at: datetime
