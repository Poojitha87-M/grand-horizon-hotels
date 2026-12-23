from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.reservation import ReservationCreate, ReservationOut
from app.services import reservation_service

router = APIRouter()


@router.post("", response_model=ReservationOut, status_code=status.HTTP_201_CREATED, summary="Submit a reservation request")
def create_reservation(payload: ReservationCreate, db: Session = Depends(get_db)):
    created = reservation_service.create_reservation_request(db, payload)
    return reservation_service.serialize_reservation(created)


@router.get("/{confirmation_code}", response_model=ReservationOut, summary="Check reservation status by confirmation code")
def get_reservation_status(
    confirmation_code: str,
    email: str | None = Query(default=None, description="Optional email verification"),
    db: Session = Depends(get_db),
):
    res = reservation_service.get_reservation_by_code(db, confirmation_code, guest_email=email)
    return reservation_service.serialize_reservation(res)
