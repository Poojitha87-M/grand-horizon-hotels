from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.hotel import AvailabilityResponse, RoomOut
from app.services import hotel_service

router = APIRouter()


@router.get("", response_model=list[RoomOut], summary="List all active room types and rates")
def list_rooms(db: Session = Depends(get_db)):
    return [hotel_service.serialize_room(r) for r in hotel_service.list_rooms(db)]


@router.get("/availability", response_model=AvailabilityResponse, summary="Check room availability for specific dates")
def check_availability(
    check_in: date = Query(..., description="Check-in date (YYYY-MM-DD)"),
    check_out: date = Query(..., description="Check-out date (YYYY-MM-DD)"),
    guests: int = Query(default=2, ge=1, le=8),
    room_slug: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    return hotel_service.check_availability(
        db,
        check_in=check_in,
        check_out=check_out,
        guests=guests,
        room_identifier=room_slug,
    )


@router.get("/{room_slug}", response_model=RoomOut, summary="Get room details by slug")
def get_room(room_slug: str, db: Session = Depends(get_db)):
    room = hotel_service.find_room(db, room_slug)
    return hotel_service.serialize_room(room)
