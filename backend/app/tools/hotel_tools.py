from collections.abc import Callable
from datetime import date
import json
from typing import Literal

from langchain_core.tools import BaseTool, tool
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.formatting import format_inr
from app.schemas.reservation import ReservationCreate
from app.schemas.service import EscalationCreate, GuestServiceCreate
from app.services import hotel_service, reservation_service, service_request_service


class CheckAvailabilityInput(BaseModel):
    check_in: str = Field(description="Check-in date in YYYY-MM-DD format.")
    check_out: str = Field(description="Check-out date in YYYY-MM-DD format.")
    guests: int = Field(default=2, ge=1, le=8, description="Total number of guests staying.")
    room_type: str | None = Field(
        default=None,
        description="Optional room slug or name (e.g. 'horizon-ocean-suite', 'Courtyard King Suite'). Omit to check all eligible room types.",
    )


class GetRoomDetailsInput(BaseModel):
    room_type: str = Field(
        description="Room slug, name, or category (e.g. 'courtyard-king-suite', 'ocean suite', 'villa', 'penthouse', or 'all' to list every room type)."
    )


class GetRoomPricingInput(BaseModel):
    room_type: str = Field(description="Room slug, name, or 'all' for a full rate overview.")
    check_in: str | None = Field(default=None, description="Optional check-in date in YYYY-MM-DD format for exact stay quote.")
    check_out: str | None = Field(default=None, description="Optional check-out date in YYYY-MM-DD format for exact stay quote.")


class GetFacilitiesInput(BaseModel):
    category: str | None = Field(
        default=None,
        description="Optional filter: 'wellness', 'recreation', 'business', or 'concierge'. Omit to list all facilities.",
    )


class GetRestaurantInfoInput(BaseModel):
    query: str | None = Field(
        default=None,
        description="Optional search keyword such as restaurant name ('Marlowe'), meal type, 'cafe', 'bar', or 'in-room'. Omit to list all venues.",
    )


class CreateReservationInput(BaseModel):
    room_slug: str = Field(description="Exact room slug or room name to reserve.")
    guest_name: str = Field(description="Full name of the primary guest.")
    guest_email: EmailStr = Field(description="Guest email address for confirmation delivery.")
    check_in: str = Field(description="Check-in date in YYYY-MM-DD format.")
    check_out: str = Field(description="Check-out date in YYYY-MM-DD format.")
    num_guests: int = Field(ge=1, le=8, description="Number of guests.")
    guest_phone: str = Field(default="", description="Optional guest phone number.")
    special_requests: str = Field(default="", description="Optional special requests (early check-in, floor preference, pillows, etc.).")


class GetReservationStatusInput(BaseModel):
    confirmation_code: str = Field(description="Reservation confirmation code such as GH-2026-4102.")
    guest_email: str | None = Field(default=None, description="Optional guest email to verify ownership.")


class CreateGuestServiceInput(BaseModel):
    room_number: str = Field(description="Guest's room number (e.g. '408').")
    guest_name: str = Field(description="Guest's full name.")
    category: Literal[
        "room_service",
        "housekeeping",
        "maintenance",
        "concierge",
        "transport",
        "amenities",
    ] = Field(description="Service department category.")
    details: str = Field(description="Clear description of what the guest needs and any preferred timing.")
    priority: Literal["normal", "high", "urgent"] = Field(
        default="normal",
        description="Use 'urgent' only for safety/critical room issues, 'high' for time-sensitive requests.",
    )


class RequestHumanAssistanceInput(BaseModel):
    reason: str = Field(description="Brief title of why human assistance is needed (e.g. 'Private event buyout', 'Billing dispute').")
    summary: str = Field(description="Concise handoff summary containing context and guest needs.")
    guest_name: str = Field(default="Guest", description="Guest name if known.")
    guest_contact: str = Field(default="", description="Phone number or email if provided.")


def _parse_iso_date(raw: str, label: str) -> date:
    try:
        return date.fromisoformat(raw.strip())
    except ValueError as exc:
        raise ValueError(f"Invalid {label} '{raw}'. Use YYYY-MM-DD format.") from exc


