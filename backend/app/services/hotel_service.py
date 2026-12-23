import json
from datetime import date, timedelta

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import ConflictError, NotFoundError, ValidationAppError
from app.db.models import Facility, Reservation, Restaurant, Room, RoomAvailabilityBlock
from app.schemas.hotel import (
    AvailabilityResponse,
    AvailabilityRoomResult,
    FacilityCreate,
    FacilityOut,
    FacilityUpdate,
    RestaurantOut,
    RoomBlockOut,
    RoomBlockUpsert,
    RoomOut,
    RoomUpdate,
)


def serialize_room(room: Room) -> RoomOut:
    try:
        amenities = json.loads(room.amenities_json)
    except json.JSONDecodeError:
        amenities = []
    return RoomOut(
        id=room.id,
        slug=room.slug,
        name=room.name,
        category=room.category,
        short_summary=room.short_summary,
        description=room.description,
        bed_config=room.bed_config,
        max_guests=room.max_guests,
        size_sqm=room.size_sqm,
        floor_range=room.floor_range,
        view_type=room.view_type,
        base_rate_cents=room.base_rate_cents,
        base_rate_inr=round(room.base_rate_cents / 100, 2),
        total_units=room.total_units,
        amenities=amenities,
        image_url=room.image_url,
        is_active=room.is_active,
    )


def serialize_facility(f: Facility) -> FacilityOut:
    return FacilityOut(
        id=f.id,
        slug=f.slug,
        name=f.name,
        category=f.category,
        description=f.description,
        location=f.location,
        hours=f.hours,
        access_policy=f.access_policy,
        reservation_required=f.reservation_required,
        is_active=f.is_active,
        updated_at=f.updated_at,
    )


def serialize_restaurant(r: Restaurant) -> RestaurantOut:
    try:
        dishes = json.loads(r.signature_dishes_json)
    except json.JSONDecodeError:
        dishes = []
    return RestaurantOut(
        id=r.id,
        slug=r.slug,
        name=r.name,
        cuisine=r.cuisine,
        description=r.description,
        location=r.location,
        breakfast_hours=r.breakfast_hours,
        lunch_hours=r.lunch_hours,
        dinner_hours=r.dinner_hours,
        dress_code=r.dress_code,
        signature_dishes=dishes,
        reservation_phone=r.reservation_phone,
        is_active=r.is_active,
        updated_at=r.updated_at,
    )


def list_rooms(db: Session, *, include_inactive: bool = False) -> list[Room]:
    q = db.query(Room)
    if not include_inactive:
        q = q.filter(Room.is_active.is_(True))
    return q.order_by(Room.base_rate_cents.asc()).all()


def find_room(db: Session, identifier: str) -> Room:
    cleaned = identifier.strip().lower()
    room = (
        db.query(Room)
        .filter(
            or_(
                Room.slug == cleaned,
                Room.name.ilike(f"%{cleaned}%"),
                Room.category.ilike(f"%{cleaned}%"),
            )
        )
        .order_by(Room.base_rate_cents.asc())
        .first()
    )
    if not room:
        # Token match fallback (e.g. "ocean suite" -> "horizon-ocean-suite")
        tokens = [t for t in cleaned.replace("-", " ").split() if len(t) > 2]
        if tokens:
            candidates = db.query(Room).all()
            best = max(
                candidates,
                key=lambda r: sum(1 for t in tokens if t in f"{r.slug} {r.name} {r.category}".lower()),
                default=None,
            )
            if best and sum(1 for t in tokens if t in f"{best.slug} {best.name} {best.category}".lower()) > 0:
                return best
        raise NotFoundError(f"Room type '{identifier}' was not found.", code="room_not_found")
    return room


def get_room_by_id(db: Session, room_id: int) -> Room:
    room = db.query(Room).filter(Room.id == room_id).first()
    if not room:
        raise NotFoundError(f"Room id {room_id} was not found.", code="room_not_found")
    return room


def update_room(db: Session, room_id: int, payload: RoomUpdate) -> Room:
    room = get_room_by_id(db, room_id)
    data = payload.model_dump(exclude_unset=True)
    if "amenities" in data and data["amenities"] is not None:
        room.amenities_json = json.dumps(data.pop("amenities"))
    for key, value in data.items():
        setattr(room, key, value)
    db.commit()
    db.refresh(room)
    return room


