from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.db.models import AdminUser, EscalationTicket, GuestServiceRequest, Reservation, Room
from app.db.session import get_db
from app.schemas.hotel import (
    FacilityCreate,
    FacilityOut,
    FacilityUpdate,
    RoomBlockOut,
    RoomBlockUpsert,
    RoomOut,
    RoomUpdate,
)
from app.schemas.reservation import ReservationOut, ReservationStatusUpdate
from app.schemas.service import EscalationOut, EscalationUpdate, GuestServiceOut, GuestServiceStatusUpdate
from app.services import hotel_service, reservation_service, service_request_service

router = APIRouter(dependencies=[Depends(get_current_admin)])


@router.get("/overview", summary="Summary metrics for the admin dashboard")
def admin_overview(
    db: Session = Depends(get_db),
    admin: AdminUser = Depends(get_current_admin),
):
    total_rooms = db.query(Room).filter(Room.is_active.is_(True)).all()
    total_units = sum(r.total_units for r in total_rooms)
    pending_res = db.query(Reservation).filter(Reservation.status == "pending_review").count()
    confirmed_res = db.query(Reservation).filter(Reservation.status == "confirmed").count()
    open_services = (
        db.query(GuestServiceRequest)
        .filter(GuestServiceRequest.status.in_(["open", "in_progress"]))
        .count()
    )
    open_escalations = (
        db.query(EscalationTicket)
        .filter(EscalationTicket.status.in_(["open", "assigned"]))
        .count()
    )
    return {
        "admin": admin.full_name,
        "room_types": len(total_rooms),
        "total_inventory_units": total_units,
        "pending_reservations": pending_res,
        "confirmed_reservations": confirmed_res,
        "open_service_requests": open_services,
        "open_escalations": open_escalations,
    }


# --- Rooms & Availability Blocks ---
@router.get("/rooms", response_model=list[RoomOut], summary="List all rooms including inactive")
def admin_list_rooms(db: Session = Depends(get_db)):
    return [hotel_service.serialize_room(r) for r in hotel_service.list_rooms(db, include_inactive=True)]


@router.patch("/rooms/{room_id}", response_model=RoomOut, summary="Update room details, pricing, or inventory count")
def admin_update_room(room_id: int, payload: RoomUpdate, db: Session = Depends(get_db)):
    updated = hotel_service.update_room(db, room_id, payload)
    return hotel_service.serialize_room(updated)


@router.get("/rooms/blocks", response_model=list[RoomBlockOut], summary="List date-specific availability blocks and rate overrides")
def admin_list_blocks(room_id: int | None = Query(default=None), db: Session = Depends(get_db)):
    return hotel_service.list_room_blocks(db, room_id=room_id)


@router.put("/rooms/{room_id}/blocks", response_model=RoomBlockOut, summary="Create or update a date-specific block or rate override")
def admin_upsert_block(room_id: int, payload: RoomBlockUpsert, db: Session = Depends(get_db)):
    return hotel_service.upsert_room_block(db, room_id, payload)


@router.delete("/rooms/blocks/{block_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete an availability block")
def admin_delete_block(block_id: int, db: Session = Depends(get_db)):
    hotel_service.delete_room_block(db, block_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Reservations ---
@router.get("/reservations", response_model=list[ReservationOut], summary="List reservation requests")
def admin_list_reservations(status_filter: str | None = Query(default=None, alias="status"), db: Session = Depends(get_db)):
    return [
        reservation_service.serialize_reservation(r)
        for r in reservation_service.list_reservations(db, status=status_filter)
    ]


@router.patch("/reservations/{reservation_id}", response_model=ReservationOut, summary="Confirm, decline, or cancel a reservation request")
def admin_update_reservation(
    reservation_id: int,
    payload: ReservationStatusUpdate,
    db: Session = Depends(get_db),
):
    updated = reservation_service.update_reservation_status(db, reservation_id, payload)
    return reservation_service.serialize_reservation(updated)


# --- Guest Services ---
@router.get("/services", response_model=list[GuestServiceOut], summary="List guest service requests")
def admin_list_services(status_filter: str | None = Query(default=None, alias="status"), db: Session = Depends(get_db)):
    return [
        service_request_service.serialize_service_request(s)
        for s in service_request_service.list_service_requests(db, status=status_filter)
    ]


@router.patch("/services/{request_id}", response_model=GuestServiceOut, summary="Update guest service request status or priority")
def admin_update_service(
    request_id: int,
    payload: GuestServiceStatusUpdate,
    db: Session = Depends(get_db),
):
    updated = service_request_service.update_service_request(db, request_id, payload)
    return service_request_service.serialize_service_request(updated)


# --- Escalations ---
@router.get("/escalations", response_model=list[EscalationOut], summary="List human-assistance escalations")
def admin_list_escalations(status_filter: str | None = Query(default=None, alias="status"), db: Session = Depends(get_db)):
    return [
        service_request_service.serialize_escalation(e)
        for e in service_request_service.list_escalations(db, status=status_filter)
    ]


@router.patch("/escalations/{escalation_id}", response_model=EscalationOut, summary="Assign or resolve an escalation ticket")
def admin_update_escalation(
    escalation_id: int,
    payload: EscalationUpdate,
    db: Session = Depends(get_db),
):
    updated = service_request_service.update_escalation(db, escalation_id, payload)
    return service_request_service.serialize_escalation(updated)


# --- Facilities ---
@router.get("/facilities", response_model=list[FacilityOut], summary="List all hotel facilities")
def admin_list_facilities(db: Session = Depends(get_db)):
    return [hotel_service.serialize_facility(f) for f in hotel_service.list_facilities(db, include_inactive=True)]


@router.post("/facilities", response_model=FacilityOut, status_code=status.HTTP_201_CREATED, summary="Create a hotel facility")
def admin_create_facility(payload: FacilityCreate, db: Session = Depends(get_db)):
    created = hotel_service.create_facility(db, payload)
    return hotel_service.serialize_facility(created)


@router.patch("/facilities/{facility_id}", response_model=FacilityOut, summary="Update hotel facility details or hours")
def admin_update_facility(facility_id: int, payload: FacilityUpdate, db: Session = Depends(get_db)):
    updated = hotel_service.update_facility(db, facility_id, payload)
    return hotel_service.serialize_facility(updated)
