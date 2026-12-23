from datetime import UTC, datetime

from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_db

router = APIRouter()


@router.get("/health", summary="API, database, and LLM provider health check")
def health_check(db: Session = Depends(get_db)):
    settings = get_settings()
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False

    payload = {
        "status": "ok" if db_ok else "degraded",
        "service": settings.app_name,
        "hotel": settings.hotel_name,
        "receptionist": settings.receptionist_name,
        "database": "connected" if db_ok else "error",
        "llm_provider": settings.llm_provider,
        "llm_model": settings.active_model_name,
        "provider_configured": settings.provider_configured,
        "is_demo_data": settings.is_demo_data,
        "timestamp": datetime.now(UTC).isoformat(),
    }
    if not db_ok:
        return JSONResponse(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, content=payload)
    return payload


@router.get("/hotel/profile", summary="Public hotel identity and contact information")
def hotel_profile():
    settings = get_settings()
    return {
        "hotel_name": settings.hotel_name,
        "location": settings.hotel_location,
        "phone": settings.hotel_phone,
        "email": settings.hotel_email,
        "receptionist_name": settings.receptionist_name,
        "currency": settings.currency,
        "tax_rate": settings.hotel_tax_rate,
        "check_in_time": "3:00 PM",
        "check_out_time": "12:00 PM",
        "is_demo_data": settings.is_demo_data,
        "demo_notice": "Demonstration property data seeded for engineering portfolio evaluation.",
    }