def calculate_room_quote(
    db: Session,
    room: Room,
    check_in: date,
    check_out: date,
) -> dict:
    """Compute real availability and pricing across [check_in, check_out)."""
    if check_out <= check_in:
        raise ValidationAppError("Check-out date must be after check-in date.", code="invalid_dates")

    settings = get_settings()
    nights = (check_out - check_in).days
    if nights > 30:
        raise ValidationAppError(
            "Online availability checks support stays up to 30 nights. Please contact our front desk for extended stays.",
            code="stay_too_long",
        )

    # Fetch overlapping active reservations
    overlapping = (
        db.query(Reservation)
        .filter(
            Reservation.room_id == room.id,
            Reservation.status.in_(["pending_review", "confirmed"]),
            and_(Reservation.check_in < check_out, Reservation.check_out > check_in),
        )
        .all()
    )

    # Fetch any admin blocks / rate overrides in range
    blocks = (
        db.query(RoomAvailabilityBlock)
        .filter(
            RoomAvailabilityBlock.room_id == room.id,
            RoomAvailabilityBlock.date >= check_in,
            RoomAvailabilityBlock.date < check_out,
        )
        .all()
    )
    block_by_date = {b.date: b for b in blocks}

    min_available = room.total_units
    subtotal_cents = 0
    nightly_rates: list[dict] = []

    for offset in range(nights):
        night_date = check_in + timedelta(days=offset)
        booked_count = sum(1 for res in overlapping if res.check_in <= night_date < res.check_out)
        block = block_by_date.get(night_date)
        blocked_count = block.blocked_units if block else 0
        night_rate = block.override_rate_cents if (block and block.override_rate_cents is not None) else room.base_rate_cents

        avail_tonight = max(0, room.total_units - booked_count - blocked_count)
        min_available = min(min_available, avail_tonight)
        subtotal_cents += night_rate
        nightly_rates.append(
            {
                "date": night_date.isoformat(),
                "rate_cents": night_rate,
                "rate_inr": round(night_rate / 100, 2),
                "available_units": avail_tonight,
            }
        )

    avg_rate_cents = round(subtotal_cents / nights)
    taxes_cents = round(subtotal_cents * settings.hotel_tax_rate)
    total_cents = subtotal_cents + taxes_cents

    return {
        "nights": nights,
        "available_units": max(0, min_available),
        "available": room.is_active and min_available > 0,
        "avg_nightly_rate_cents": avg_rate_cents,
        "subtotal_cents": subtotal_cents,
        "taxes_cents": taxes_cents,
        "total_cents": total_cents,
        "nightly_breakdown": nightly_rates,
        "tax_rate": settings.hotel_tax_rate,
    }


def check_availability(
    db: Session,
    *,
    check_in: date,
    check_out: date,
    guests: int = 2,
    room_identifier: str | None = None,
) -> AvailabilityResponse:
    settings = get_settings()
    if check_out <= check_in:
        raise ValidationAppError("Check-out date must be after check-in date.", code="invalid_dates")
    if guests < 1 or guests > 8:
        raise ValidationAppError("Guest count must be between 1 and 8.", code="invalid_guests")

    if room_identifier:
        rooms = [find_room(db, room_identifier)]
    else:
        rooms = [r for r in list_rooms(db) if r.max_guests >= guests]

    results: list[AvailabilityRoomResult] = []
    for room in rooms:
        quote = calculate_room_quote(db, room, check_in, check_out)
        results.append(
            AvailabilityRoomResult(
                room_id=room.id,
                slug=room.slug,
                name=room.name,
                category=room.category,
                view_type=room.view_type,
                bed_config=room.bed_config,
                max_guests=room.max_guests,
                size_sqm=room.size_sqm,
                image_url=room.image_url,
                available_units=quote["available_units"],
                total_units=room.total_units,
                avg_nightly_rate_cents=quote["avg_nightly_rate_cents"],
                avg_nightly_rate_inr=round(quote["avg_nightly_rate_cents"] / 100, 2),
                nights=quote["nights"],
                subtotal_cents=quote["subtotal_cents"],
                taxes_cents=quote["taxes_cents"],
                total_cents=quote["total_cents"],
                total_inr=round(quote["total_cents"] / 100, 2),
                available=quote["available"] and room.max_guests >= guests,
            )
        )

    return AvailabilityResponse(
        check_in=check_in,
        check_out=check_out,
        nights=(check_out - check_in).days,
        guests=guests,
        tax_rate=settings.hotel_tax_rate,
        currency=settings.currency,
        rooms=results,
    )


