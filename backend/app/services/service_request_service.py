import json
import random
import string
from typing import Any

from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.db.models import ConversationMessage, EscalationTicket, GuestServiceRequest
from app.schemas.service import (
    EscalationCreate,
    EscalationOut,
    EscalationUpdate,
    GuestServiceCreate,
    GuestServiceOut,
    GuestServiceStatusUpdate,
)


def _generate_ticket_code(db: Session, model, field, prefix: str) -> str:
    for _ in range(25):
        suffix = "".join(random.choices(string.digits, k=4))
        code = f"{prefix}-{suffix}"
        if not db.query(model).filter(field == code).first():
            return code
    raise RuntimeError(f"Unable to generate unique {prefix} code")


def serialize_service_request(s: GuestServiceRequest) -> GuestServiceOut:
    return GuestServiceOut(
        id=s.id,
        ticket_code=s.ticket_code,
        room_number=s.room_number,
        guest_name=s.guest_name,
        category=s.category,
        details=s.details,
        priority=s.priority,
        status=s.status,
        created_at=s.created_at,
        updated_at=s.updated_at,
    )


def serialize_escalation(e: EscalationTicket) -> EscalationOut:
    return EscalationOut(
        id=e.id,
        escalation_code=e.escalation_code,
        conversation_id=e.conversation_id,
        guest_name=e.guest_name,
        guest_contact=e.guest_contact,
        reason=e.reason,
        summary=e.summary,
        status=e.status,
        assigned_to=e.assigned_to,
        created_at=e.created_at,
        updated_at=e.updated_at,
    )


def create_service_request(db: Session, payload: GuestServiceCreate) -> GuestServiceRequest:
    ticket = GuestServiceRequest(
        ticket_code=_generate_ticket_code(db, GuestServiceRequest, GuestServiceRequest.ticket_code, "SR"),
        room_number=payload.room_number.strip(),
        guest_name=payload.guest_name.strip(),
        category=payload.category,
        details=payload.details.strip(),
        priority=payload.priority,
        status="open",
        conversation_id=payload.conversation_id,
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return ticket


def list_service_requests(db: Session, *, status: str | None = None) -> list[GuestServiceRequest]:
    q = db.query(GuestServiceRequest)
    if status:
        q = q.filter(GuestServiceRequest.status == status)
    return q.order_by(GuestServiceRequest.created_at.desc()).all()


def update_service_request(
    db: Session,
    request_id: int,
    payload: GuestServiceStatusUpdate,
) -> GuestServiceRequest:
    ticket = db.query(GuestServiceRequest).filter(GuestServiceRequest.id == request_id).first()
    if not ticket:
        raise NotFoundError(f"Guest service request {request_id} not found.", code="service_request_not_found")
    ticket.status = payload.status
    if payload.priority is not None:
        ticket.priority = payload.priority
    db.commit()
    db.refresh(ticket)
    return ticket


def create_escalation(db: Session, payload: EscalationCreate) -> EscalationTicket:
    ticket = EscalationTicket(
        escalation_code=_generate_ticket_code(db, EscalationTicket, EscalationTicket.escalation_code, "ESC"),
        conversation_id=payload.conversation_id,
        guest_name=payload.guest_name.strip() or "Guest",
        guest_contact=payload.guest_contact.strip(),
        reason=payload.reason.strip(),
        summary=payload.summary.strip(),
        status="open",
        assigned_to="Duty Manager",
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return ticket


def list_escalations(db: Session, *, status: str | None = None) -> list[EscalationTicket]:
    q = db.query(EscalationTicket)
    if status:
        q = q.filter(EscalationTicket.status == status)
    return q.order_by(EscalationTicket.created_at.desc()).all()


def update_escalation(db: Session, escalation_id: int, payload: EscalationUpdate) -> EscalationTicket:
    ticket = db.query(EscalationTicket).filter(EscalationTicket.id == escalation_id).first()
    if not ticket:
        raise NotFoundError(f"Escalation {escalation_id} not found.", code="escalation_not_found")
    ticket.status = payload.status
    if payload.assigned_to is not None:
        ticket.assigned_to = payload.assigned_to.strip()
    db.commit()
    db.refresh(ticket)
    return ticket


def log_conversation_message(
    db: Session,
    *,
    conversation_id: str,
    role: str,
    content: str,
    input_mode: str = "text",
    metadata: dict[str, Any] | None = None,
) -> ConversationMessage:
    msg = ConversationMessage(
        conversation_id=conversation_id,
        role=role,
        content=content,
        input_mode=input_mode,
        metadata_json=json.dumps(metadata or {}),
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)
    return msg


def get_conversation_history(db: Session, conversation_id: str) -> list[ConversationMessage]:
    return (
        db.query(ConversationMessage)
        .filter(ConversationMessage.conversation_id == conversation_id)
        .order_by(ConversationMessage.id.asc())
        .all()
    )
