from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.service import EscalationCreate, EscalationOut, GuestServiceCreate, GuestServiceOut
from app.services import service_request_service

router = APIRouter()


@router.post("", response_model=GuestServiceOut, status_code=status.HTTP_201_CREATED, summary="Create a guest-service request ticket")
def create_guest_service(payload: GuestServiceCreate, db: Session = Depends(get_db)):
    ticket = service_request_service.create_service_request(db, payload)
    return service_request_service.serialize_service_request(ticket)


@router.post("/escalations", response_model=EscalationOut, status_code=status.HTTP_201_CREATED, summary="Request human receptionist assistance")
def create_escalation(payload: EscalationCreate, db: Session = Depends(get_db)):
    ticket = service_request_service.create_escalation(db, payload)
    return service_request_service.serialize_escalation(ticket)