def upsert_room_block(db: Session, room_id: int, payload: RoomBlockUpsert) -> RoomBlockOut:
    room = get_room_by_id(db, room_id)
    if payload.blocked_units > room.total_units:
        raise ValidationAppError(
            f"Cannot block {payload.blocked_units} units; {room.name} only has {room.total_units} total units.",
            code="invalid_block_count",
        )
    block = (
        db.query(RoomAvailabilityBlock)
        .filter(RoomAvailabilityBlock.room_id == room.id, RoomAvailabilityBlock.date == payload.date)
        .first()
    )
    if block:
        block.blocked_units = payload.blocked_units
        block.override_rate_cents = payload.override_rate_cents
        block.note = payload.note
    else:
        block = RoomAvailabilityBlock(
            room_id=room.id,
            date=payload.date,
            blocked_units=payload.blocked_units,
            override_rate_cents=payload.override_rate_cents,
            note=payload.note,
        )
        db.add(block)
    db.commit()
    db.refresh(block)
    return RoomBlockOut(
        id=block.id,
        room_id=block.room_id,
        room_name=room.name,
        date=block.date,
        blocked_units=block.blocked_units,
        override_rate_cents=block.override_rate_cents,
        note=block.note,
    )


def list_room_blocks(db: Session, room_id: int | None = None) -> list[RoomBlockOut]:
    q = db.query(RoomAvailabilityBlock).join(Room)
    if room_id is not None:
        q = q.filter(RoomAvailabilityBlock.room_id == room_id)
    rows = q.order_by(RoomAvailabilityBlock.date.asc()).all()
    return [
        RoomBlockOut(
            id=b.id,
            room_id=b.room_id,
            room_name=b.room.name,
            date=b.date,
            blocked_units=b.blocked_units,
            override_rate_cents=b.override_rate_cents,
            note=b.note,
        )
        for b in rows
    ]


def delete_room_block(db: Session, block_id: int) -> None:
    block = db.query(RoomAvailabilityBlock).filter(RoomAvailabilityBlock.id == block_id).first()
    if not block:
        raise NotFoundError(f"Availability block {block_id} not found.")
    db.delete(block)
    db.commit()


def list_facilities(
    db: Session,
    *,
    category: str | None = None,
    include_inactive: bool = False,
) -> list[Facility]:
    q = db.query(Facility)
    if not include_inactive:
        q = q.filter(Facility.is_active.is_(True))
    if category:
        q = q.filter(Facility.category.ilike(f"%{category.strip()}%"))
    return q.order_by(Facility.category.asc(), Facility.name.asc()).all()


def create_facility(db: Session, payload: FacilityCreate) -> Facility:
    if db.query(Facility).filter(Facility.slug == payload.slug).first():
        raise ConflictError(f"Facility slug '{payload.slug}' already exists.", code="facility_exists")
    facility = Facility(**payload.model_dump(), is_active=True)
    db.add(facility)
    db.commit()
    db.refresh(facility)
    return facility


def update_facility(db: Session, facility_id: int, payload: FacilityUpdate) -> Facility:
    facility = db.query(Facility).filter(Facility.id == facility_id).first()
    if not facility:
        raise NotFoundError(f"Facility id {facility_id} not found.", code="facility_not_found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(facility, key, value)
    db.commit()
    db.refresh(facility)
    return facility


def list_restaurants(db: Session, *, query: str | None = None, include_inactive: bool = False) -> list[Restaurant]:
    q = db.query(Restaurant)
    if not include_inactive:
        q = q.filter(Restaurant.is_active.is_(True))
    if query:
        term = f"%{query.strip()}%"
        q = q.filter(
            or_(
                Restaurant.name.ilike(term),
                Restaurant.cuisine.ilike(term),
                Restaurant.description.ilike(term),
                Restaurant.slug.ilike(term),
            )
        )
    return q.order_by(Restaurant.id.asc()).all()