def build_hotel_tools(
    session_factory: Callable[[], Session],
    conversation_id: str | None = None,
) -> list[BaseTool]:
    """Build the 9 DB-backed LangChain structured tools bound to a session factory."""

    @tool("check_room_availability", args_schema=CheckAvailabilityInput)
    def check_room_availability(
        check_in: str,
        check_out: str,
        guests: int = 2,
        room_type: str | None = None,
    ) -> str:
        """Check live room availability and calculated stay pricing from the hotel database for specific dates."""
        db = session_factory()
        try:
            ci = _parse_iso_date(check_in, "check_in")
            co = _parse_iso_date(check_out, "check_out")
            res = hotel_service.check_availability(
                db,
                check_in=ci,
                check_out=co,
                guests=guests,
                room_identifier=room_type,
            )
            return json.dumps(res.model_dump(mode="json"))
        except (AppError, ValueError) as exc:
            return json.dumps({"error": str(exc)})
        finally:
            db.close()

    @tool("get_room_details", args_schema=GetRoomDetailsInput)
    def get_room_details(room_type: str) -> str:
        """Fetch full room specifications, bed setup, floor range, max guests, view, and amenities from the database."""
        db = session_factory()
        try:
            if room_type.strip().lower() in {"all", "any", "rooms", "suites", "list"}:
                rooms = [hotel_service.serialize_room(r).model_dump(mode="json") for r in hotel_service.list_rooms(db)]
                return json.dumps({"rooms": rooms})
            room = hotel_service.find_room(db, room_type)
            return json.dumps(hotel_service.serialize_room(room).model_dump(mode="json"))
        except AppError as exc:
            return json.dumps({"error": str(exc)})
        finally:
            db.close()

    @tool("get_room_pricing", args_schema=GetRoomPricingInput)
    def get_room_pricing(
        room_type: str,
        check_in: str | None = None,
        check_out: str | None = None,
    ) -> str:
        """Fetch authoritative nightly room rates in Indian Rupees (INR, ₹) and optional date-specific quote including taxes from the database."""
        db = session_factory()
        try:
            currency = get_settings().currency
            if room_type.strip().lower() in {"all", "any", "overview", "rooms"} and not (check_in and check_out):
                rooms = hotel_service.list_rooms(db)
                return json.dumps(
                    {
                        "currency": currency,
                        "rates": [
                            {
                                "slug": r.slug,
                                "name": r.name,
                                "category": r.category,
                                "base_nightly_rate_inr": round(r.base_rate_cents / 100, 2),
                                "formatted_base_nightly_rate": format_inr(round(r.base_rate_cents / 100, 2)),
                                "max_guests": r.max_guests,
                            }
                            for r in rooms
                        ],
                    }
                )
            room = hotel_service.find_room(db, room_type)
            base_rate_inr = round(room.base_rate_cents / 100, 2)
            payload = {
                "slug": room.slug,
                "name": room.name,
                "category": room.category,
                "base_nightly_rate_inr": base_rate_inr,
                "formatted_base_nightly_rate": format_inr(base_rate_inr),
                "currency": currency,
            }
            if check_in and check_out:
                ci = _parse_iso_date(check_in, "check_in")
                co = _parse_iso_date(check_out, "check_out")
                quote = hotel_service.calculate_room_quote(db, room, ci, co)
                avg_inr = round(quote["avg_nightly_rate_cents"] / 100, 2)
                subtotal_inr = round(quote["subtotal_cents"] / 100, 2)
                taxes_inr = round(quote["taxes_cents"] / 100, 2)
                total_inr = round(quote["total_cents"] / 100, 2)
                payload["quote"] = {
                    "check_in": ci.isoformat(),
                    "check_out": co.isoformat(),
                    "nights": quote["nights"],
                    "available": quote["available"],
                    "available_units": quote["available_units"],
                    "avg_nightly_rate_inr": avg_inr,
                    "subtotal_inr": subtotal_inr,
                    "taxes_inr": taxes_inr,
                    "tax_rate_percent": round(quote["tax_rate"] * 100, 1),
                    "total_inr": total_inr,
                    "formatted_avg_nightly_rate": format_inr(avg_inr),
                    "formatted_subtotal": format_inr(subtotal_inr),
                    "formatted_taxes": format_inr(taxes_inr),
                    "formatted_total": format_inr(total_inr),
                    "nightly_breakdown": quote["nightly_breakdown"],
                }
            return json.dumps(payload)
        except (AppError, ValueError) as exc:
            return json.dumps({"error": str(exc)})
        finally:
            db.close()

    @tool("get_hotel_facilities", args_schema=GetFacilitiesInput)
    def get_hotel_facilities(category: str | None = None) -> str:
        """Look up hotel facilities such as pool, spa, fitness studio, business boardroom, valet parking, and transfers."""
        db = session_factory()
        try:
            facilities = [
                hotel_service.serialize_facility(f).model_dump(mode="json")
                for f in hotel_service.list_facilities(db, category=category)
            ]
            return json.dumps({"facilities": facilities})
        finally:
            db.close()

    @tool("get_restaurant_information", args_schema=GetRestaurantInfoInput)
    def get_restaurant_information(query: str | None = None) -> str:
        """Look up restaurant names, breakfast/lunch/dinner timings, dress code, signature dishes, and extensions."""
        db = session_factory()
        try:
            venues = [
                hotel_service.serialize_restaurant(r).model_dump(mode="json")
                for r in hotel_service.list_restaurants(db, query=query)
            ]
            return json.dumps({"restaurants": venues})
        finally:
            db.close()

    @tool("create_reservation_request", args_schema=CreateReservationInput)
    def create_reservation_request(
        room_slug: str,
        guest_name: str,
        guest_email: str,
        check_in: str,
        check_out: str,
        num_guests: int,
        guest_phone: str = "",
        special_requests: str = "",
    ) -> str:
        """Create a reservation request in the database. Note: the LangGraph confirmation gate intercepts this tool to collect explicit guest confirmation before committing."""
        db = session_factory()
        try:
            payload = ReservationCreate(
                room_slug=room_slug,
                guest_name=guest_name,
                guest_email=guest_email,
                guest_phone=guest_phone,
                check_in=_parse_iso_date(check_in, "check_in"),
                check_out=_parse_iso_date(check_out, "check_out"),
                num_guests=num_guests,
                special_requests=special_requests,
                source="voice_agent",
                conversation_id=conversation_id,
            )
            created = reservation_service.create_reservation_request(db, payload)
            return json.dumps(reservation_service.serialize_reservation(created).model_dump(mode="json"))
        except (AppError, ValueError) as exc:
            return json.dumps({"error": str(exc)})
        finally:
            db.close()

    @tool("get_reservation_status", args_schema=GetReservationStatusInput)
    def get_reservation_status(confirmation_code: str, guest_email: str | None = None) -> str:
        """Retrieve the current status and details of a reservation request using its confirmation code (e.g. GH-2026-4102)."""
        db = session_factory()
        try:
            res = reservation_service.get_reservation_by_code(
                db, confirmation_code, guest_email=guest_email
            )
            return json.dumps(reservation_service.serialize_reservation(res).model_dump(mode="json"))
        except AppError as exc:
            return json.dumps({"error": str(exc)})
        finally:
            db.close()

    @tool("create_guest_service_request", args_schema=CreateGuestServiceInput)
    def create_guest_service_request(
        room_number: str,
        guest_name: str,
        category: Literal[
            "room_service",
            "housekeeping",
            "maintenance",
            "concierge",
            "transport",
            "amenities",
        ],
        details: str,
        priority: Literal["normal", "high", "urgent"] = "normal",
    ) -> str:
        """Log a real guest-service ticket (room service, housekeeping, maintenance, transport, amenities, or concierge) for hotel staff."""
        db = session_factory()
        try:
            ticket = service_request_service.create_service_request(
                db,
                GuestServiceCreate(
                    room_number=room_number,
                    guest_name=guest_name,
                    category=category,
                    details=details,
                    priority=priority,
                    conversation_id=conversation_id,
                ),
            )
            return json.dumps(service_request_service.serialize_service_request(ticket).model_dump(mode="json"))
        except AppError as exc:
            return json.dumps({"error": str(exc)})
        finally:
            db.close()

    @tool("request_human_assistance", args_schema=RequestHumanAssistanceInput)
    def request_human_assistance(
        reason: str,
        summary: str,
        guest_name: str = "Guest",
        guest_contact: str = "",
    ) -> str:
        """Escalate the conversation to a human receptionist or duty manager by creating an escalation ticket."""
        db = session_factory()
        try:
            ticket = service_request_service.create_escalation(
                db,
                EscalationCreate(
                    guest_name=guest_name,
                    guest_contact=guest_contact,
                    reason=reason,
                    summary=summary,
                    conversation_id=conversation_id,
                ),
            )
            return json.dumps(service_request_service.serialize_escalation(ticket).model_dump(mode="json"))
        except AppError as exc:
            return json.dumps({"error": str(exc)})
        finally:
            db.close()

    return [
        check_room_availability,
        get_room_details,
        get_room_pricing,
        get_hotel_facilities,
        get_restaurant_information,
        create_reservation_request,
        get_reservation_status,
        create_guest_service_request,
        request_human_assistance,
    ]


TOOL_NAMES = [
    "check_room_availability",
    "get_room_details",
    "get_room_pricing",
    "get_hotel_facilities",
    "get_restaurant_information",
    "create_reservation_request",
    "get_reservation_status",
    "create_guest_service_request",
    "request_human_assistance",
]
