import random
import string
from datetime import date

from sqlalchemy.orm import Session, joinedload

from app.core.exceptions import ConflictError, NotFoundError, ValidationAppError
from app.db.models import Guest, Reservation
from app.schemas.reservation import ReservationCreate, ReservationOut, ReservationStatusUpdate
from app.services.hotel_service import calculate_room_quote, find_room


def _generate_confirmation_code(db: Session) -> str:
    year = date.today().year
    for _ in range(25):
        suffix = "".join(random.choices(string.digits, k=4))
        code = f"GH-{year}-{suffix}"
        if not db.query(Reservation).filter(Reservation.confirmation_code == code).first():
            return code
    raise RuntimeError("Unable to generate unique confirmation code")


def serialize_reservation(r: Reservation) -> ReservationOut:
    return ReservationOut(
        id=r.id,
        confirmation_code=r.confirmation_code,
        room_id=r.room_id,
        room_slug=r.room.slug,
        room_name=r.room.name,
        guest_name=r.guest.full_name,
        guest_email=r.guest.email,
        guest_phone=r.guest.phone,
        check_in=r.check_in,
        check_out=r.check_out,
        nights=r.nights,
        num_guests=r.num_guests,
        nightly_rate_cents=r.nightly_rate_cents,
        subtotal_cents=r.subtotal_cents,
        taxes_cents=r.taxes_cents,
        total_cents=r.total_cents,
        total_usd=round(r.total_cents / 100, 2),
        special_requests=r.special_requests,
        status=r.status,
        source=r.source,
        created_at=r.created_at,
        updated_at=r.updated_at,
    )


def create_reservation_request(db: Session, payload: ReservationCreate) -> Reservation:
    if payload.check_in < date.today():
        raise ValidationAppError("Check-in date cannot be in the past.", code="past_check_in")

    room = find_room(db, payload.room_slug)
    if not room.is_active:
        raise ConflictError(f"{room.name} is currently unavailable for booking.", code="room_inactive")
    if payload.num_guests > room.max_guests:
        raise ValidationAppError(
            f"{room.name} accommodates up to {room.max_guests} guests.",
            code="guest_limit_exceeded",
        )

    quote = calculate_room_quote(db, room, payload.check_in, payload.check_out)
    if not quote["available"]:
        raise ConflictError(
            f"Sorry, {room.name} has no remaining units between {payload.check_in} and {payload.check_out}.",
            code="room_sold_out",
        )

    # Reuse or create guest record by normalized email
    norm_email = str(payload.guest_email).strip().lower()
    guest = db.query(Guest).filter(Guest.email == norm_email).first()
    if guest:
        guest.full_name = payload.guest_name.strip()
        if payload.guest_phone.strip():
            guest.phone = payload.guest_phone.strip()
    else:
        guest = Guest(
            full_name=payload.guest_name.strip(),
            email=norm_email,
            phone=payload.guest_phone.strip(),
        )
        db.add(guest)
        db.flush()

    reservation = Reservation(
        confirmation_code=_generate_confirmation_code(db),
        room_id=room.id,
        guest_id=guest.id,
        check_in=payload.check_in,
        check_out=payload.check_out,
        nights=quote["nights"],
        num_guests=payload.num_guests,
        nightly_rate_cents=quote["avg_nightly_rate_cents"],
        subtotal_cents=quote["subtotal_cents"],
        taxes_cents=quote["taxes_cents"],
        total_cents=quote["total_cents"],
        special_requests=payload.special_requests.strip(),
        status="pending_review",
        source=payload.source,
        conversation_id=payload.conversation_id,
    )
    db.add(reservation)
    db.commit()

    return (
        db.query(Reservation)
        .options(joinedload(Reservation.room), joinedload(Reservation.guest))
        .filter(Reservation.id == reservation.id)
        .one()
    )


def get_reservation_by_code(
    db: Session,
    confirmation_code: str,
    *,
    guest_email: str | None = None,
) -> Reservation:
    code = confirmation_code.strip().upper()
    res = (
        db.query(Reservation)
        .options(joinedload(Reservation.room), joinedload(Reservation.guest))
        .filter(Reservation.confirmation_code == code)
        .first()
    )
    if not res:
        raise NotFoundError(
            f"No reservation request found with code {code}.",
            code="reservation_not_found",
        )
    if guest_email and res.guest.email.lower() != guest_email.strip().lower():
        raise NotFoundError(
            f"No reservation request found matching {code} and that email address.",
            code="reservation_not_found",
        )
    return res


def list_reservations(db: Session, *, status: str | None = None) -> list[Reservation]:
    q = db.query(Reservation).options(joinedload(Reservation.room), joinedload(Reservation.guest))
    if status:
        q = q.filter(Reservation.status == status)
    return q.order_by(Reservation.created_at.desc()).all()


def update_reservation_status(
    db: Session,
    reservation_id: int,
    payload: ReservationStatusUpdate,
) -> Reservation:
    res = (
        db.query(Reservation)
        .options(joinedload(Reservation.room), joinedload(Reservation.guest))
        .filter(Reservation.id == reservation_id)
        .first()
    )
    if not res:
        raise NotFoundError(f"Reservation id {reservation_id} not found.", code="reservation_not_found")
    res.status = payload.status
    if payload.special_requests is not None:
        res.special_requests = payload.special_requests.strip()
    db.commit()
    db.refresh(res)
    return res
