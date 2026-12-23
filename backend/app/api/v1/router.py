from fastapi import APIRouter

from app.api.v1 import admin, auth, chat, facilities, health, reservations, rooms, services

api_router = APIRouter()
api_router.include_router(health.router, tags=["Health"])
api_router.include_router(auth.router, prefix="/auth", tags=["Authentication"])
api_router.include_router(chat.router, prefix="/chat", tags=["AI Receptionist"])
api_router.include_router(rooms.router, prefix="/rooms", tags=["Rooms & Availability"])
api_router.include_router(reservations.router, prefix="/reservations", tags=["Reservations"])
api_router.include_router(services.router, prefix="/services", tags=["Guest Services"])
api_router.include_router(facilities.router, prefix="/facilities", tags=["Facilities & Dining"])
api_router.include_router(admin.router, prefix="/admin", tags=["Admin Operations"])
